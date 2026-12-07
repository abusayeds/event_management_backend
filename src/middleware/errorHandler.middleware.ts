import { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ZodError } from 'zod';
import logger from '../config/logger';
import ApiError from '../utils/apiError';
import { buildCombinedMessage, formatZodField, formatZodMessage } from '../utils/zodErrorFormatter';

// Readable names for unique fields, used in "already in use" messages.
const UNIQUE_FIELD_LABELS: Record<string, string> = {
  email: 'email address',
  username: 'username',
  accountId: 'account ID',
  name: 'name',
  programName: 'skill',
  sessionLevel: 'session',
};

// Field names of a unique constraint error. Prisma puts them in meta.target,
// or (with a driver adapter) in meta.driverAdapterError.cause.constraint.fields.
const uniqueFields = (error: { meta?: unknown; message?: string }): string[] => {
  const meta = (error.meta ?? {}) as Record<string, any>;
  const target = meta.target ?? meta.driverAdapterError?.cause?.constraint?.fields;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === 'string') return [target];
  const match = /fields: (([^)]*))/.exec(error.message ?? '');
  return match ? match[1].split(',').map(f => f.replace(/[`"s]/g, '')) : [];
};

const friendlyPrismaError = (error: { code?: string; meta?: unknown; message?: string }) => {
  switch (error.code) {
    case 'P2002': {
      const field = uniqueFields(error)
        .map(f => UNIQUE_FIELD_LABELS[f])
        .find(Boolean);
      return {
        statusCode: StatusCodes.CONFLICT,
        message: field
          ? `This ${field} is already in use. Please use a different one.`
          : 'This information is already in use. Please use a different value.',
      };
    }
    case 'P2025':
      return {
        statusCode: StatusCodes.NOT_FOUND,
        message: 'The item you are looking for was not found. It may have been removed.',
      };
    case 'P2003':
      return {
        statusCode: StatusCodes.BAD_REQUEST,
        message: 'Something you selected no longer exists. Please refresh and try again.',
      };
    case 'P2000':
      return {
        statusCode: StatusCodes.BAD_REQUEST,
        message: 'One of the values is too long. Please shorten it and try again.',
      };
    default:
      return {
        statusCode: StatusCodes.BAD_REQUEST,
        message: 'We could not save your changes. Please check your details and try again.',
      };
  }
};

const globalErrorHandler: ErrorRequestHandler = (
  error,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  let statusCode = StatusCodes.INTERNAL_SERVER_ERROR;
  let message = 'Something went wrong!';
  let errorDetails = undefined;

  // Handle Zod validation errors
  if (error instanceof ZodError) {
    statusCode = StatusCodes.BAD_REQUEST;
    errorDetails = error.issues.map(issue => {
      const field = formatZodField(issue.path);
      return {
        field,
        message: formatZodMessage(issue, field),
      };
    });
    message = buildCombinedMessage(errorDetails.map(detail => detail.message));
  }
  // Handle custom API errors
  else if (error instanceof ApiError) {
    statusCode = error.statusCode;
    message = error.message;
  }
  // Handle JWT errors
  else if (error.name === 'JsonWebTokenError') {
    statusCode = StatusCodes.UNAUTHORIZED;
    message = 'Invalid token';
  } else if (error.name === 'TokenExpiredError') {
    statusCode = StatusCodes.UNAUTHORIZED;
    message = 'Token expired';
  }
  // Handle Prisma errors
  else if (error.name === 'PrismaClientKnownRequestError') {
    const prismaError = error as { code?: string; meta?: unknown; message?: string };
    ({ statusCode, message } = friendlyPrismaError(prismaError));
    // The user sees a plain message; the details stay in the log.
    logger.warn('Prisma known error', {
      code: prismaError.code,
      meta: prismaError.meta,
      url: req.originalUrl,
      method: req.method,
    });
  } else if (error.name === 'PrismaClientUnknownRequestError') {
    statusCode = StatusCodes.INTERNAL_SERVER_ERROR;
    message = 'We could not save your changes right now. Please try again.';
  }
  // Handle network errors
  else if (error.name === 'FetchError') {
    statusCode = StatusCodes.SERVICE_UNAVAILABLE;
    message = 'External service unavailable';
  }
  // Generic error handling
  else if (error instanceof Error) {
    statusCode = StatusCodes.INTERNAL_SERVER_ERROR;
    message = error.message || 'Something went wrong!';
  }

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      error: {
        name: error?.name,
        message: error?.message,
        stack: error?.stack,
        ...(error && typeof error === 'object' ? error : {}),
      },
      url: req.originalUrl,
      method: req.method,
    });
  }

  // Send error response
  res.status(statusCode).json({
    success: false,
    statusCode,
    message,
    ...(errorDetails && { errors: errorDetails }),
    timestamp: new Date().toISOString(),
  });
};

export default globalErrorHandler;
