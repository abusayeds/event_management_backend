import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { StatusCodes } from 'http-status-codes';
import {
  ConnectionStatus,
  FamilyRelationShip,
  FamilyRole,
} from '../../../prisma/generated/enums';
import { database } from '../../config/database';
import { PaginationOptions } from '../../interfaces';
import ApiError from '../../utils/apiError';
import { FamilyRepository } from '../family/family.repository';
import { prepareCreateUserPayload } from '../user/user.helpers';
import { UserRepository, userListSelect } from '../user/user.repository';
import { UserService } from '../user/user.service';
import {
  IAddFamilyMemberWithUserPayload,
  IAddFamilyOwnerPayload,
  IFamilyMemberFilters,
} from './familyMember.interface';
import { FamilyMemberRepository } from './familyMember.repository';

const addFamilyMember = async (actorId: string, payload: IAddFamilyMemberWithUserPayload) => {
  const { familyId, role, relationShip, ...userPayload } = payload;

  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }

  // Step:2 Only family owner can add members
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only family owner can add members.');
  }

  // Step:3 Check existing user by email
  const normalizedEmail = userPayload.email.trim().toLowerCase();
  const existingUser = await UserRepository.getUserByEmail(normalizedEmail);
  if (existingUser) {
    throw new ApiError(StatusCodes.CONFLICT, 'A user with this email already exists.');
  }

  // Step:4 Prepare all non-DB work before the transaction (username/accountId generation, hashing)
  // No password when the member has no separate account yet: use a random
  // strong one so the account cannot be signed in to until it is set.
  const password =
    userPayload.password && userPayload.password.length > 0
      ? userPayload.password
      : `Fm${crypto.randomBytes(12).toString('hex')}!9a`;
  const preparedPayload = await prepareCreateUserPayload({
    ...userPayload,
    password,
    email: normalizedEmail,
    hasSeparateAccount: false,
    isEmailVerified: true,
  });
  const hashedPassword = await bcrypt.hash(preparedPayload.password, 12);

  // Step:5 Atomically create user + family member in a single transaction
  const {
    createdById: _createdById,
    accountId,
    username,
    birthDate,
    password: _plainPass,
    ...userRest
  } = preparedPayload;

  const result = await database.$transaction(async tx => {
    const createdUser = await tx.user.create({
      data: {
        ...userRest,
        accountId: accountId!,
        username: username!,
        birthDate: new Date(birthDate),
        createdByOwner: actorId,
        password: hashedPassword,
      },
      select: userListSelect,
    });

    const familyMember = await tx.familyMember.create({
      data: {
        familyId,
        userId: createdUser.id,
        role: role ?? FamilyRole.MEMBER,
        relationShip,
      },
    });

    return { familyMember, user: createdUser };
    // A slow database link must not abort the member creation (P2028).
  }, { maxWait: 10000, timeout: 20000 });

  return result;
};

const getFamilyMembersByFamilyId = async (
  actorId: string,
  familyId: string,
  filters: IFamilyMemberFilters,
  options: PaginationOptions
) => {
  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }

  // Step:2 Ensure requester is a member of this family
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'You are not a member of this family.');
  }

  // Step:3 Fetch family members with filters and pagination
  return FamilyMemberRepository.getFamilyMembersByFamilyId(familyId, filters, options);
};

const removeFamilyMember = async (actorId: string, familyId: string, userId: string) => {
  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }

  // Step:2 Only owner can remove members
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only family owner can remove members.');
  }

  // Step:3 Prevent self-remove for owner
  if (actorId === userId) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      'Owner cannot remove self. Transfer ownership first.'
    );
  }

  // Step:4 Ensure target membership exists
  const targetMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    userId
  );
  if (!targetMembership) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family member not found.');
  }

  // Step:5 Deleting an owner only moves them back to the member list
  if (targetMembership.role === FamilyRole.OWNER) {
    await FamilyMemberRepository.updateMemberRole(familyId, userId, FamilyRole.MEMBER);
    return { demotedToMember: true, userId };
  }

  // Step:6 Remove family member from database
  await FamilyMemberRepository.removeFamilyMember(familyId, userId);
  return { demotedToMember: false, userId };
};

/**
 * Transfer ownership: the chosen member becomes OWNER and the current owner
 * goes back to MEMBER, all in one transaction.
 */
const transferFamilyOwnership = async (actorId: string, payload: IAddFamilyOwnerPayload) => {
  const { familyId, newOwnerUserId } = payload;

  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only a family owner can transfer ownership.');
  }
  if (actorId === newOwnerUserId) {
    throw new ApiError(StatusCodes.BAD_REQUEST, 'You are already the owner.');
  }
  const target = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    newOwnerUserId
  );
  if (!target) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Target user is not a family member.');
  }

  await database.$transaction([
    database.familyMember.updateMany({
      where: { familyId, userId: newOwnerUserId },
      data: { role: FamilyRole.OWNER },
    }),
    database.familyMember.updateMany({
      where: { familyId, userId: actorId },
      data: { role: FamilyRole.MEMBER },
    }),
    database.family.update({ where: { id: familyId }, data: { createdBy: newOwnerUserId } }),
  ]);

  return { previousOwnerUserId: actorId, newOwnerUserId };
};

const addFamilyOwner = async (actorId: string, payload: IAddFamilyOwnerPayload) => {
  const { familyId, newOwnerUserId } = payload;

  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }
  // Step:2 Ensure requester is current owner
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only current owner can add another owner.');
  }

  // Step:3 Prevent no-op transfer
  if (actorId === newOwnerUserId) {
    throw new ApiError(StatusCodes.BAD_REQUEST, 'You are already the owner.');
  }

  // Step:4 New owner must be a member
  const newOwnerMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    newOwnerUserId
  );
  if (!newOwnerMembership) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Target user is not a family member.');
  }

  // Step:5 Promote the target member to OWNER and keep current owner as OWNER
  await FamilyMemberRepository.updateMemberRole(familyId, newOwnerUserId, FamilyRole.OWNER);

  // Step:6 Return previous and new owner IDs
  return {
    previousOwnerUserId: actorId,
    newOwnerUserId,
  };
};

const updateOwnerIndependentStatus = async (
  actorId: string,
  familyId: string,
  targetUserId: string,
  hasSeparateAccount: boolean
) => {
  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }

  // Step:2 Ensure requester is current owner
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only family owner can update independence status.');
  }

  // Step:3 Ensure target user is a member in this family
  const targetMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    targetUserId
  );
  if (!targetMembership) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Target user is not a family member.');
  }

  // Step:4 Prevent owner from activating themselves
  if (actorId === targetUserId) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      'You cannot change your own independence status here.'
    );
  }

  // Step:5 Update member's independence status via UserService
  return UserService.updateUserIndependentStatus(targetUserId, hasSeparateAccount, actorId, {
    allowOwnerOverride: true,
  });
};

/**
 * Add existing users (the owner's accepted connections) to a family.
 * Users who are already members are skipped, not treated as errors.
 */
const addConnectionsToFamily = async (
  actorId: string,
  payload: { familyId: string; userIds: string[]; relationShip?: FamilyRelationShip }
) => {
  const { familyId, relationShip } = payload;
  const userIds = [...new Set(payload.userIds.map(id => id.trim()).filter(Boolean))].filter(
    id => id !== actorId
  );

  // Step:1 Ensure family exists
  const family = await FamilyRepository.getFamily(familyId);
  if (!family) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Family not found.');
  }

  // Step:2 Only family owner can add members
  const actorMembership = await FamilyMemberRepository.getFamilyMemberByFamilyAndUser(
    familyId,
    actorId
  );
  if (!actorMembership || actorMembership.role !== FamilyRole.OWNER) {
    throw new ApiError(StatusCodes.FORBIDDEN, 'Only family owner can add members.');
  }
  if (userIds.length === 0) {
    throw new ApiError(StatusCodes.BAD_REQUEST, 'Select at least one connection.');
  }

  // Step:3 Only accepted connections of the owner can be added
  const connections = await database.connection.findMany({
    where: {
      status: ConnectionStatus.ACCEPTED,
      OR: [
        { requesterId: actorId, receiverId: { in: userIds } },
        { receiverId: actorId, requesterId: { in: userIds } },
      ],
    },
    select: { requesterId: true, receiverId: true },
  });
  const connected = new Set(
    connections.map(c => (c.requesterId === actorId ? c.receiverId : c.requesterId))
  );
  const notConnected = userIds.filter(id => !connected.has(id));
  if (notConnected.length > 0) {
    throw new ApiError(StatusCodes.BAD_REQUEST, 'You can only add your connections.');
  }

  // Step:4 Skip people who are already in this family
  const existing = await database.familyMember.findMany({
    where: { familyId, userId: { in: userIds } },
    select: { userId: true },
  });
  const existingIds = new Set(existing.map(m => m.userId));
  const toAdd = userIds.filter(id => !existingIds.has(id));

  if (toAdd.length > 0) {
    await database.familyMember.createMany({
      data: toAdd.map(userId => ({
        familyId,
        userId,
        role: FamilyRole.MEMBER,
        relationShip: relationShip ?? FamilyRelationShip.Other,
      })),
      skipDuplicates: true,
    });
  }

  return { added: toAdd, alreadyMembers: [...existingIds] };
};

export const FamilyMemberService = {
  addFamilyMember,
  addConnectionsToFamily,
  getFamilyMembersByFamilyId,
  removeFamilyMember,
  addFamilyOwner,
  transferFamilyOwnership,
  updateOwnerIndependentStatus,
};
