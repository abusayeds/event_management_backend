import { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { AuthenticatedRequest } from '../../interfaces/request.interface';
import apiResponse from '../../utils/apiResponse';
import asyncHandler from '../../utils/asyncHandler';
import pick from '../../utils/pick';
import { FamilyMemberService } from './familyMember.service';

// Add new family member with user account creation
const addFamilyMember = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const result = await FamilyMemberService.addFamilyMember(actorId, req.body);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: 'Family member added successfully.',
    data: result,
  });
});

// Get family members with filtering and pagination
const getFamilyMembersByFamilyId = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const actorId = req.user!.userId;
    const familyId = req.params.familyId as string;
    const filters = pick(req.query, ['role']);
    const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);

    const result = await FamilyMemberService.getFamilyMembersByFamilyId(
      actorId,
      familyId,
      filters,
      options
    );

    apiResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: 'Family members fetched successfully.',
      data: result.data,
      meta: result.meta,
    });
  }
);

const removeFamilyMember = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const familyId = req.params.familyId as string;
  const userId = req.params.userId as string;

  const result = await FamilyMemberService.removeFamilyMember(actorId, familyId, userId);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: result.demotedToMember
      ? 'Owner moved back to member.'
      : 'Family member removed successfully.',
    data: result,
  });
});
// Remove family member from family// Add new family owner
const addFamilyOwner = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const result = await FamilyMemberService.addFamilyOwner(actorId, req.body);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Family owner added successfully.',
    data: result,
  });
});

const transferFamilyOwnership = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const result = await FamilyMemberService.transferFamilyOwnership(actorId, req.body);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Family ownership transferred successfully.',
    data: result,
  });
});

// Update family member independence status (owner only)
const updateOwnerIndependentStatus = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const actorId = req.user!.userId;
    const familyId = req.params.familyId as string;
    const { targetUserId, hasSeparateAccount } = req.body;

    const result = await FamilyMemberService.updateOwnerIndependentStatus(
      actorId,
      familyId,
      targetUserId,
      hasSeparateAccount
    );

    apiResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: 'Owner independence status updated successfully.',
      data: result,
    });
  }
);

// Add the owner's existing connections to a family
const addConnectionsToFamily = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const result = await FamilyMemberService.addConnectionsToFamily(actorId, req.body);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message:
      result.added.length > 0
        ? `${result.added.length} member(s) added to the family.`
        : 'Selected connections are already in this family.',
    data: result,
  });
});

export const FamilyMemberController = {
  addFamilyMember,
  addConnectionsToFamily,
  getFamilyMembersByFamilyId,
  removeFamilyMember,
  addFamilyOwner,
  transferFamilyOwnership,
  updateOwnerIndependentStatus,
};
