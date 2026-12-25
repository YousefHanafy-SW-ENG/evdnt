import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { reasonOf } from '@evdnt/core';
import { ZodError } from 'zod';
import type { ErrorCode, ErrorReply } from './types';

/** An error whose message is meant for the user. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly triesLeft?: number,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, 'not_found', `${what} was not found.`);

/** Turns any error into a clear reply. Unexpected ones go to `report`, never to the browser. */
export function errorHandler(report: (message: string) => void) {
  return (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) => {
    const { status, code, message, triesLeft } = toApiError(error);
    if (status === 500) report(`${request.method} ${request.routeOptions.url ?? 'request'} failed: ${reasonOf(error)}`);
    const body: ErrorReply = { error: { code, message, ...(triesLeft !== undefined && { triesLeft }) } };
    return reply.code(status).send(body);
  };
}

function toApiError(error: FastifyError | Error): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const text = error.issues.map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': ')).join('. ');
    return new ApiError(400, 'bad_request', text);
  }
  if (isBusy(error)) {
    return new ApiError(503, 'busy', 'The database is in use by another evdnt. Try again in a moment.');
  }
  const status = 'statusCode' in error ? (error.statusCode ?? 500) : 500;
  if (status === 413) return new ApiError(413, 'bad_request', 'The request is too big.');
  if (status === 415) return new ApiError(415, 'bad_request', 'Send the request as JSON.');
  if (status >= 400 && status < 500) {
    return new ApiError(status, 'bad_request', 'The request could not be read. Send valid JSON.');
  }
  return new ApiError(500, 'internal', 'Something went wrong. The terminal that runs evdnt says more.');
}

function isBusy(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (String((e as { code?: unknown }).code).startsWith('SQLITE_BUSY')) return true;
  }
  return false;
}
