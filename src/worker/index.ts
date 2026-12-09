import { generateRoomCode, isValidRoomCode } from "../shared/validation.ts";

export { GameRoom } from "./room.ts";

const ALLOWED_ORIGINS = new Set([
  "https://ladderrush.pinoycodes.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:8787",
  "http://127.0.0.1:8787",
]);

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  // Allow *.workers.dev preview URLs only if HTTPS.
  if (origin.startsWith("https://") && origin.endsWith(".workers.dev")) {
    return true;
  }
  return false;
}

function apiHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check endpoint (no data, no storage).
    if (url.pathname === "/api/health" && request.method === "GET") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: apiHeaders(),
      });
    }

    // Create a fresh ephemeral room code.
    if (url.pathname === "/api/rooms" && request.method === "POST") {
      if (!isAllowedOrigin(request)) {
        return new Response(
          JSON.stringify({ error: "Forbidden origin" }),
          { status: 403, headers: apiHeaders() }
        );
      }
      const roomCode = generateRoomCode();
      return new Response(JSON.stringify({ roomCode }), {
        status: 201,
        headers: apiHeaders(),
      });
    }

    // WebSocket room endpoint: /ws/room/:code
    if (url.pathname.startsWith("/ws/room/")) {
      if (!isAllowedOrigin(request)) {
        return new Response("Forbidden origin", { status: 403 });
      }
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const roomCode = url.pathname.slice("/ws/room/".length).toUpperCase();
      if (!isValidRoomCode(roomCode)) {
        return new Response("Invalid room code", { status: 400 });
      }

      const stub = env.GAME_ROOM.getByName(roomCode);
      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set("code", roomCode);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: apiHeaders(),
      });
    }

    // Fallback to static assets binding.
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
