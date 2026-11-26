import { PROTOCOL_VERSION, ServerMessage } from "@absolute-cinema/protocol";

export type Connection = "connecting" | "open" | "closed";

const PING_MS = 5_000;
const BACKOFF_MIN_MS = 500;
const BACKOFF_MAX_MS = 15_000;

interface Options {
  url: string;
  getTicket: () => Promise<string>;
  onMessage: (message: ServerMessage) => void;
  onConnection: (state: Connection) => void;
}

/**
 * One authenticated WebSocket to the room server: ticket auth, room resume,
 * heartbeat with a server-clock estimate, and jittered exponential reconnect.
 */
export class SyncClient {
  /** Estimated `serverTime - Date.now()`, from the lowest-latency ping seen. */
  clockOffset = 0;
  private ws: WebSocket | null = null;
  private authed = false;
  private stopped = true;
  private attempt = 0;
  private roomId: string | null = null;
  private lastRevision = 0;
  private bestRtt = Number.POSITIVE_INFINITY;
  private pingTimer: number | undefined;
  private retryTimer: number | undefined;

  constructor(private opts: Options) {}

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.open();
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.retryTimer);
    this.ws?.close(1000);
    this.ws = null;
    this.teardown();
  }

  /** Follow one room (or none). Re-sent automatically after every reconnect. */
  setRoom(roomId: string | null): void {
    if (roomId === this.roomId) return;
    this.roomId = roomId;
    this.lastRevision = 0;
    if (roomId && this.authed) this.send("room.subscribe", { roomId });
  }

  send(event: string, data: unknown, requestId?: string): boolean {
    if (!this.authed || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, event, ...(requestId && { requestId }), data }));
    return true;
  }

  private async open(): Promise<void> {
    this.opts.onConnection("connecting");
    let ticket: string;
    try {
      ticket = await this.opts.getTicket();
    } catch {
      return this.scheduleRetry();
    }
    if (this.stopped) return;

    const ws = new WebSocket(this.opts.url);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ v: PROTOCOL_VERSION, event: "authenticate", data: { ticket } }));
    ws.onmessage = (event) => this.receive(String(event.data));
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.teardown();
      this.opts.onConnection("closed");
      if (!this.stopped) this.scheduleRetry();
    };
  }

  private receive(raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = ServerMessage.safeParse(json);
    if (!parsed.success) {
      console.warn("Dropped an invalid server frame", parsed.error.issues);
      return;
    }
    const message = parsed.data;

    switch (message.event) {
      case "auth.ok":
        this.authed = true;
        this.attempt = 0;
        this.opts.onConnection("open");
        this.pingTimer = window.setInterval(() => this.ping(), PING_MS);
        this.ping();
        if (this.roomId) {
          this.send("room.resume", { roomId: this.roomId, lastRevision: this.lastRevision });
        }
        break;
      case "connection.pong":
        this.sampleClock(message.data.clientSent, message.data.serverTime);
        return;
      case "room.snapshot":
        this.lastRevision = message.data.timeline.revision;
        break;
      case "playback.state":
        this.lastRevision = Math.max(this.lastRevision, message.data.revision);
        break;
    }
    this.opts.onMessage(message);
  }

  private ping(): void {
    this.send("connection.ping", { clientSent: Date.now() });
  }

  private sampleClock(clientSent: number, serverTime: number): void {
    const rtt = Date.now() - clientSent;
    this.bestRtt *= 1.05; // let a stale low-latency sample age out
    if (rtt <= this.bestRtt) {
      this.bestRtt = rtt;
      this.clockOffset = serverTime - (clientSent + rtt / 2);
    }
  }

  private teardown(): void {
    this.authed = false;
    window.clearInterval(this.pingTimer);
  }

  private scheduleRetry(): void {
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** this.attempt++);
    const delay = base * (0.8 + Math.random() * 0.4);
    this.retryTimer = window.setTimeout(() => void this.open(), delay);
  }
}
