import { DurableObject } from "cloudflare:workers";
import { applyTurn, cryptoRollDie } from "../shared/board.ts";
import {
  MAX_PLAYERS,
  MAX_WS_MESSAGE_BYTES,
  MIN_PLAYERS,
  TOKEN_COLORS,
  type PlayerState,
  type RoomState,
  type ServerMessage,
} from "../shared/types.ts";
import { isValidRoomCode, parseClientMessage } from "../shared/validation.ts";

interface SocketAttachment {
  playerId: string;
  roomCode: string;
  windowStart: number;
  msgCount: number;
  lastRollAt: number;
  roomSnapshot: RoomState | null;
}

const RATE_WINDOW_MS = 5000;
const RATE_MAX_MESSAGES = 15;
const ROLL_COOLDOWN_MS = 250;

export class GameRoom extends DurableObject<Env> {
  private roomState: RoomState | null = null;

  private getRoomState(): RoomState | null {
    if (this.roomState) return this.roomState;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.roomSnapshot) {
        this.roomState = att.roomSnapshot;
        return this.roomState;
      }
    }
    return null;
  }

  private persistEphemeralSnapshot(state: RoomState | null): void {
    this.roomState = state;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att) {
        ws.serializeAttachment({ ...att, roomSnapshot: state });
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closing.
    }
  }

  private broadcast(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore closed socket; webSocketClose handles cleanup.
      }
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const url = new URL(request.url);
    const roomCode = url.searchParams.get("code") ?? "";
    if (!isValidRoomCode(roomCode)) {
      return new Response("Invalid room code", { status: 400 });
    }

    const existingSockets = this.ctx.getWebSockets();
    if (existingSockets.length >= MAX_PLAYERS) {
      return new Response("Room is full", { status: 409 });
    }

    const state = this.getRoomState();
    if (state && state.phase !== "lobby") {
      return new Response("Match already in progress", { status: 409 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];

    const playerId = crypto.randomUUID();
    const attachment: SocketAttachment = {
      playerId,
      roomCode,
      windowStart: Date.now(),
      msgCount: 0,
      lastRollAt: 0,
      roomSnapshot: state,
    };

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    if (typeof message !== "string") {
      this.send(ws, {
        type: "error",
        code: "INVALID_FRAME",
        message: "Binary frames are not supported.",
      });
      return;
    }

    if (new TextEncoder().encode(message).byteLength > MAX_WS_MESSAGE_BYTES) {
      this.send(ws, {
        type: "error",
        code: "PAYLOAD_TOO_LARGE",
        message: "Message exceeds size limit.",
      });
      return;
    }

    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att) {
      ws.close(1008, "Missing session");
      return;
    }

    const now = Date.now();
    if (now - att.windowStart > RATE_WINDOW_MS) {
      att.windowStart = now;
      att.msgCount = 1;
    } else {
      att.msgCount += 1;
      if (att.msgCount > RATE_MAX_MESSAGES) {
        this.send(ws, {
          type: "error",
          code: "RATE_LIMITED",
          message: "Slow down! Too many requests.",
        });
        return;
      }
    }

    const parsed = parseClientMessage(message);
    if (!parsed) {
      this.send(ws, {
        type: "error",
        code: "BAD_MESSAGE",
        message: "Invalid message format.",
      });
      return;
    }

    if (parsed.type === "ping") {
      ws.serializeAttachment(att);
      this.send(ws, { type: "pong" });
      return;
    }

    let state = this.getRoomState();

    if (parsed.type === "join") {
      if (state && state.phase !== "lobby") {
        this.send(ws, {
          type: "error",
          code: "GAME_STARTED",
          message: "Game has already started.",
        });
        return;
      }

      if (!state) {
        const firstPlayer: PlayerState = {
          id: att.playerId,
          name: parsed.name,
          color: TOKEN_COLORS[0] ?? "crimson",
          position: 1,
          isBot: false,
          connected: true,
        };
        state = {
          roomCode: att.roomCode,
          phase: "lobby",
          hostId: att.playerId,
          turnIndex: 0,
          players: [firstPlayer],
          winnerId: null,
          lastMove: null,
          turnCount: 0,
          exactFinish: true,
          rollSixBonus: true,
        };
      } else {
        const existingIdx = state.players.findIndex((p) => p.id === att.playerId);
        if (existingIdx >= 0) {
          state = {
            ...state,
            players: state.players.map((p, idx) =>
              idx === existingIdx ? { ...p, name: parsed.name, connected: true } : p
            ),
          };
        } else {
          if (state.players.length >= MAX_PLAYERS) {
            this.send(ws, {
              type: "error",
              code: "ROOM_FULL",
              message: "Room is full (max 4 players).",
            });
            return;
          }
          const usedColors = new Set(state.players.map((p) => p.color));
          const nextColor =
            TOKEN_COLORS.find((c) => !usedColors.has(c)) ?? "crimson";
          const newPlayer: PlayerState = {
            id: att.playerId,
            name: parsed.name,
            color: nextColor,
            position: 1,
            isBot: false,
            connected: true,
          };
          state = {
            ...state,
            players: [...state.players, newPlayer],
          };
        }
      }

      ws.serializeAttachment(att);
      this.persistEphemeralSnapshot(state);
      this.send(ws, { type: "welcome", playerId: att.playerId, state });
      this.broadcast({ type: "state", state });
      return;
    }

    if (!state) {
      this.send(ws, {
        type: "error",
        code: "NOT_JOINED",
        message: "Join the room first.",
      });
      return;
    }

    if (parsed.type === "start") {
      if (state.hostId !== att.playerId) {
        this.send(ws, {
          type: "error",
          code: "NOT_HOST",
          message: "Only the room host can start the match.",
        });
        return;
      }
      if (state.phase !== "lobby") {
        this.send(ws, {
          type: "error",
          code: "INVALID_PHASE",
          message: "Match already started.",
        });
        return;
      }
      if (state.players.length < MIN_PLAYERS) {
        this.send(ws, {
          type: "error",
          code: "NEED_PLAYERS",
          message: "At least 2 players are required to start.",
        });
        return;
      }

      state = {
        ...state,
        phase: "playing",
        turnIndex: 0,
        winnerId: null,
        lastMove: null,
        turnCount: 0,
        exactFinish: parsed.exactFinish ?? state.exactFinish,
        rollSixBonus: parsed.rollSixBonus ?? state.rollSixBonus,
        players: state.players.map((p) => ({ ...p, position: 1 })),
      };
      ws.serializeAttachment(att);
      this.persistEphemeralSnapshot(state);
      this.broadcast({ type: "state", state });
      return;
    }

    if (parsed.type === "roll") {
      if (now - att.lastRollAt < ROLL_COOLDOWN_MS) {
        this.send(ws, {
          type: "error",
          code: "ROLL_COOLDOWN",
          message: "Please wait a moment before rolling again.",
        });
        return;
      }
      att.lastRollAt = now;

      try {
        const roll = cryptoRollDie();
        const { nextState, event } = applyTurn(state, att.playerId, roll);
        ws.serializeAttachment(att);
        this.persistEphemeralSnapshot(nextState);
        this.broadcast({ type: "rolled", event, state: nextState });
      } catch (err) {
        ws.serializeAttachment(att);
        this.send(ws, {
          type: "error",
          code: "TURN_ERROR",
          message: err instanceof Error ? err.message : "Cannot roll right now.",
        });
      }
      return;
    }

    if (parsed.type === "rematch") {
      if (state.hostId !== att.playerId) {
        this.send(ws, {
          type: "error",
          code: "NOT_HOST",
          message: "Only the host can start a rematch.",
        });
        return;
      }
      if (state.phase !== "finished") {
        this.send(ws, {
          type: "error",
          code: "INVALID_PHASE",
          message: "Match is not finished yet.",
        });
        return;
      }
      state = {
        ...state,
        phase: "playing",
        turnIndex: 0,
        winnerId: null,
        lastMove: null,
        turnCount: 0,
        players: state.players.map((p) => ({ ...p, position: 1 })),
      };
      ws.serializeAttachment(att);
      this.persistEphemeralSnapshot(state);
      this.broadcast({ type: "state", state });
      return;
    }

    if (parsed.type === "leave") {
      this.handleDisconnect(ws, att);
      ws.close(1000, "Left room");
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (att) {
      this.handleDisconnect(ws, att);
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (att) {
      this.handleDisconnect(ws, att);
    }
  }

  private handleDisconnect(ws: WebSocket, att: SocketAttachment): void {
    // Clear attachment on leaving socket immediately so nothing lingers.
    try {
      ws.serializeAttachment(null);
    } catch {
      // Ignore if already closed.
    }

    const state = this.getRoomState();
    if (!state) return;

    const remainingPlayers = state.players.filter((p) => p.id !== att.playerId);
    if (remainingPlayers.length === 0) {
      // Everything gone after play.
      this.persistEphemeralSnapshot(null);
      return;
    }

    const nextHostId =
      state.hostId === att.playerId
        ? (remainingPlayers[0]?.id ?? "")
        : state.hostId;

    let nextTurnIndex = state.turnIndex;
    if (nextTurnIndex >= remainingPlayers.length) {
      nextTurnIndex = 0;
    }

    const nextPhase =
      state.phase === "playing" && remainingPlayers.length < MIN_PLAYERS
        ? "finished"
        : state.phase;

    const nextWinnerId =
      nextPhase === "finished" && !state.winnerId
        ? (remainingPlayers[0]?.id ?? null)
        : state.winnerId;

    const nextState: RoomState = {
      ...state,
      phase: nextPhase,
      hostId: nextHostId,
      turnIndex: nextTurnIndex,
      winnerId: nextWinnerId,
      players: remainingPlayers,
    };

    this.persistEphemeralSnapshot(nextState);
    this.broadcast({ type: "state", state: nextState });
  }
}
