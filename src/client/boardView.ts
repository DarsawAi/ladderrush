import { BOARD_JUMPS, JUMPS_BY_FROM, squareToCoords } from "../shared/board.ts";
import type { PlayerState } from "../shared/types.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

interface SnakePalette {
  outline: string;
  body: string;
  pattern: string;
  belly: string;
  eye: string;
}

const SNAKE_PALETTES: readonly SnakePalette[] = [
  {
    outline: "#14532d",
    body: "#22c55e",
    pattern: "#15803d",
    belly: "#bbf7d0",
    eye: "#fde047",
  },
  {
    outline: "#7f1d1d",
    body: "#ef4444",
    pattern: "#b91c1c",
    belly: "#fecaca",
    eye: "#fef08a",
  },
  {
    outline: "#581c87",
    body: "#a855f7",
    pattern: "#7e22ce",
    belly: "#e9d5ff",
    eye: "#fde047",
  },
  {
    outline: "#9a3412",
    body: "#f97316",
    pattern: "#c2410c",
    belly: "#fed7aa",
    eye: "#fef9c3",
  },
];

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

// Small decorative cartoon SVG icons for different number boxes.
function createTileIconSvg(square: number): SVGSVGElement | null {
  if (square === 100) {
    const svg = createSvgEl("svg", { viewBox: "0 0 24 24", class: "cell-icon" });
    svg.appendChild(
      createSvgEl("path", {
        d: "M7 4h10v5a5 5 0 0 1-10 0V4Zm-3 2h3v3H5a1 1 0 0 1-1-1V6Zm13 0h3v2a1 1 0 0 1-1 1h-2V6Zm-6 8h2v4h3v2H8v-2h3v-4Z",
        fill: "#f59e0b",
        stroke: "#92400e",
        "stroke-width": 1,
      })
    );
    return svg;
  }
  if (square === 1) {
    const svg = createSvgEl("svg", { viewBox: "0 0 24 24", class: "cell-icon" });
    svg.appendChild(
      createSvgEl("path", {
        d: "M5 3v18M5 4h11l-2 4 2 4H5",
        fill: "#38bdf8",
        stroke: "#0284c7",
        "stroke-width": 1.8,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );
    return svg;
  }

  // Deterministic, tasteful distribution across non-jump squares so the board feels lively.
  const iconKindBySquare: Record<number, number> = {
    6: 0, 11: 1, 16: 2, 21: 3, 29: 4, 35: 5, 38: 0, 47: 1,
    52: 2, 57: 3, 60: 4, 68: 5, 72: 0, 77: 1, 84: 2, 87: 3,
    91: 4, 94: 5, 98: 0,
  };
  const kind = iconKindBySquare[square];
  if (kind === undefined) return null;

  const svg = createSvgEl("svg", { viewBox: "0 0 24 24", class: "cell-icon" });
  switch (kind) {
    case 0: // Gold Star
      svg.appendChild(
        createSvgEl("path", {
          d: "M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.3l-5.8 3.1 1.1-6.5L2.6 9.3l6.5-.9L12 2.5z",
          fill: "#fbbf24",
          stroke: "#b45309",
          "stroke-width": 1.1,
        })
      );
      break;
    case 1: // Emerald Gem
      svg.appendChild(
        createSvgEl("polygon", {
          points: "12,3 20,9 12,21 4,9",
          fill: "#34d399",
          stroke: "#047857",
          "stroke-width": 1.2,
        })
      );
      break;
    case 2: // Four-leaf Clover / Sprout
      svg.appendChild(
        createSvgEl("circle", { cx: 9, cy: 9, r: 4, fill: "#4ade80", stroke: "#15803d", "stroke-width": 1 })
      );
      svg.appendChild(
        createSvgEl("circle", { cx: 15, cy: 9, r: 4, fill: "#4ade80", stroke: "#15803d", "stroke-width": 1 })
      );
      svg.appendChild(
        createSvgEl("circle", { cx: 12, cy: 14, r: 4, fill: "#4ade80", stroke: "#15803d", "stroke-width": 1 })
      );
      break;
    case 3: // Lightning Bolt
      svg.appendChild(
        createSvgEl("polygon", {
          points: "13,2 4,14 11,14 10,22 20,10 13,10",
          fill: "#fde047",
          stroke: "#ca8a04",
          "stroke-width": 1.1,
        })
      );
      break;
    case 4: // Mini Crown
      svg.appendChild(
        createSvgEl("path", {
          d: "M3 18h18l-1.5-9-4.5 4-3-6-3 6-4.5-4L3 18z",
          fill: "#f472b6",
          stroke: "#be185d",
          "stroke-width": 1.1,
        })
      );
      break;
    default: // Compass / Sunburst
      svg.appendChild(
        createSvgEl("circle", {
          cx: 12,
          cy: 12,
          r: 6.5,
          fill: "#fb923c",
          stroke: "#c2410c",
          "stroke-width": 1.2,
        })
      );
      svg.appendChild(
        createSvgEl("circle", { cx: 12, cy: 12, r: 2.5, fill: "#fef08a" })
      );
      break;
  }
  return svg;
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
        } else {
          const icon = createTileIconSvg(square);
          if (icon) {
            cell.appendChild(icon);
          }
        }

        this.gridEl.appendChild(cell);
      }
    }
  }

  private renderOverlay(): void {
    this.overlayEl.textContent = "";

    // Soft drop-shadow filter for cartoon depth
    const defs = createSvgEl("defs", {});
    const filter = createSvgEl("filter", {
      id: "cartoon-shadow",
      x: "-20%",
      y: "-20%",
      width: "140%",
      height: "140%",
    });
    filter.appendChild(
      createSvgEl("feDropShadow", {
        dx: "0",
        dy: "4",
        stdDeviation: "4",
        "flood-color": "#000000",
        "flood-opacity": "0.35",
      })
    );
    defs.appendChild(filter);
    this.overlayEl.appendChild(defs);

    // Draw ladders first, then snakes on top
    for (const jump of BOARD_JUMPS) {
      if (jump.type !== "ladder") continue;
      const start = squareToCoords(jump.from);
      const end = squareToCoords(jump.to);
      this.drawWoodenLadder(
        start.x * 1000,
        start.y * 1000,
        end.x * 1000,
        end.y * 1000
      );
    }

    let snakeIdx = 0;
    for (const jump of BOARD_JUMPS) {
      if (jump.type !== "snake") continue;
      const start = squareToCoords(jump.from);
      const end = squareToCoords(jump.to);
      const palette =
        SNAKE_PALETTES[snakeIdx % SNAKE_PALETTES.length] ?? SNAKE_PALETTES[0]!;
      this.drawCartoonSnake(
        start.x * 1000,
        start.y * 1000,
        end.x * 1000,
        end.y * 1000,
        palette
      );
      snakeIdx += 1;
    }
  }

  private drawWoodenLadder(
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 16;
    const ny = (dx / len) * 16;

    const g = createSvgEl("g", {
      filter: "url(#cartoon-shadow)",
      opacity: "0.94",
    });

    // Rungs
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
          stroke: "#78350f",
          "stroke-width": 9,
          "stroke-linecap": "round",
        })
      );
      g.appendChild(
        createSvgEl("line", {
          x1: rx - nx,
          y1: ry - ny,
          x2: rx + nx,
          y2: ry + ny,
          stroke: "#f59e0b",
          "stroke-width": 4.5,
          "stroke-linecap": "round",
        })
      );
    }

    // Side rails (dark wood outline + warm amber inner)
    for (const side of [-1, 1]) {
      g.appendChild(
        createSvgEl("line", {
          x1: x1 + nx * side,
          y1: y1 + ny * side,
          x2: x2 + nx * side,
          y2: y2 + ny * side,
          stroke: "#78350f",
          "stroke-width": 11,
          "stroke-linecap": "round",
        })
      );
      g.appendChild(
        createSvgEl("line", {
          x1: x1 + nx * side,
          y1: y1 + ny * side,
          x2: x2 + nx * side,
          y2: y2 + ny * side,
          stroke: "#fbbf24",
          "stroke-width": 6,
          "stroke-linecap": "round",
        })
      );
    }

    this.overlayEl.appendChild(g);
  }

  private drawCartoonSnake(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    palette: SnakePalette
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    // More S-bends for longer snakes (like the iconic 99 -> 7 top snake!)
    const waves = Math.max(2, Math.min(6, Math.round(len / 170)));
    const amplitude = Math.min(46, Math.max(24, len * 0.08));
    const segments = waves * 2;
    const points: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];

    for (let i = 1; i < segments; i++) {
      const t = i / segments;
      const dir = i % 2 === 1 ? 1 : -1;
      const envelope = Math.sin(Math.PI * t);
      const offset = dir * amplitude * (0.65 + 0.35 * envelope);
      points.push({
        x: x1 + dx * t + nx * offset,
        y: y1 + dy * t + ny * offset,
      });
    }
    points.push({ x: x2, y: y2 });

    // Build smooth quadratic spline through midpoints
    let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
    for (let i = 1; i < points.length - 1; i++) {
      const curr = points[i]!;
      const next = points[i + 1]!;
      const mx = (curr.x + next.x) / 2;
      const my = (curr.y + next.y) / 2;
      d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = points[points.length - 1]!;
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

    const g = createSvgEl("g", {
      filter: "url(#cartoon-shadow)",
      opacity: "0.95",
    });

    // Outer cartoon outline
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: palette.outline,
        "stroke-width": 20,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );

    // Main snake body
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: palette.body,
        "stroke-width": 14,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );

    // Belly / scale pattern
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: palette.pattern,
        "stroke-width": 9,
        "stroke-dasharray": "10 14",
        "stroke-linecap": "round",
      })
    );
    g.appendChild(
      createSvgEl("path", {
        d,
        fill: "none",
        stroke: palette.belly,
        "stroke-width": 3,
        "stroke-dasharray": "3 21",
        "stroke-linecap": "round",
        opacity: "0.85",
      })
    );

    // Tapered tail tip
    g.appendChild(
      createSvgEl("circle", {
        cx: x2,
        cy: y2,
        r: 4.5,
        fill: palette.belly,
        stroke: palette.outline,
        "stroke-width": 2,
      })
    );

    // Cartoon head oriented opposite to body direction
    const firstCtrl = points[1] ?? last;
    const angleRad = Math.atan2(y1 - firstCtrl.y, x1 - firstCtrl.x);
    const angleDeg = (angleRad * 180) / Math.PI;
    const head = createSvgEl("g", {
      transform: `translate(${x1.toFixed(1)}, ${y1.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`,
    });

    // Forked tongue
    head.appendChild(
      createSvgEl("path", {
        d: "M 14 0 L 25 0 M 25 0 L 30 -4 M 25 0 L 30 4",
        fill: "none",
        stroke: "#fb7185",
        "stroke-width": 2.4,
        "stroke-linecap": "round",
      })
    );

    // Head oval
    head.appendChild(
      createSvgEl("ellipse", {
        cx: 2,
        cy: 0,
        rx: 15,
        ry: 12,
        fill: palette.body,
        stroke: palette.outline,
        "stroke-width": 2.8,
      })
    );

    // Expressive cartoon eyes + slit pupils
    for (const ey of [-5.5, 5.5]) {
      head.appendChild(
        createSvgEl("circle", {
          cx: 4,
          cy: ey,
          r: 4.2,
          fill: "#ffffff",
          stroke: palette.outline,
          "stroke-width": 1.2,
        })
      );
      head.appendChild(
        createSvgEl("ellipse", {
          cx: 5.2,
          cy: ey,
          rx: 1.6,
          ry: 2.6,
          fill: "#0f172a",
        })
      );
      head.appendChild(
        createSvgEl("circle", {
          cx: 4.2,
          cy: ey - 1,
          r: 0.9,
          fill: palette.eye,
        })
      );
    }

    // Nostrils
    head.appendChild(createSvgEl("circle", { cx: 12.5, cy: -2.5, r: 1, fill: palette.outline }));
    head.appendChild(createSvgEl("circle", { cx: 12.5, cy: 2.5, r: 1, fill: palette.outline }));

    g.appendChild(head);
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
