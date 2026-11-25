import type { ErrorBody, RestErrorCode } from "@absolute-cinema/protocol";

export class AppError extends Error {
  constructor(
    readonly code: RestErrorCode | "stale_revision",
    message: string,
    readonly details: Record<string, unknown> = {},
    readonly retryable = false,
  ) {
    super(message);
  }

  body(): ErrorBody {
    return { code: this.code, message: this.message, retryable: this.retryable, details: this.details };
  }
}

export const unauthenticated = () => new AppError("unauthenticated", "Missing or invalid credentials.");
export const forbidden = (message = "You are not allowed to do that.", details = {}) =>
  new AppError("forbidden", message, details);
export const roomNotFound = () => new AppError("room_not_found", "Room not found.");
export const roomEnded = () => new AppError("room_ended", "This room has ended.");
