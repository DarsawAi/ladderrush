import { describe, expect, it } from "vitest";
import {
  BOARD_JUMPS,
  applyTurn,
  cryptoRollDie,
  squareToCoords,
} from "./board.ts";
import type { RoomState } from "./types.ts";
import {
  generateRoomCode,
  isValidRoomCode,
  parseClientMessage,
  sanitizePlayerName,
} from "./validation.ts";

function makePlayingState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    roomCode: "ABC234",
    phase: "playing",
    hostId: "p1",
    turnIndex: 0,
    players: [
      {
        id: "p1",
        name: "Alice",
        color: "crimson",
        position: 1,
        isBot: false,
        connected: true,
      },
      {
        id: "p2",
        name: "Bob",
        color: "cobalt",
        position: 1,
        isBot: false,
        connected: true,
      },
    ],
    winnerId: null,
    lastMove: null,
    turnCount: 0,
    exactFinish: true,
    rollSixBonus: true,
    ...overrides,
  };
}

describe("board coordinates and jumps", () => {
  it("maps boustrophedon squares accurately", () => {
    expect(squareToCoords(1)).toMatchObject({ row: 9, col: 0 });
    expect(squareToCoords(10)).toMatchObject({ row: 9, col: 9 });
    expect(squareToCoords(11)).toMatchObject({ row: 8, col: 9 });
    expect(squareToCoords(20)).toMatchObject({ row: 8, col: 0 });
    expect(squareToCoords(100)).toMatchObject({ row: 0, col: 0 });
  });

  it("has completely disjoint snake and ladder endpoints", () => {
    const used = new Set<number>();
    for (const jump of BOARD_JUMPS) {
      expect(jump.from).not.toBe(1);
      expect(jump.from).not.toBe(100);
      expect(used.has(jump.from)).toBe(false);
      expect(used.has(jump.to)).toBe(false);
      used.add(jump.from);
      used.add(jump.to);
    }
  });
});

describe("turn engine", () => {
  it("climbs a ladder and advances turn", () => {
    const state = makePlayingState();
    const { nextState, event } = applyTurn(state, "p1", 3); // 1 + 3 = 4 -> ladder to 25
    expect(event.from).toBe(1);
    expect(event.landed).toBe(4);
    expect(event.finalPosition).toBe(25);
    expect(event.jump?.type).toBe("ladder");
    expect(nextState.turnIndex).toBe(1);
  });

  it("grants bonus turn on rolling 6", () => {
    const state = makePlayingState();
    const { nextState, event } = applyTurn(state, "p1", 6);
    expect(event.extraTurn).toBe(true);
    expect(nextState.turnIndex).toBe(0);
  });

  it("bounces back when overshooting 100 with exactFinish", () => {
    const state = makePlayingState({
      players: [
        {
          id: "p1",
          name: "Alice",
          color: "crimson",
          position: 98,
          isBot: false,
          connected: true,
        },
        {
          id: "p2",
          name: "Bob",
          color: "cobalt",
          position: 1,
          isBot: false,
          connected: true,
        },
      ],
    });
    // 98 + 5 = 103 -> bounce to 97 -> snake 97 -> 78!
    const { nextState, event } = applyTurn(state, "p1", 5);
    expect(event.bounced).toBe(true);
    expect(event.landed).toBe(97);
    expect(event.finalPosition).toBe(78);
    expect(nextState.phase).toBe("playing");
  });

  it("wins on exact 100", () => {
    const state = makePlayingState({
      players: [
        {
          id: "p1",
          name: "Alice",
          color: "crimson",
          position: 96,
          isBot: false,
          connected: true,
        },
        {
          id: "p2",
          name: "Bob",
          color: "cobalt",
          position: 1,
          isBot: false,
          connected: true,
        },
      ],
    });
    const { nextState, event } = applyTurn(state, "p1", 4);
    expect(event.won).toBe(true);
    expect(nextState.phase).toBe("finished");
    expect(nextState.winnerId).toBe("p1");
  });

  it("rejects out-of-turn rolls", () => {
    const state = makePlayingState();
    expect(() => applyTurn(state, "p2", 3)).toThrow();
  });

  it("rolls dice within 1..6 using CSPRNG", () => {
    for (let i = 0; i < 30; i++) {
      const r = cryptoRollDie();
      expect(r).toBeGreaterThanOrEqual(1);
      expect(r).toBeLessThanOrEqual(6);
    }
  });
});

describe("security & input validation", () => {
  it("generates valid 6-char room codes", () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(isValidRoomCode(code)).toBe(true);
    }
    expect(isValidRoomCode("0O1IAB")).toBe(false);
    expect(isValidRoomCode("abc")).toBe(false);
  });

  it("sanitizes player names and rejects empty/control-only names", () => {
    expect(sanitizePlayerName("  Alice\u0000  ")).toBe("Alice");
    expect(sanitizePlayerName("\u200B\u0007")).toBeNull();
    expect(sanitizePlayerName("A".repeat(17))).toBeNull();
  });

  it("rejects oversized or malformed WebSocket messages", () => {
    const huge = JSON.stringify({ type: "join", name: "A".repeat(1500) });
    expect(parseClientMessage(huge)).toBeNull();
    expect(parseClientMessage("{bad json")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "hack" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "roll" }))).toEqual({
      type: "roll",
    });
  });
});
