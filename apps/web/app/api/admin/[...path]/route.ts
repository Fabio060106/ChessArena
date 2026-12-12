import { NextResponse, type NextRequest } from "next/server";
import jwt from "jsonwebtoken";
import { SESSION_COOKIE, readSession, secret } from "../../../../lib/betaSession";
import { callAuth } from "../../../../lib/authService";

export const dynamic = "force-dynamic";

/**
 * Proxy du back-office (arbitrage anti-triche) vers l'API admin du game-server.
 * Le navigateur du modérateur ne détient jamais de jeton à privilèges : il est fabriqué ici,
 * côté serveur, pour chaque requête, et seulement pour un compte connecté que le serveur de
 * jeu reconnaît comme organisateur (ADMIN_USERS). Jeton de 2 minutes.
 *
 * DEV sans session : identité « moderator-dev » (jamais en production).
 */
const GAME_SERVER = process.env.GAME_SERVER_INTERNAL_URL ?? process.env.NEXT_PUBLIC_GAME_SERVER_URL ?? "http://localhost:4000";

async function moderatorToken(req: NextRequest): Promise<string | null> {
  const key = secret();
  if (!key) return null;
  const s = readSession(req.cookies.get(SESSION_COOKIE)?.value, key);
  if (s) {
    const r = await callAuth("/auth/admin/check", { by: s.userId }, key);
    if (!r || r.data.admin !== true) return null;
    return jwt.sign({ sub: s.userId, role: "moderator" }, key, { algorithm: "HS256", expiresIn: "2m" });
  }
  if (process.env.NODE_ENV === "production") return null;
  return jwt.sign({ sub: process.env.ADMIN_DEV_USER ?? "moderator-dev", role: "moderator" }, key, { algorithm: "HS256", expiresIn: "2m" });
}

async function forward(req: NextRequest, path: string[]) {
  // seul l'arbitrage anti-triche passe par ce proxy (pas la conformité)
  if (path[0] !== "anticheat") return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  const token = await moderatorToken(req);
  if (!token) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const target = `${GAME_SERVER}/admin/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  try {
    const r = await fetch(target, {
      method: req.method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: req.method === "POST" ? await req.text() : undefined,
      cache: "no-store",
    });
    return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  } catch {
    return NextResponse.json({ error: "Le serveur de jeu ne répond pas : réessaie dans une minute." }, { status: 502 });
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, (await ctx.params).path);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, (await ctx.params).path);
}
