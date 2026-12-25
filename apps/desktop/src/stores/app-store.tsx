import { DisplayName } from "@absolute-cinema/protocol";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { MediaDescriptor, ServerMessage } from "@absolute-cinema/protocol";

import { API_URL, ApiError, api, parseInviteLink } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { credentials } from "../lib/credentials";
import { SyncClient, type Connection } from "../lib/sync-client";
import {
  isRoomActive,
  type ChatMessage,
  type CreateRoomInput,
  type DialogState,
  type JoinOutcome,
  type Preferences,
  type RoomLifecycleState,
  type RoomLive,
  type RoomSummary,
  type StoredRoom,
  type ToastMessage,
  type View,
  type WatchProgress,
} from "../lib/rooms/types";
import { describeActivity } from "../lib/rooms/activity";
import { deleteRoomArt } from "../hooks/use-room-art";

export const PREFERENCES_KEY = "ac.preferences.v1";
const ROOMS_KEY = "ac.rooms.v2";

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const SUBTITLE_SCALES = [0.8, 1, 1.2, 1.4, 1.6] as const;

export const DEFAULT_PREFERENCES: Preferences = {
  reducedMotion: false,
  defaultVolume: 100,
  defaultSpeed: 1,
  subtitleScale: 1,
  copyInvitationOnCreate: true,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, min, max)
    : fallback;
}

export function loadPreferences(): Preferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<Record<keyof Preferences, unknown>>;
    const speed = asNumber(parsed.defaultSpeed, DEFAULT_PREFERENCES.defaultSpeed, 0.5, 2);
    return {
      reducedMotion: asBoolean(
        parsed.reducedMotion,
        DEFAULT_PREFERENCES.reducedMotion,
      ),
      defaultVolume: Math.round(
        asNumber(
          parsed.defaultVolume,
          DEFAULT_PREFERENCES.defaultVolume,
          0,
          100,
        ),
      ),
      defaultSpeed: SPEED_OPTIONS.includes(speed as (typeof SPEED_OPTIONS)[number])
        ? speed
        : DEFAULT_PREFERENCES.defaultSpeed,
      subtitleScale: asNumber(
        parsed.subtitleScale,
        DEFAULT_PREFERENCES.subtitleScale,
        0.8,
        1.6,
      ),
      copyInvitationOnCreate: asBoolean(
        parsed.copyInvitationOnCreate,
        DEFAULT_PREFERENCES.copyInvitationOnCreate,
      ),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function randomHex(bytes = 8): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return Array.from(buffer, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function loadStoredRooms(): StoredRoom[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(ROOMS_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as StoredRoom[]) : [];
  } catch {
    return [];
  }
}

const STATUS_RANK: Record<RoomLifecycleState, number> = {
  live: 0,
  waiting: 1,
  reconnecting: 2,
  waking: 3,
  dormant: 4,
};

export interface Identity {
  userId: string;
  displayName: string;
  token: string;
}

function parseIdentity(saved: string | null): Identity | null {
  try {
    const value = JSON.parse(saved ?? "null") as Identity | null;
    return value?.token && value.userId ? value : null;
  } catch {
    return null;
  }
}

export interface AppStore {
  view: View;
  rooms: RoomSummary[];
  activeRooms: RoomSummary[];
  recentRooms: RoomSummary[];
  preferences: Preferences;
  dialog: DialogState;
  toasts: ToastMessage[];
  chatByRoom: Record<string, ChatMessage[]>;
  me: Identity | null;
  identityState: "loading" | "needs-name" | "ready";
  chooseName: (name: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  renameMe: (name: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  connection: Connection;
  /** Latest server state per room. */
  live: Record<string, RoomLive>;

  navigate: (view: View) => void;
  openDialog: (dialog: NonNullable<DialogState>) => void;
  closeDialog: () => void;

  openRoom: (roomId: string) => void;
  createRoom: (input: CreateRoomInput) => Promise<void>;
  joinByInvite: (link: string) => Promise<JoinOutcome>;
  archiveRoom: (roomId: string) => void;
  unarchiveRoom: (roomId: string) => void;
  deleteRoom: (roomId: string) => void;
  saveProgress: (roomId: string, progress: WatchProgress) => void;
  endRoom: (roomId: string) => Promise<void>;
  copyInvitation: (room: RoomSummary) => Promise<void>;

  sendChatMessage: (roomId: string, body: string) => void;

  /** Send a protocol event on the room socket. False when not connected. */
  syncSend: (event: string, data: unknown, requestId?: string) => boolean;
  serverNow: () => number;

  pushToast: (message: string, kind?: ToastMessage["kind"]) => void;
  dismissToast: (id: string) => void;

  updatePreferences: (patch: Partial<Preferences>) => void;
  resetPreferences: () => void;
}

const AppStoreContext = createContext<AppStore | null>(null);

const wsUrl = `${API_URL.replace(/^http/, "ws")}/v1/ws`;

export function AppProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>({ kind: "home" });
  const [stored, setStored] = useState<StoredRoom[]>(() => loadStoredRooms());
  const [live, setLive] = useState<Record<string, RoomLive>>({});
  const [invites, setInvites] = useState<Record<string, string>>({});
  const [me, setMe] = useState<Identity | null>(null);
  const [connection, setConnection] = useState<Connection>("closed");
  const [preferences, setPreferences] =
    useState<Preferences>(() => loadPreferences());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [chatByRoom, setChatByRoom] = useState<Record<string, ChatMessage[]>>(
    {},
  );

  const clientRef = useRef<SyncClient | null>(null);
  const meRef = useRef<Identity | null>(null);
  meRef.current = me;
  const identityPromise = useRef<Promise<Identity> | null>(null);

  const timers = useRef<Set<number>>(new Set());
  const schedule = useCallback((action: () => void, delay: number) => {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      action();
    }, delay);
    timers.current.add(timer);
  }, []);

  useEffect(() => {
    return () => {
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current.clear();
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(
      preferences.reducedMotion,
    );
    try {
      window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // A full or blocked storage area must not break the interface.
    }
  }, [preferences]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ROOMS_KEY, JSON.stringify(stored));
    } catch {
      // Room history is a convenience; the server is the source of truth.
    }
  }, [stored]);

  const navigate = useCallback((next: View) => {
    setDialog(null);
    setView(next);
  }, []);

  const openDialog = useCallback((next: NonNullable<DialogState>) => {
    setDialog(next);
  }, []);

  const closeDialog = useCallback(() => setDialog(null), []);

  const dismissToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, kind: ToastMessage["kind"] = "info") => {
      const toast: ToastMessage = { id: `toast-${randomHex()}`, message, kind };
      setToasts((previous) => [...previous.slice(-2), toast]);
      schedule(() => {
        setToasts((previous) =>
          previous.filter((candidate) => candidate.id !== toast.id),
        );
      }, 4600);
    },
    [schedule],
  );

  // ---- identity -----------------------------------------------------------

  const [identityState, setIdentityState] = useState<AppStore["identityState"]>("loading");

  /** Register a new device identity and remember it. */
  const register = useCallback((displayName: string): Promise<Identity> => {
    const pending: Promise<Identity> = (async () => {
      const guest = await api.guest(displayName);
      const identity: Identity = {
        userId: guest.userId,
        displayName: guest.displayName,
        token: guest.deviceToken,
      };
      await credentials.set("device", JSON.stringify(identity));
      return identity;
    })().catch((error) => {
      identityPromise.current = null;
      throw error;
    });
    identityPromise.current = pending;
    return pending;
  }, []);

  const ensureIdentity = useCallback((): Promise<Identity> => {
    identityPromise.current ??= (async () => {
      // A failed read throws: it must never look like a first launch.
      const identity = parseIdentity(await credentials.get("device"));
      if (!identity) throw new Error("Choose a name first.");
      return identity;
    })().catch((error) => {
      identityPromise.current = null;
      throw error;
    });
    return identityPromise.current;
  }, []);

  useEffect(() => {
    let disposed = false;
    credentials.get("device").then(
      (saved) => {
        if (!disposed) setIdentityState(parseIdentity(saved) ? "ready" : "needs-name");
      },
      () => {
        if (!disposed) setIdentityState("ready");
      },
    );
    return () => {
      disposed = true;
    };
  }, []);

  const chooseName = useCallback(
    async (name: string): ReturnType<AppStore["chooseName"]> => {
      const parsed = DisplayName.safeParse(name);
      if (!parsed.success) return { ok: false, message: "Use 1 to 40 characters." };
      try {
        const identity = await (identityPromise.current ?? register(parsed.data));
        setMe(identity);
        setIdentityState("ready");
        return { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not save your name.";
        return { ok: false, message };
      }
    },
    [register],
  );

  /** Run an authenticated call; if the server forgot this device, start over once. */
  const authed = useCallback(
    async <T,>(call: (identity: Identity) => Promise<T>): Promise<T> => {
      const used = ensureIdentity();
      const identity = await used;
      setMe(identity);
      try {
        return await call(identity);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "unauthenticated") throw error;
        // Calls that failed together share one new identity, under the same name.
        const fresh = await (identityPromise.current === used
          ? register(identity.displayName)
          : ensureIdentity());
        setMe(fresh);
        return call(fresh);
      }
    },
    [ensureIdentity, register],
  );

  const renameMe = useCallback(
    async (name: string): ReturnType<AppStore["renameMe"]> => {
      const parsed = DisplayName.safeParse(name);
      if (!parsed.success) return { ok: false, message: "Use 1 to 40 characters." };
      try {
        const next = await authed(async (identity) => {
          const renamed = await api.rename(identity.token, parsed.data);
          return { ...identity, displayName: renamed.displayName };
        });
        identityPromise.current = Promise.resolve(next);
        setMe(next);
        // Saving the same name again is harmless, so a failed write can just be retried.
        await credentials.set("device", JSON.stringify(next)).catch(() => {
          throw new Error("Saved, but not on this device. Try again.");
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "Could not save your name." };
      }
    },
    [authed],
  );

  // ---- server events ------------------------------------------------------

  const touchRoom = useCallback((roomId: string) => {
    const now = new Date().toISOString();
    setStored((previous) =>
      previous.map((room) => (room.id === roomId ? { ...room, lastActiveAt: now } : room)),
    );
  }, []);

  const patchLive = useCallback(
    (roomId: string, patch: (current: RoomLive) => RoomLive) => {
      setLive((previous) => {
        const current = previous[roomId];
        return current ? { ...previous, [roomId]: patch(current) } : previous;
      });
    },
    [],
  );

  const toChat = useCallback(
    (m: { id: string; senderId: string; content: string; createdAt: number }): ChatMessage => ({
      id: m.id,
      author: m.senderId === meRef.current?.userId ? "you" : "partner",
      body: m.content,
      at: new Date(m.createdAt).toISOString(),
    }),
    [],
  );

  const applySnapshot = useCallback(
    (data: Extract<ServerMessage, { event: "room.snapshot" }>["data"]) => {
      const { room, members, media, timeline, recentMessages } = data;
      setLive((previous) => ({
        ...previous,
        [room.id]: {
          members,
          timeline,
          media,
          readyBy: previous[room.id]?.readyBy ?? [],
          mismatchedBy: previous[room.id]?.mismatchedBy ?? [],
          ended: false,
        },
      }));
      setChatByRoom((previous) => ({ ...previous, [room.id]: recentMessages.map(toChat) }));
    },
    [toChat],
  );

  // Room-scoped events carry no room id: the socket follows exactly one room.
  const currentRoomId = view.kind === "room" ? view.roomId : null;
  const currentRoomRef = useRef<string | null>(null);
  currentRoomRef.current = currentRoomId;

  const liveRef = useRef(live);
  liveRef.current = live;

  const handleRoomEvent = useCallback(
    (message: ServerMessage) => {
      const roomId = currentRoomRef.current;
      if (message.event === "room.snapshot") return applySnapshot(message.data);
      if (message.event === "error") {
        const { code } = message.data;
        if (code !== "stale_revision") {
          pushToast(message.data.message, "error");
        }
        if (roomId && (code === "room_ended" || code === "room_not_found")) {
          setLive((previous) => ({ ...previous, [roomId]: endedLive(previous[roomId]) }));
        }
        return;
      }
      if (!roomId) return;
      switch (message.event) {
        case "room.member.joined":
          patchLive(roomId, (c) => ({
            ...c,
            members: [...c.members.filter((m) => m.userId !== message.data.member.userId), message.data.member],
          }));
          pushToast(`${message.data.member.displayName} joined the room.`);
          break;
        case "room.member.updated":
          patchLive(roomId, (c) => ({
            ...c,
            members: c.members.map((m) =>
              m.userId === message.data.userId ? { ...m, displayName: message.data.displayName } : m,
            ),
          }));
          break;
        case "room.member.left":
          patchLive(roomId, (c) => ({
            ...c,
            members: c.members.filter((m) => m.userId !== message.data.userId),
            readyBy: c.readyBy.filter((id) => id !== message.data.userId),
          }));
          break;
        case "room.closed":
          patchLive(roomId, (c) => ({ ...c, ended: true }));
          pushToast("This room has ended.");
          setView({ kind: "rooms", tab: "ended" });
          break;
        case "media.proposed":
          patchLive(roomId, (c) => ({ ...c, media: message.data, readyBy: [], mismatchedBy: [] }));
          break;
        case "media.state":
          patchLive(roomId, (c) => ({
            ...c,
            readyBy: message.data.readyBy,
            mismatchedBy: message.data.mismatchedBy,
          }));
          break;
        case "playback.state": {
          const { reason: _reason, ...timeline } = message.data;
          const before = liveRef.current[roomId];
          const actor = timeline.controllerId;
          if (before && actor && actor !== meRef.current?.userId) {
            const who = before.members.find((m) => m.userId === actor)?.displayName;
            const body = describeActivity(before.timeline, message.data, who ?? "Your partner");
            if (body) {
              const id = `act-${timeline.revision}`;
              const at = new Date().toISOString();
              setChatByRoom((previous) => {
                const list = previous[roomId] ?? [];
                return list.some((m) => m.id === id)
                  ? previous
                  : { ...previous, [roomId]: [...list, { id, author: "activity", body, at }] };
              });
            }
          }
          patchLive(roomId, (c) => ({ ...c, timeline }));
          break;
        }
        case "chat.message":
          setChatByRoom((previous) => {
            const list = previous[roomId] ?? [];
            return list.some((m) => m.id === message.data.id)
              ? previous
              : { ...previous, [roomId]: [...list, toChat(message.data)] };
          });
          touchRoom(roomId);
          break;
        default:
          break;
      }
    },
    [applySnapshot, patchLive, pushToast, toChat, touchRoom],
  );

  const handlerRef = useRef(handleRoomEvent);
  handlerRef.current = handleRoomEvent;

  // Start the socket once an identity exists; it follows the room being viewed.
  useEffect(() => {
    if (identityState !== "ready") return;
    let disposed = false;
    authed(async (identity) => identity)
      .then(() => {
        if (disposed) return;
        const client = new SyncClient({
          url: wsUrl,
          getTicket: () => authed((i) => api.wsTicket(i.token)).then((t) => t.ticket),
          onMessage: (message) => handlerRef.current(message),
          onConnection: setConnection,
        });
        clientRef.current = client;
        client.setRoom(currentRoomRef.current);
        client.start();
      })
      .catch(() => {
        // Offline at launch: rooms still list from local history; actions report errors.
      });
    return () => {
      disposed = true;
      clientRef.current?.stop();
      clientRef.current = null;
    };
  }, [authed, identityState]);

  useEffect(() => {
    clientRef.current?.setRoom(currentRoomId);
  }, [currentRoomId, me]);

  // Refresh known rooms from the server once the identity is ready.
  const refreshed = useRef(false);
  useEffect(() => {
    if (!me || refreshed.current) return;
    refreshed.current = true;
    void (async () => {
      const invitesFound: Record<string, string> = {};
      await Promise.all(
        loadStoredRooms().map(async (room) => {
          const link = await credentials.get(`invite:${room.id}`).catch(() => null);
          if (link) invitesFound[room.id] = link;
          try {
            const detail = await api.getRoom(me.token, room.id);
            setLive((previous) => ({
              ...previous,
              [room.id]: {
                members: detail.room.members,
                timeline: detail.timeline,
                media: detail.media,
                readyBy: [],
                mismatchedBy: [],
                ended: detail.room.status === "ended",
              },
            }));
          } catch (error) {
            if (error instanceof ApiError && error.code !== "network") {
              setLive((previous) => ({ ...previous, [room.id]: endedLive(previous[room.id]) }));
            }
          }
        }),
      );
      setInvites(invitesFound);
    })();
  }, [me]);

  // ---- rooms --------------------------------------------------------------

  const remember = useCallback(
    (id: string, name: string, createdAt: string, isHost: boolean) => {
      setStored((previous) => [
        { id, name, createdAt, lastActiveAt: new Date().toISOString(), isHost, archived: false },
        ...previous.filter((room) => room.id !== id),
      ]);
    },
    [],
  );

  const copyInvitation = useCallback(
    async (room: RoomSummary) => {
      if (!room.inviteUrl) {
        pushToast(
          "The invitation link is only kept on the device that created the room.",
          "error",
        );
        return;
      }
      const copied = await copyText(room.inviteUrl);
      pushToast(
        copied
          ? "Invitation link copied."
          : "Could not copy the invitation. Select the link and copy it manually.",
        copied ? "info" : "error",
      );
    },
    [pushToast],
  );

  const openRoom = useCallback(
    (roomId: string) => {
      if (live[roomId]?.ended) {
        pushToast("This room has ended. Start a new one from the lobby.", "error");
        return;
      }
      touchRoom(roomId);
      setView({ kind: "room", roomId });
    },
    [live, pushToast, touchRoom],
  );

  const createRoom = useCallback(
    async ({ name }: CreateRoomInput) => {
      const created = await authed((identity) => api.createRoom(identity.token, name));
      const { room, inviteUrl } = created;
      await credentials.set(`invite:${room.id}`, inviteUrl).catch(() => undefined);
      setInvites((previous) => ({ ...previous, [room.id]: inviteUrl }));
      remember(room.id, room.name, room.createdAt, true);
      setLive((previous) => ({
        ...previous,
        [room.id]: {
          members: room.members,
          timeline: emptyTimeline(),
          media: null,
          readyBy: [],
          mismatchedBy: [],
          ended: false,
        },
      }));
      setDialog(null);
      setView({ kind: "room", roomId: room.id });
      if (preferences.copyInvitationOnCreate) {
        const copied = await copyText(inviteUrl);
        pushToast(
          copied
            ? "Room created. Invitation link copied."
            : "Room created. Copy the invite link from the room.",
          copied ? "info" : "error",
        );
      } else {
        pushToast("Room created. Send the invite link to your person.");
      }
    },
    [authed, preferences.copyInvitationOnCreate, pushToast, remember],
  );

  const joinByInvite = useCallback(
    async (link: string): Promise<JoinOutcome> => {
      const parsed = parseInviteLink(link);
      if (!parsed) return { ok: false, message: "That is not a valid invitation link." };
      try {
        const detail = await authed((identity) =>
          api.joinRoom(identity.token, parsed.roomId, parsed.inviteToken),
        );
        const { room } = detail;
        remember(room.id, room.name, room.createdAt, false);
        setLive((previous) => ({
          ...previous,
          [room.id]: {
            members: room.members,
            timeline: detail.timeline,
            media: detail.media,
            readyBy: [],
            mismatchedBy: [],
            ended: false,
          },
        }));
        setDialog(null);
        setView({ kind: "room", roomId: room.id });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: joinMessage(error) };
      }
    },
    [authed, remember],
  );

  const archiveRoom = useCallback(
    (roomId: string) => {
      setStored((previous) =>
        previous.map((room) => (room.id === roomId ? { ...room, archived: true } : room)),
      );
      if (view.kind === "room" && view.roomId === roomId) setView({ kind: "rooms", tab: "archived" });
      pushToast("Room archived. You can restore it from My rooms.");
    },
    [pushToast, view],
  );

  const unarchiveRoom = useCallback(
    (roomId: string) => {
      setStored((previous) =>
        previous.map((room) => (room.id === roomId ? { ...room, archived: false } : room)),
      );
      pushToast("Room restored.");
    },
    [pushToast],
  );

  const saveProgress = useCallback((roomId: string, progress: WatchProgress) => {
    setStored((previous) =>
      previous.map((room) => (room.id === roomId ? { ...room, progress } : room)),
    );
  }, []);

  const deleteRoom = useCallback(
    (roomId: string) => {
      deleteRoomArt(roomId);
      setStored((previous) => previous.filter((room) => room.id !== roomId));
      setLive((previous) => omit(previous, roomId));
      setChatByRoom((previous) => omit(previous, roomId));
      void credentials.delete(`invite:${roomId}`).catch(() => undefined);
      setDialog(null);
      setView((current) =>
        current.kind === "room" && current.roomId === roomId ? { kind: "rooms" } : current,
      );
      pushToast("Room removed from this device.");
    },
    [pushToast],
  );

  const endRoom = useCallback(
    async (roomId: string) => {
      const isHost = stored.find((room) => room.id === roomId)?.isHost ?? false;
      try {
        await authed((identity) =>
          isHost ? api.closeRoom(identity.token, roomId) : api.leaveRoom(identity.token, roomId),
        );
      } catch (error) {
        if (!(error instanceof ApiError) || error.code === "network") {
          pushToast(error instanceof Error ? error.message : "Could not reach the server.", "error");
          return;
        }
      }
      setLive((previous) => ({ ...previous, [roomId]: endedLive(previous[roomId]) }));
      setView({ kind: "rooms", tab: "ended" });
      pushToast(isHost ? "Room ended." : "You left the room.");
    },
    [authed, pushToast, stored],
  );

  // ---- chat and sync passthrough -----------------------------------------

  const syncSend = useCallback(
    (event: string, data: unknown, requestId?: string) =>
      clientRef.current?.send(event, data, requestId) ?? false,
    [],
  );

  const serverNow = useCallback(() => clientRef.current?.serverNow() ?? Date.now(), []);

  const sendChatMessage = useCallback(
    (_roomId: string, body: string) => {
      const content = body.trim().slice(0, 2000);
      if (!content) return;
      if (!syncSend("chat.send", { clientId: `local_${randomHex()}`, content })) {
        pushToast("Not connected to the server. Message not sent.", "error");
      }
    },
    [pushToast, syncSend],
  );

  const updatePreferences = useCallback((patch: Partial<Preferences>) => {
    setPreferences((previous) => ({ ...previous, ...patch }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
    try {
      window.localStorage.removeItem(PREFERENCES_KEY);
    } catch {
      // Ignore storage failures; defaults are already applied.
    }
    setDialog(null);
    pushToast("Local preferences reset to defaults.");
  }, [pushToast]);

  // ---- derived room list -------------------------------------------------

  const rooms = useMemo<RoomSummary[]>(
    () =>
      stored.map((room) => {
        const state = live[room.id];
        const members = state?.members ?? [];
        const partner = members.find((m) => m.userId !== me?.userId);
        const viewing = view.kind === "room" && view.roomId === room.id;
        const status: RoomLifecycleState = state?.ended
          ? "dormant"
          : members.length >= 2
            ? viewing && connection !== "open"
              ? "reconnecting"
              : "live"
            : "waiting";
        return {
          id: room.id,
          name: room.name,
          status,
          participantCount: members.length,
          maxParticipants: 2,
          createdAt: room.createdAt,
          lastActiveAt: room.lastActiveAt,
          partnerDisplayName: partner?.displayName,
          lastMediaLabel: state?.media?.kind === "local" ? state.media.name : undefined,
          inviteUrl: invites[room.id] ?? null,
          progress: room.progress,
          isHost: room.isHost,
          archived: room.archived,
        };
      }),
    [connection, invites, live, me, stored, view],
  );

  const activeRooms = rooms
    .filter(isRoomActive)
    .sort(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        b.lastActiveAt.localeCompare(a.lastActiveAt),
    );

  const recentRooms = rooms
    .filter((room) => room.status === "dormant" && !room.archived)
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));

  const store: AppStore = {
    view,
    rooms,
    activeRooms,
    recentRooms,
    preferences,
    dialog,
    toasts,
    chatByRoom,
    me,
    identityState,
    chooseName,
    renameMe,
    connection,
    live,
    navigate,
    openDialog,
    closeDialog,
    openRoom,
    createRoom,
    joinByInvite,
    archiveRoom,
    unarchiveRoom,
    deleteRoom,
    saveProgress,
    endRoom,
    copyInvitation,
    sendChatMessage,
    syncSend,
    serverNow,
    pushToast,
    dismissToast,
    updatePreferences,
    resetPreferences,
  };

  return (
    <AppStoreContext.Provider value={store}>
      {children}
    </AppStoreContext.Provider>
  );
}

export function useAppStore(): AppStore {
  const store = useContext(AppStoreContext);
  if (!store) {
    throw new Error("useAppStore must be used inside AppProvider");
  }
  return store;
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

function emptyTimeline(): RoomLive["timeline"] {
  return {
    mediaId: null,
    anchorPosition: 0,
    anchorServerTime: Date.now(),
    playbackRate: 1,
    paused: true,
    revision: 0,
    controllerId: null,
  };
}

function endedLive(previous: RoomLive | undefined): RoomLive {
  return {
    members: previous?.members ?? [],
    timeline: previous?.timeline ?? emptyTimeline(),
    media: previous?.media ?? null,
    readyBy: [],
    mismatchedBy: [],
    ended: true,
  };
}

function joinMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Could not join the room.";
  switch (error.code) {
    case "room_full":
      return "This room already has two participants.";
    case "invalid_invite":
      return "This invitation is invalid or has expired.";
    case "room_not_found":
    case "room_ended":
      return "This room is no longer available.";
    case "network":
      return "Could not reach the server.";
    default:
      return error.message;
  }
}

/** Media a local file offers, in the shape the protocol expects. */
export type LocalMediaDescriptor = Extract<MediaDescriptor, { kind: "local" }>;
