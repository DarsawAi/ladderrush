import { BOARD_JUMPS, JUMPS_BY_FROM, squareToCoords } from "../shared/board.ts";
import type { PlayerState } from "../shared/types.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

export class BoardView {
  private readonly gridEl: HTMLElement;
  private readonly overlayEl: SVGSVGElement;
  private readonly tokensEl: HTMLElement;
  private readonly tokenNodes = new Map<string, HTMLElement>();

  constructor(
    gridEl: HTMLElement,
    overlayEl: SVGSVGElement,
    tokensEl: HTMLElement
  ) {
    this.gridEl = gridEl;
    this.overlayEl = overlayEl;
    this.tokensEl = tokensEl;
    this.renderGrid();
    this.renderOverlay();
  }

  private renderGrid(): void {
    this.gridEl.textContent = "";
    // Render top row (row=0) to bottom row (row=9), left col (0) to right col (9).
    for (let row = 0; row < 10; row++) {
      const rowFromBottom = 9 - row;
      for (let col = 0; col < 10; col++) {
        const posInRow = rowFromBottom % 2 === 0 ? col : 9 - col;
        const square = rowFromBottom * 10 + posInRow + 1;

        const cell = document.createElement("div");
        cell.className = "board-cell";
        if ((row + col) % 2 === 1) cell.classList.add("alt");

        const jump = JUMPS_BY_FROM.get(square);
        if (jump?.type === "ladder") cell.classList.add("has-ladder");
        if (jump?.type === "snake") cell.classList.add("has-snake");
        if (square === 100) cell.classList.add("goal-cell");

        const numEl = document.createElement("span");
        numEl.className = "cell-num";
        numEl.textContent = String(square);
        cell.appendChild(numEl);

        if (jump) {
          const tagEl = document.createElement("span");
          tagEl.className = "cell-tag";
          tagEl.textContent =
            jump.type === "ladder" ? `↑${jump.to}` : `↓${jump.to}`;
          cell.appendChild(tagEl);
        } else if (square === 100) {
          const tagEl = document.createElement("span");
          tagEl.className = "cell-tag";
          tagEl.textContent = "WIN";
          cell.appendChild(tagEl);
        }

        this.gridEl.appendChild(cell);
      }
    }
  }

  private renderOverlay(): void {
    this.overlayEl.textContent = "";
    for (const jump of BOARD_JUMPS) {
      const start = squareToCoords(jump.from);
      const end = squareToCoords(jump.to);
      const x1 = start.x * 1000;
      const y1 = start.y * 1000;
      const x2 = end.x * 1000;
      const y2 = end.y * 1000;

      if (jump.type === "ladder") {
        this.drawLadder(x1, y1, x2, y2);
      } else {
        this.drawSnake(x1, y1, x2, y2);
      }
    }
  }

  private drawLadder(x1: number, y1: number, x2: number, y2: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 14;
    const ny = (dx / len) * 14;

    const g = createSvgEl("g", { opacity: "0.88" });
    g.appendChild(
      createSvgEl("line", {
        x1: x1 - nx,
        y1: y1 - ny,
        x2: x2 - nx,
        y2: y2 - ny,
        stroke: "#10b981",
        "stroke-width": 7,
        "stroke-linecap": "round",
      })
    );
    g.appendChild(
      createSvgEl("line", {
        x1: x1 + nx,
        y1: y1 + ny,
        x2: x2 + nx,
        y2: y2 + ny,
        stroke: "#10b981",
        "stroke-width": 7,
        "stroke-linecap": "round",
      })
    );

    const steps = Math.max(4, Math.floor(len / 34));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const rx = x1 + dx * t;
      const ry = y1 + dy * t;
      g.appendChild(
        createSvgEl("line", {
          x1: rx - nx,
          y1: ry - ny,
          x2: rx + nx,
          y2: ry + ny,
          stroke: "#34d399",
          "stroke-width": 5,
          "stroke-linecap": "round",
        })
      );
    }

    this.overlayEl.appendChild(g);
  }

  private drawSnake(x1: number, y1: number, x2: number, y2: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 42;
    const ny = (dx / len) * 42;

    const cx1 = x1 + dx * 0.33 + nx;
    const cy1 = y1 + dy * 0.33 + ny;
    const cx2 = x1 + dx * 0.66 - nx;
    const cy2 = y1 + dy * 0.66 - ny;

    const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;

    const g = createSvgEl("g", { opacity: "0.86" });
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: "#f43f5e",
        "stroke-width": 11,
        "stroke-linecap": "round",
      })
    );
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: "#fda4af",
        "stroke-width": 4,
        "stroke-dasharray": "10 14",
        "stroke-linecap": "round",
      })
    );
    g.appendChild(
      createSvgEl("circle", {
        cx: x1,
        cy: y1,
        r: 12,
        fill: "#e11d48",
        stroke: "#fff",
        "stroke-width": 2,
      })
    );

    this.overlayEl.appendChild(g);
  }

  public syncTokens(players: readonly PlayerState[], activePlayerId: string | null): void {
    const activeIds = new Set(players.map((p) => p.id));
    for (const [id, node] of this.tokenNodes.entries()) {
      if (!activeIds.has(id)) {
        node.remove();
        this.tokenNodes.delete(id);
      }
    }

    // Group players by square so overlapping tokens fan out cleanly.
    const bySquare = new Map<number, PlayerState[]>();
    for (const p of players) {
      const list = bySquare.get(p.position) ?? [];
      list.push(p);
      bySquare.set(p.position, list);
    }

    for (const p of players) {
      let node = this.tokenNodes.get(p.id);
      if (!node) {
        node = document.createElement("div");
        node.className = `player-token token-${p.color}`;
        node.textContent = p.name.slice(0, 2).toUpperCase();
        node.title = p.name;
        this.tokensEl.appendChild(node);
        this.tokenNodes.set(p.id, node);
      }

      node.classList.toggle("active-turn", p.id === activePlayerId);

      const coords = squareToCoords(p.position);
      const group = bySquare.get(p.position) ?? [p];
      const idx = group.indexOf(p);
      const offsets: readonly [number, number][] =
        group.length <= 1
          ? [[0, 0]]
          : [
              [-1.5, -1.5],
              [1.5, -1.5],
              [-1.5, 1.5],
              [1.5, 1.5],
            ];
      const [ox, oy] = offsets[idx % offsets.length] ?? [0, 0];

      node.style.left = `${coords.x * 100 + ox}%`;
      node.style.top = `${coords.y * 100 + oy}%`;
    }
  }

  public clearTokens(): void {
    for (const node of this.tokenNodes.values()) {
      node.remove();
    }
    this.tokenNodes.clear();
  }
}
