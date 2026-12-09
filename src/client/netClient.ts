import type { ClientMessage, ServerMessage } from "../shared/types.ts";
import { isValidRoomCode } from "../shared/validation.ts";

export interface NetCallbacks {
  onStatus: (status: "connecting" | "connected" | "disconnected") => void;
  onMessage: (msg: ServerMessage) => void;
}

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private readonly callbacks: NetCallbacks;

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
  }

  public async createRoom(): Promise<string> {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!res.ok) {
      throw new Error("Could not create room.");
    }
    const data = (await res.json()) as { roomCode?: string };
    if (!data.roomCode || !isValidRoomCode(data.roomCode)) {
      throw new Error("Invalid room code received.");
    }
    return data.roomCode;
  }

  public connect(roomCode: string, playerName: string): void {
    this.disconnect();
    this.callbacks.onStatus("connecting");

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws/room/${roomCode}`;
    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.addEventListener("open", () => {
      this.callbacks.onStatus("connected");
      this.send({ type: "join", name: playerName });
      this.pingTimer = window.setInterval(() => {
        this.send({ type: "ping" });
      }, 25000);
    });

    socket.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data) as ServerMessage;
        this.callbacks.onMessage(msg);
      } catch {
        // Ignore malformed server frame.
      }
    });

    socket.addEventListener("close", () => {
      this.clearPing();
      if (this.ws === socket) {
        this.ws = null;
        this.callbacks.onStatus("disconnected");
      }
    });

    socket.addEventListener("error", () => {
      this.clearPing();
      this.callbacks.onStatus("disconnected");
    });
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public disconnect(): void {
    this.clearPing();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: "leave" }));
        }
        this.ws.close(1000, "User left");
      } catch {
        // Ignore close error.
      }
      this.ws = null;
    }
    this.callbacks.onStatus("disconnected");
  }

  private clearPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
