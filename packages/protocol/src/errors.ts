import { z } from "zod";

export const ERROR_HTTP_STATUS = {
  invalid_body: 400,
  unauthenticated: 401,
  forbidden: 403,
  room_not_found: 404,
  room_full: 409,
  invalid_invite: 409,
  room_ended: 410,
  rate_limited: 429,
  internal: 500,
} as const;

export const RestErrorCode = z.enum(
  Object.keys(ERROR_HTTP_STATUS) as [
    keyof typeof ERROR_HTTP_STATUS,
    ...(keyof typeof ERROR_HTTP_STATUS)[],
  ],
);
export type RestErrorCode = z.infer<typeof RestErrorCode>;

/** Every code the WebSocket `error` event can carry. */
export const ErrorCode = z.enum([...RestErrorCode.options, "stale_revision"]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorBody = z.strictObject({
  code: ErrorCode,
  message: z.string(),
  retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).default({}),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

/** REST error envelope: `{ "error": { … } }`. */
export const RestErrorResponse = z.strictObject({ error: ErrorBody });
export type RestErrorResponse = z.infer<typeof RestErrorResponse>;
