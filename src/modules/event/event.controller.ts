import { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { FamilyRelationShip, UserRole } from '../../../prisma/generated/enums';
import { AuthenticatedRequest } from '../../interfaces/request.interface';
import ApiError from '../../utils/apiError';
import apiResponse from '../../utils/apiResponse';
import asyncHandler from '../../utils/asyncHandler';
import pick from '../../utils/pick';
import {
  GROUP_CONDITION_OPTIONS,
  GROUP_CRITERIA_PRESETS,
  LABEL_BASED_CRITERIA,
} from './event.constants';
import {
  EVENT_ADMIN_LIST_QUERY_KEYS,
  FEED_LIST_QUERY_KEYS,
  IFeedListFilters,
} from './event.interface';
import { EventService } from './event.service';

// POST /events
const createEvent = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const result = await EventService.createEvent(userId, req.body, req.file);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: 'Event created successfully.',
    data: result,
  });
});

// GET /events/group-options — criteria + condition choices for the group step
const getGroupOptions = asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Group options fetched successfully.',
    data: {
      criteria: GROUP_CRITERIA_PRESETS.map(preset => ({
        criteria: preset.criteria,
        label: preset.label,
        min: preset.min,
        max: preset.max,
        // Age presets resolve to a number; the rest are stored as labels.
        isLabelBased: LABEL_BASED_CRITERIA.has(preset.criteria),
      })),
      conditions: GROUP_CONDITION_OPTIONS.map(option => ({ ...option })),
    },
  });
});

// GET /events
const getEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pick(req.query, ['eventName', 'filterType', 'subcategoryId', 'programId']);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);

  const role = req.user!.role as UserRole;
  const result = await EventService.getEvents(filters, options, role);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

const pickFeedListFilters = (req: AuthenticatedRequest) =>
  pick(req.query, [...FEED_LIST_QUERY_KEYS]);

// GET /events/feed/upcoming (personalized from recent applications; same IFeedListFilters as other feeds)
const getUpcomingEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getPersonalizedUpcomingEvents(userId, filters, options);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Upcoming events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/today
const getTodayEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getTodayEvents(filters, options);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Today's events fetched successfully.",
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/history
const getHistoryEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getHistoryEvents(filters, options);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'History events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/search
const searchHomeScreenEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pickFeedListFilters(req) as IFeedListFilters;
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.searchHomeScreenEvents(filters, options);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Events search completed successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/mine — events created by the authenticated user
const getMyCreatedEvents = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getMyCreatedEvents(userId, filters, options);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Your created events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/by-family-relation
const getEventsByFamilyRelation = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const rawRelationShip = req.query.relationShip as string;

  if (
    !rawRelationShip ||
    !Object.values(FamilyRelationShip).includes(rawRelationShip as FamilyRelationShip)
  ) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      `relationShip query parameter is required and must be one of: ${Object.values(FamilyRelationShip).join(', ')}`
    );
  }

  const relationShip = rawRelationShip as FamilyRelationShip;
  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getEventsByFamilyRelation(
    userId,
    relationShip,
    filters,
    options
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/feed/by-family-member
const getEventsByFamilyMember = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const viewerId = req.user!.userId;
  const memberUserId = req.query.userId as string;

  if (!memberUserId) {
    throw new ApiError(StatusCodes.BAD_REQUEST, 'userId query parameter is required.');
  }

  const filters = pickFeedListFilters(req);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getEventsByFamilyMember(
    viewerId,
    memberUserId,
    filters,
    options
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Events fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/:eventId
const getEventById = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const role = req.user!.role as UserRole;
  const result = await EventService.getEventById(req.params.eventId as string, role);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event fetched successfully.',
    data: result,
  });
});

// GET /events/:eventId/edit-logs/:editLogId
const getEventEditLogById = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const result = await EventService.getEventEditLogById(
    req.params.eventId as string,
    req.params.editLogId as string
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event edit log fetched successfully.',
    data: result,
  });
});

// GET /events/:eventId/edit-logs
const getEventEditLogsByEventId = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pick(req.query, [...EVENT_ADMIN_LIST_QUERY_KEYS]);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getEventEditLogsByEventId(
    req.params.eventId as string,
    filters,
    options
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event edit logs fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// GET /events/:eventId/applied-events
const getAppliedEventsByEventId = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const filters = pick(req.query, [...EVENT_ADMIN_LIST_QUERY_KEYS]);
  const options = pick(req.query, ['page', 'limit', 'sortBy', 'sortOrder']);
  const result = await EventService.getAppliedEventsByEventId(
    req.params.eventId as string,
    filters,
    options
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event applications fetched successfully.',
    data: result.data,
    meta: result.meta,
  });
});

// PATCH /events/:eventId/disabled
const setEventDisabled = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const adminUserId = req.user!.userId;
  const { isDisabled } = req.body as { isDisabled: boolean };
  const result = await EventService.setEventDisabledByAdmin(
    req.params.eventId as string,
    adminUserId,
    isDisabled
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: isDisabled ? 'Event disabled successfully.' : 'Event enabled successfully.',
    data: result,
  });
});

// PATCH /events/:eventId
const updateEvent = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const result = await EventService.updateEvent(
    req.params.eventId as string,
    userId,
    req.body,
    req.file
  );

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event updated successfully.',
    data: result,
  });
});

// DELETE /events/:eventId
const deleteEvent = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const role = req.user!.role as UserRole;
  const result = await EventService.deleteEvent(req.params.eventId as string, userId, role);

  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Event deleted successfully.',
    data: result,
  });
});

// GET /events/feed/family-first-year
const getFamilyFirstEventYear = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const result = await EventService.getFamilyFirstEventYear(req.user!.userId);
  apiResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: 'Family first event year fetched successfully.',
    data: result,
  });
});

export const EventController = {
  getFamilyFirstEventYear,
  createEvent,
  getGroupOptions,
  getEvents,
  getUpcomingEvents,
  getTodayEvents,
  getHistoryEvents,
  searchHomeScreenEvents,
  getEventsByFamilyRelation,
  getEventsByFamilyMember,
  getMyCreatedEvents,
  getEventById,
  getEventEditLogById,
  getEventEditLogsByEventId,
  getAppliedEventsByEventId,
  setEventDisabled,
  updateEvent,
  deleteEvent,
};
