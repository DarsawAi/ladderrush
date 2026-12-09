import { BOARD_SIZE, type BoardJump, type MoveEvent, type RoomState } from "./types.ts";

export const BOARD_JUMPS: readonly BoardJump[] = [
  // Ladders (climb up)
  { from: 4, to: 25, type: "ladder" },
  // Classic long ladder from bottom row to top row
  { from: 9, to: 94, type: "ladder" },
  { from: 33, to: 49, type: "ladder" },
  { from: 42, to: 63, type: "ladder" },
  { from: 50, to: 69, type: "ladder" },
  { from: 62, to: 81, type: "ladder" },
  { from: 74, to: 92, type: "ladder" },
  { from: 80, to: 96, type: "ladder" },
  // Snakes (slide down)
  { from: 27, to: 5, type: "snake" },
  { from: 40, to: 3, type: "snake" },
  { from: 43, to: 18, type: "snake" },
  { from: 54, to: 31, type: "snake" },
  { from: 66, to: 45, type: "snake" },
  { from: 89, to: 53, type: "snake" },
  { from: 97, to: 78, type: "snake" },
  // Classic long snake from near the top all the way down
  { from: 99, to: 7, type: "snake" },
] as const;

export const JUMPS_BY_FROM: ReadonlyMap<number, BoardJump> = new Map(
  BOARD_JUMPS.map((jump) => [jump.from, jump])
);

export interface SquareCoords {
  square: number;
  row: number; // 0 = top (91..100), 9 = bottom (1..10)
  col: number; // 0 = left, 9 = right
  x: number;   // normalized center [0..1]
  y: number;   // normalized center [0..1]
}

export function squareToCoords(square: number): SquareCoords {
  const clamped = Math.max(1, Math.min(BOARD_SIZE, Math.trunc(square)));
  const zeroBased = clamped - 1;
  const rowFromBottom = Math.floor(zeroBased / 10);
  const posInRow = zeroBased % 10;
  const col = rowFromBottom % 2 === 0 ? posInRow : 9 - posInRow;
  const row = 9 - rowFromBottom;

  return {
    square: clamped,
    row,
    col,
    x: (col + 0.5) / 10,
    y: (row + 0.5) / 10,
  };
}

export function cryptoRollDie(): number {
  const buf = new Uint32Array(1);
  // Rejection sampling avoids modulo bias on 2^32 % 6.
  const limit = Math.floor(0x100000000 / 6) * 6;
  let value = 0;
  do {
    crypto.getRandomValues(buf);
    value = buf[0] ?? 0;
  } while (value >= limit);
  return (value % 6) + 1;
}

export function applyTurn(
  state: RoomState,
  playerId: string,
  roll: number
): { nextState: RoomState; event: MoveEvent } {
  if (state.phase !== "playing") {
    throw new Error("Game is not currently active.");
  }
  if (!Number.isInteger(roll) || roll < 1 || roll > 6) {
    throw new Error("Invalid dice roll.");
  }

  const currentPlayer = state.players[state.turnIndex];
  if (!currentPlayer || currentPlayer.id !== playerId) {
    throw new Error("It is not this player's turn.");
  }

  const from = currentPlayer.position;
  const rawTarget = from + roll;
  let landed = rawTarget;
  let bounced = false;

  if (rawTarget > BOARD_SIZE) {
    if (state.exactFinish) {
      landed = BOARD_SIZE - (rawTarget - BOARD_SIZE);
      bounced = true;
    } else {
      landed = from;
    }
  }

  const jump = JUMPS_BY_FROM.get(landed) ?? null;
  const finalPosition = jump ? jump.to : landed;
  const won = finalPosition === BOARD_SIZE;
  const extraTurn = !won && state.rollSixBonus && roll === 6;

  const nextPlayers = state.players.map((p, idx) =>
    idx === state.turnIndex ? { ...p, position: finalPosition } : p
  );

  const event: MoveEvent = {
    playerId: currentPlayer.id,
    playerName: currentPlayer.name,
    roll,
    from,
    landed,
    finalPosition,
    jump,
    bounced,
    extraTurn,
    won,
  };

  const nextTurnIndex = won
    ? state.turnIndex
    : extraTurn
      ? state.turnIndex
      : (state.turnIndex + 1) % nextPlayers.length;

  const nextState: RoomState = {
    ...state,
    phase: won ? "finished" : "playing",
    players: nextPlayers,
    turnIndex: nextTurnIndex,
    winnerId: won ? currentPlayer.id : null,
    lastMove: event,
    turnCount: state.turnCount + 1,
  };

  return { nextState, event };
}
