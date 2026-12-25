import {
  CreateRoomResponse,
  GuestResponse,
  RenameResponse,
  MessagesResponse,
  RestErrorResponse,
  RoomDetailResponse,
  WsTicketResponse,
  type ErrorCode,
} from "@absolute-cinema/protocol";
import type { z } from "zod";

export const API_URL: string =
  (import.meta.env.VITE_API_URL as string | undefined) ?? "http://127.0.0.1:3000";

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "network",
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

async function request<S extends z.ZodType>(
  schema: S | null,
  method: "GET" | "POST",
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, {
      method,
      headers: {
        ...(opts.token && { authorization: `Bearer ${opts.token}` }),
        ...(opts.body !== undefined && { "content-type": "application/json" }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError("network", "Could not reach the server.");
  }
  const text = await res.text();
  const json: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const parsed = RestErrorResponse.safeParse(json);
    throw parsed.success
      ? new ApiError(parsed.data.error.code, parsed.data.error.message, res.status)
      : new ApiError("internal", `Server error (${res.status}).`, res.status);
  }
  return schema ? schema.parse(json) : (undefined as z.infer<S>);
}

export const api = {
  guest: (displayName: string) =>
    request(GuestResponse, "POST", "/auth/guest", { body: { displayName } }),
  rename: (token: string, displayName: string) =>
    request(RenameResponse, "POST", "/me/name", { token, body: { displayName } }),
  wsTicket: (token: string) => request(WsTicketResponse, "POST", "/auth/ws-ticket", { token }),
  createRoom: (token: string, name: string) =>
    request(CreateRoomResponse, "POST", "/rooms", { token, body: { name } }),
  joinRoom: (token: string, roomId: string, inviteToken: string) =>
    request(RoomDetailResponse, "POST", `/rooms/${roomId}/join`, { token, body: { inviteToken } }),
  getRoom: (token: string, roomId: string) =>
    request(RoomDetailResponse, "GET", `/rooms/${roomId}`, { token }),
  closeRoom: (token: string, roomId: string) =>
    request(null, "POST", `/rooms/${roomId}/close`, { token }),
  leaveRoom: (token: string, roomId: string) =>
    request(null, "POST", `/rooms/${roomId}/leave`, { token }),
  messages: (token: string, roomId: string) =>
    request(MessagesResponse, "GET", `/rooms/${roomId}/messages?limit=50`, { token }),
};

/** `absolute-cinema://join?room=rm_…&token=inv_…` */
export function parseInviteLink(value: string): { roomId: string; inviteToken: string } | null {
  try {
    const url = new URL(value.trim());
    const roomId = url.searchParams.get("room");
    const inviteToken = url.searchParams.get("token");
    return roomId && inviteToken ? { roomId, inviteToken } : null;
  } catch {
    return null;
  }
}
