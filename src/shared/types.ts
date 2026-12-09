export type GameMode = "local" | "ai" | "online";
export type GamePhase = "lobby" | "playing" | "finished";
export type TokenColor = "crimson" | "cobalt" | "emerald" | "amber";
export type JumpType = "ladder" | "snake";

export const TOKEN_COLORS: readonly TokenColor[] = [
  "crimson",
  "cobalt",
  "emerald",
  "amber",
] as const;

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
export const BOARD_SIZE = 100;
export const MAX_WS_MESSAGE_BYTES = 1024;

export interface BoardJump {
  readonly from: number;
  readonly to: number;
  readonly type: JumpType;
}

export interface PlayerState {
  id: string;
  name: string;
  color: TokenColor;
  position: number;
  isBot: boolean;
  connected: boolean;
}

export interface MoveEvent {
  playerId: string;
  playerName: string;
  roll: number;
  from: number;
  landed: number;
  finalPosition: number;
  jump: BoardJump | null;
  bounced: boolean;
  extraTurn: boolean;
  won: boolean;
}

export interface RoomState {
  roomCode: string;
  phase: GamePhase;
  hostId: string;
  turnIndex: number;
  players: PlayerState[];
  winnerId: string | null;
  lastMove: MoveEvent | null;
  turnCount: number;
  exactFinish: boolean;
  rollSixBonus: boolean;
}

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "start"; exactFinish?: boolean; rollSixBonus?: boolean }
  | { type: "roll" }
  | { type: "rematch" }
  | { type: "leave" }
  | { type: "ping" };

export type ServerMessage =
  | { type: "welcome"; playerId: string; state: RoomState }
  | { type: "state"; state: RoomState }
  | { type: "rolled"; event: MoveEvent; state: RoomState }
  | { type: "room_closed"; reason: string }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };
