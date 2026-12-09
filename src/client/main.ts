import { applyTurn, cryptoRollDie } from "../shared/board.ts";
import {
  TOKEN_COLORS,
  type GameMode,
  type MoveEvent,
  type PlayerState,
  type RoomState,
  type ServerMessage,
} from "../shared/types.ts";
import { isValidRoomCode, sanitizePlayerName } from "../shared/validation.ts";
import { BoardView } from "./boardView.ts";
import { NetClient } from "./netClient.ts";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const boardGrid = $<HTMLElement>("board-grid");
const boardOverlay = document.getElementById("board-overlay") as unknown as SVGSVGElement;
const tokensLayer = $<HTMLElement>("tokens-layer");
const boardView = new BoardView(boardGrid, boardOverlay, tokensLayer);

const connectionBadge = $<HTMLElement>("connection-badge");
const turnBanner = $<HTMLElement>("turn-banner");
const btnCopyInvite = $<HTMLButtonElement>("btn-copy-invite");
const btnLeaveWipe = $<HTMLButtonElement>("btn-leave-wipe");

const panelSetup = $<HTMLElement>("panel-setup");
const panelLobby = $<HTMLElement>("panel-lobby");
const panelMatch = $<HTMLElement>("panel-match");

const setupOnline = $<HTMLElement>("setup-online");
const setupAi = $<HTMLElement>("setup-ai");
const setupLocal = $<HTMLElement>("setup-local");

const inputOnlineName = $<HTMLInputElement>("input-online-name");
const inputRoomCode = $<HTMLInputElement>("input-room-code");
const optExactFinish = $<HTMLInputElement>("opt-exact-finish");
const optRollSix = $<HTMLInputElement>("opt-roll-six");
const btnCreateRoom = $<HTMLButtonElement>("btn-create-room");
const btnJoinRoom = $<HTMLButtonElement>("btn-join-room");

const inputAiName = $<HTMLInputElement>("input-ai-name");
const selectAiCount = $<HTMLSelectElement>("select-ai-count");
const btnStartAi = $<HTMLButtonElement>("btn-start-ai");

const selectLocalCount = $<HTMLSelectElement>("select-local-count");
const localNamesList = $<HTMLElement>("local-names-list");
const btnStartLocal = $<HTMLButtonElement>("btn-start-local");

const setupError = $<HTMLElement>("setup-error");
const lobbyRoomCode = $<HTMLElement>("lobby-room-code");
const btnLobbyCopy = $<HTMLButtonElement>("btn-lobby-copy");
const lobbyPlayers = $<HTMLElement>("lobby-players");
const btnStartOnline = $<HTMLButtonElement>("btn-start-online");
const lobbyWaitMsg = $<HTMLElement>("lobby-wait-msg");
const lobbyError = $<HTMLElement>("lobby-error");

const diceVisual = $<HTMLElement>("dice-visual");
const btnRoll = $<HTMLButtonElement>("btn-roll");
const btnRematch = $<HTMLButtonElement>("btn-rematch");
const matchError = $<HTMLElement>("match-error");
const matchPlayers = $<HTMLElement>("match-players");
const moveFeed = $<HTMLElement>("move-feed");

let currentMode: GameMode = "online";
let myPlayerId: string | null = null;
let roomState: RoomState | null = null;
let moveHistory: string[] = [];
let aiTimer: number | null = null;
let rollingAnimTimer: number | null = null;

const net = new NetClient({
  onStatus: (status) => {
    if (status === "connected") {
      connectionBadge.textContent = "Online";
      connectionBadge.className = "pill pill-online";
    } else if (status === "connecting") {
      connectionBadge.textContent = "Connecting…";
      connectionBadge.className = "pill pill-muted";
    } else {
      connectionBadge.textContent =
        currentMode === "online" ? "Offline" : "Local Mode";
      connectionBadge.className = "pill pill-muted";
    }
  },
  onMessage: (msg) => handleServerMessage(msg),
});

function showError(el: HTMLElement, text: string | null): void {
  if (!text) {
    el.hidden = true;
    el.textContent = "";
  } else {
    el.hidden = false;
    el.textContent = text;
  }
}

function renderLocalNameInputs(): void {
  const count = Number(selectLocalCount.value) || 2;
  localNamesList.textContent = "";
  for (let i = 0; i < count; i++) {
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 16;
    input.value = `Player ${i + 1}`;
    input.placeholder = `Player ${i + 1}`;
    input.autocomplete = "off";
    localNamesList.appendChild(input);
  }
}

function switchSetupTab(mode: GameMode): void {
  currentMode = mode;
  document.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  setupOnline.hidden = mode !== "online";
  setupAi.hidden = mode !== "ai";
  setupLocal.hidden = mode !== "local";
  showError(setupError, null);
}

function renderPlayerList(listEl: HTMLElement, state: RoomState): void {
  listEl.textContent = "";
  const activePlayer =
    state.phase === "playing" ? state.players[state.turnIndex] : null;

  for (const p of state.players) {
    const li = document.createElement("li");
    li.className = "player-item";
    if (activePlayer?.id === p.id) li.classList.add("current");

    const meta = document.createElement("div");
    meta.className = "player-meta";

    const swatch = document.createElement("span");
    swatch.className = `swatch token-${p.color}`;
    meta.appendChild(swatch);

    const nameSpan = document.createElement("span");
    let label = p.name;
    if (p.id === myPlayerId && currentMode === "online") label += " (You)";
    if (p.id === state.hostId && state.phase === "lobby") label += " ★";
    if (p.isBot) label += " [Bot]";
    nameSpan.textContent = label;
    meta.appendChild(nameSpan);

    const posSpan = document.createElement("span");
    posSpan.textContent =
      state.phase === "lobby" ? "Ready" : `Sq ${p.position}`;

    li.appendChild(meta);
    li.appendChild(posSpan);
    listEl.appendChild(li);
  }
}

function pushFeedEvent(ev: MoveEvent): void {
  let summary = `${ev.playerName} rolled ${ev.roll} (${ev.from} → ${ev.finalPosition})`;
  if (ev.jump) {
    summary += ev.jump.type === "ladder" ? " · Ladder!" : " · Snake!";
  }
  if (ev.bounced) summary += " · Bounced";
  if (ev.extraTurn) summary += " · Bonus turn!";
  if (ev.won) summary += " · WINNER!";

  moveHistory = [summary, ...moveHistory].slice(0, 12);
  moveFeed.textContent = "";
  for (const item of moveHistory) {
    const li = document.createElement("li");
    li.textContent = item;
    moveFeed.appendChild(li);
  }
}

function renderState(): void {
  if (!roomState) {
    panelSetup.hidden = false;
    panelLobby.hidden = true;
    panelMatch.hidden = true;
    btnCopyInvite.hidden = true;
    btnLeaveWipe.hidden = true;
    turnBanner.textContent = "Choose a mode on the right to start playing.";
    boardView.clearTokens();
    return;
  }

  btnLeaveWipe.hidden = false;
  btnCopyInvite.hidden = currentMode !== "online";

  if (roomState.phase === "lobby") {
    panelSetup.hidden = true;
    panelLobby.hidden = false;
    panelMatch.hidden = true;
    lobbyRoomCode.textContent = roomState.roomCode;
    renderPlayerList(lobbyPlayers, roomState);

    const isHost = roomState.hostId === myPlayerId;
    btnStartOnline.hidden = !isHost;
    btnStartOnline.disabled = roomState.players.length < 2;
    lobbyWaitMsg.hidden = isHost;
    turnBanner.textContent = `Room ${roomState.roomCode} · ${roomState.players.length}/4 players joined`;
    boardView.syncTokens(roomState.players, null);
    return;
  }

  panelSetup.hidden = true;
  panelLobby.hidden = true;
  panelMatch.hidden = false;

  const activePlayer = roomState.players[roomState.turnIndex] ?? null;
  boardView.syncTokens(
    roomState.players,
    roomState.phase === "playing" ? (activePlayer?.id ?? null) : null
  );
  renderPlayerList(matchPlayers, roomState);

  if (roomState.phase === "finished") {
    const winnerId = roomState.winnerId;
    const winner = roomState.players.find((p) => p.id === winnerId);
    turnBanner.textContent = winner
      ? `${winner.name} wins LadderRush!`
      : "Match finished!";
    btnRoll.disabled = true;
    const canRematch =
      currentMode !== "online" || roomState.hostId === myPlayerId;
    btnRematch.hidden = !canRematch;
    return;
  }

  btnRematch.hidden = true;
  if (!activePlayer) return;

  if (currentMode === "online") {
    const myTurn = activePlayer.id === myPlayerId;
    btnRoll.disabled = !myTurn;
    turnBanner.textContent = myTurn
      ? "Your turn! Roll the dice."
      : `Waiting for ${activePlayer.name}…`;
  } else if (currentMode === "ai") {
    const humanTurn = !activePlayer.isBot;
    btnRoll.disabled = !humanTurn;
    turnBanner.textContent = humanTurn
      ? "Your turn! Roll the dice."
      : `${activePlayer.name} is rolling…`;
  } else {
    btnRoll.disabled = false;
    turnBanner.textContent = `${activePlayer.name}'s turn — Roll the dice!`;
  }
}

function animateDice(finalRoll: number): void {
  if (rollingAnimTimer !== null) {
    window.clearTimeout(rollingAnimTimer);
  }
  diceVisual.classList.add("rolling");
  diceVisual.textContent = String(finalRoll);
  rollingAnimTimer = window.setTimeout(() => {
    diceVisual.classList.remove("rolling");
    rollingAnimTimer = null;
  }, 260);
}

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case "welcome":
      myPlayerId = msg.playerId;
      roomState = msg.state;
      showError(setupError, null);
      showError(lobbyError, null);
      showError(matchError, null);
      renderState();
      break;
    case "state":
      roomState = msg.state;
      renderState();
      break;
    case "rolled":
      roomState = msg.state;
      animateDice(msg.event.roll);
      pushFeedEvent(msg.event);
      showError(matchError, null);
      renderState();
      break;
    case "room_closed":
      wipeSession();
      showError(setupError, msg.reason);
      break;
    case "error":
      if (roomState?.phase === "lobby") {
        showError(lobbyError, msg.message);
      } else if (roomState?.phase === "playing") {
        showError(matchError, msg.message);
      } else {
        showError(setupError, msg.message);
      }
      break;
    case "pong":
      break;
  }
}

function scheduleBotTurnIfNeeded(): void {
  if (aiTimer !== null) {
    window.clearTimeout(aiTimer);
    aiTimer = null;
  }
  if (currentMode !== "ai" || !roomState || roomState.phase !== "playing") {
    return;
  }
  const active = roomState.players[roomState.turnIndex];
  if (!active?.isBot) return;

  aiTimer = window.setTimeout(() => {
    if (!roomState || roomState.phase !== "playing") return;
    const current = roomState.players[roomState.turnIndex];
    if (!current?.isBot) return;
    const roll = cryptoRollDie();
    const { nextState, event } = applyTurn(roomState, current.id, roll);
    roomState = nextState;
    animateDice(event.roll);
    pushFeedEvent(event);
    renderState();
    scheduleBotTurnIfNeeded();
  }, 650);
}

function wipeSession(): void {
  if (aiTimer !== null) {
    window.clearTimeout(aiTimer);
    aiTimer = null;
  }
  net.disconnect();
  roomState = null;
  myPlayerId = null;
  moveHistory = [];
  moveFeed.textContent = "";
  diceVisual.textContent = "?";
  if (window.location.search) {
    window.history.replaceState({}, "", window.location.pathname);
  }
  renderState();
}

async function copyInviteLink(): Promise<void> {
  if (!roomState) return;
  const inviteUrl = `${window.location.origin}/?room=${roomState.roomCode}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    btnCopyInvite.textContent = "Copied!";
    btnLobbyCopy.textContent = "Copied!";
    window.setTimeout(() => {
      btnCopyInvite.textContent = "Copy Invite Link";
      btnLobbyCopy.textContent = "Copy Link";
    }, 1500);
  } catch {
    showError(lobbyError, `Share this link: ${inviteUrl}`);
  }
}

// Event bindings
document.querySelectorAll<HTMLButtonElement>(".mode-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const mode = tab.dataset.mode as GameMode | undefined;
    if (mode) switchSetupTab(mode);
  });
});

selectLocalCount.addEventListener("change", renderLocalNameInputs);

btnCreateRoom.addEventListener("click", async () => {
  const name = sanitizePlayerName(inputOnlineName.value);
  if (!name) {
    showError(setupError, "Enter a valid nickname (1–16 characters).");
    return;
  }
  showError(setupError, null);
  btnCreateRoom.disabled = true;
  try {
    const code = await net.createRoom();
    window.history.replaceState({}, "", `/?room=${code}`);
    net.connect(code, name);
  } catch (err) {
    showError(
      setupError,
      err instanceof Error ? err.message : "Failed to create room."
    );
  } finally {
    btnCreateRoom.disabled = false;
  }
});

btnJoinRoom.addEventListener("click", () => {
  const name = sanitizePlayerName(inputOnlineName.value);
  const code = inputRoomCode.value.trim().toUpperCase();
  if (!name) {
    showError(setupError, "Enter a valid nickname (1–16 characters).");
    return;
  }
  if (!isValidRoomCode(code)) {
    showError(setupError, "Enter a valid 6-character room code.");
    return;
  }
  showError(setupError, null);
  window.history.replaceState({}, "", `/?room=${code}`);
  net.connect(code, name);
});

btnStartOnline.addEventListener("click", () => {
  net.send({
    type: "start",
    exactFinish: optExactFinish.checked,
    rollSixBonus: optRollSix.checked,
  });
});

btnStartAi.addEventListener("click", () => {
  const name = sanitizePlayerName(inputAiName.value) ?? "Player 1";
  const botCount = Math.min(3, Math.max(1, Number(selectAiCount.value) || 1));
  currentMode = "ai";
  connectionBadge.textContent = "Local Mode";
  connectionBadge.className = "pill pill-muted";

  const players: PlayerState[] = [
    {
      id: "human-1",
      name,
      color: TOKEN_COLORS[0] ?? "crimson",
      position: 1,
      isBot: false,
      connected: true,
    },
  ];
  for (let i = 0; i < botCount; i++) {
    players.push({
      id: `bot-${i + 1}`,
      name: `Bot ${i + 1}`,
      color: TOKEN_COLORS[i + 1] ?? "cobalt",
      position: 1,
      isBot: true,
      connected: true,
    });
  }

  myPlayerId = "human-1";
  moveHistory = [];
  moveFeed.textContent = "";
  roomState = {
    roomCode: "LOCAL",
    phase: "playing",
    hostId: "human-1",
    turnIndex: 0,
    players,
    winnerId: null,
    lastMove: null,
    turnCount: 0,
    exactFinish: optExactFinish.checked,
    rollSixBonus: optRollSix.checked,
  };
  renderState();
});

btnStartLocal.addEventListener("click", () => {
  const inputs = Array.from(
    localNamesList.querySelectorAll<HTMLInputElement>("input")
  );
  const players: PlayerState[] = inputs.map((inp, idx) => ({
    id: `local-${idx + 1}`,
    name: sanitizePlayerName(inp.value) ?? `Player ${idx + 1}`,
    color: TOKEN_COLORS[idx] ?? "crimson",
    position: 1,
    isBot: false,
    connected: true,
  }));

  currentMode = "local";
  connectionBadge.textContent = "Local Mode";
  connectionBadge.className = "pill pill-muted";
  myPlayerId = null;
  moveHistory = [];
  moveFeed.textContent = "";
  roomState = {
    roomCode: "PASS",
    phase: "playing",
    hostId: "local-1",
    turnIndex: 0,
    players,
    winnerId: null,
    lastMove: null,
    turnCount: 0,
    exactFinish: optExactFinish.checked,
    rollSixBonus: optRollSix.checked,
  };
  renderState();
});

btnRoll.addEventListener("click", () => {
  if (!roomState || roomState.phase !== "playing") return;
  if (currentMode === "online") {
    net.send({ type: "roll" });
    return;
  }

  const active = roomState.players[roomState.turnIndex];
  if (!active || active.isBot) return;

  const roll = cryptoRollDie();
  const { nextState, event } = applyTurn(roomState, active.id, roll);
  roomState = nextState;
  animateDice(event.roll);
  pushFeedEvent(event);
  renderState();
  scheduleBotTurnIfNeeded();
});

btnRematch.addEventListener("click", () => {
  if (!roomState) return;
  if (currentMode === "online") {
    net.send({ type: "rematch" });
    return;
  }
  moveHistory = [];
  moveFeed.textContent = "";
  diceVisual.textContent = "?";
  roomState = {
    ...roomState,
    phase: "playing",
    turnIndex: 0,
    winnerId: null,
    lastMove: null,
    turnCount: 0,
    players: roomState.players.map((p) => ({ ...p, position: 1 })),
  };
  renderState();
});

btnCopyInvite.addEventListener("click", () => void copyInviteLink());
btnLobbyCopy.addEventListener("click", () => void copyInviteLink());
btnLeaveWipe.addEventListener("click", wipeSession);

window.addEventListener("beforeunload", () => {
  net.disconnect();
});

// Initialize
renderLocalNameInputs();
const urlRoom = new URLSearchParams(window.location.search)
  .get("room")
  ?.trim()
  .toUpperCase();
if (urlRoom && isValidRoomCode(urlRoom)) {
  inputRoomCode.value = urlRoom;
}
renderState();
