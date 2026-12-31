import type { IncomingMessage, ServerResponse } from "node:http";
import jwt from "jsonwebtoken";
import type pg from "pg";
import type { RelayService } from "../relay/RelayService.js";
import { parsePgnImport, PGN_IMPORT_MAX_BYTES } from "../imports/pgnImport.js";
import { IMPORT_SPEEDS, importedToRepertoire, validLichessName, type ImportService, type ImportSpeed } from "../imports/lichessImport.js";
import { validChesscomName } from "../imports/chesscomImport.js";
import { REVIEW_MAX_BYTES, reviewStoreKey, validReview, type ReviewStore } from "../relay/ReviewStore.js";
import { BASES_MAX_BYTES, REPERTOIRE_MAX_BYTES, SETTINGS_MAX_BYTES, type GameRepository } from "../persistence/GameRepository.js";
import { TIME_CONTROLS, streakFromDays, todayIn, type ArenaJwtClaims, type DecisionRequest, type RgLimitKind, type TimeControlId } from "@chessarena/shared";
import type { IntegrityService } from "../fairplay/integrity.js";
import type { PgAnalysisQueue } from "../anticheat/inprocess.js";
import { PAY_METHODS, rakebackCents, validDays, type PassStore, type PayMethod } from "../pass/PassService.js";
import type { PremiumGate } from "../pass/premiumGate.js";
import type { GameServerConfig } from "../config.js";
import { CaseAlreadyResolvedError, CaseNotFoundError, type ModerationService } from "../fairplay/ModerationService.js";
import { WithdrawalError, type WithdrawalService } from "../settlement/withdrawals.js";
import { ComplianceError, LimitExceededError, type LimitsService } from "../fairplay/limits.js";
import { KycError, KycService, verifyWebhook } from "../auth/kyc.js";
import { DepositError, type DepositService } from "../settlement/deposits.js";
import { LedgerError } from "../settlement/ledger.js";
import type { GeoFilter, KillSwitch } from "../net/geoFilter.js";
import { ExportError, type RegulatoryExporter } from "../audit/regulatoryExport.js";
import { TokenBucket } from "../net/rateLimiter.js";
import { AccountError, type AccountService } from "../auth/accounts.js";
import { tournamentCard, type TournamentStore } from "../tournaments/TournamentStore.js";
import { ClubError, cleanDescription, cleanName, cleanPost, type ClubStore } from "../clubs/ClubStore.js";
import { clubSeason, monthOf, officialSeason } from "../clubs/season.js";
import { openingTree } from "../openings.js";
import { describeEntry } from "../settlement/walletLabels.js";
import { acct, type Ledger } from "../settlement/ledger.js";
import { DAILY_TOPUP } from "../dailyTopUp.js";
import { OFFICIAL_CREATOR, type ClubSeason, type SngSnapshot, type WalletResponse } from "@chessarena/shared";

/** Audience du jeton de service émis par le serveur web pour les routes /auth/* (jamais par un navigateur). */
export const AUTH_SERVICE_AUDIENCE = "chessarena-auth-service";

/**
 * API REST du game-server (même port que le WebSocket).
 *
 *  Joueur (JWT)
 *   GET  /account/compliance                  KYC, limites (utilisé / plafond / hausse en attente), exclusion, mode de session
 *   PUT  /account/limits                      { kind, amountCents }      baisse immédiate, hausse à +48 h
 *   POST /account/self-exclusion              { days } | { permanent: true }
 *   GET  /kyc/status · POST /kyc/start
 *   POST /wallet/deposits                     { amountCents, pspRef }    SANDBOX uniquement (en prod : webhook PSP)
 *   GET  /wallet/withdrawals · POST /wallet/withdrawals { amountCents }   jamais géo-filtré
 *
 *  Prestataire KYC (signature HMAC, pas de JWT)
 *   POST /kyc/webhook                         en-tête `kyc-signature: t=…,v1=…`
 *
 *  Modération (role moderator|admin)
 *   GET  /admin/anticheat/cases[?status=]  ·  GET /admin/anticheat/cases/:id  ·  POST …/:id/decision
 *
 *  Conformité (role compliance|admin)
 *   GET  /admin/compliance/kill-switch
 *   POST /admin/compliance/kill-switch        { enabled, countries?, reason }
 *   POST /admin/compliance/kyc/:userId/review { approve, note }
 *   POST /admin/compliance/exports            { from, to }   → paquet signé
 *   GET  /admin/compliance/exports/public-key
 *
 * Sécurité (OWASP ASVS) : en-têtes durcis, corps ≤ 16 Ko, JSON strict, limitation de débit
 * par IP réelle (X-Forwarded-For seulement via proxy de confiance), réponses d'erreur sans
 * détail interne, autorisation par rôle vérifiée côté serveur à chaque requête.
 */
export interface ApiDeps {
  cfg: GameServerConfig;
  /** intégrité des tournois (alertes multi-comptes, parties arrangées, sandbagging) */
  integrity?: IntegrityService | null;
  /** file d'analyse anti-triche (PostgreSQL) et analyseur intégré */
  analysisQueue?: PgAnalysisQueue | null;
  analyserActive?: boolean;
  /** Pass ChessAurum (abonnement) */
  passes?: PassStore;
  /** interrupteur « faire payer l'entraînement » (Premium) */
  premiumGate?: PremiumGate;
  /** import de parties depuis Lichess */
  imports?: ImportService;
  moderation: ModerationService | null;
  withdrawals: WithdrawalService | null;
  limits?: LimitsService | null;
  kyc?: KycService | null;
  deposits?: DepositService | null;
  killSwitch?: KillSwitch;
  geo?: GeoFilter;
  exporter?: RegulatoryExporter | null;
  pool?: pg.Pool | null;
  /** historique des parties */
  repo?: GameRepository | null;
  /** comptes joueurs (pseudo + mot de passe) */
  accounts?: AccountService | null;
  /** clubs : création, adhésion, page du club */
  clubs?: ClubStore;
  /** tournois : instantané en direct (en mémoire) ou enregistré, historique d'un joueur */
  tournaments?: { live(id: string): SngSnapshot | null; store: TournamentStore; showcase?(): { upcoming: SngSnapshot[]; running: SngSnapshot[] }; mine?(userId: string): SngSnapshot | null };
  /** grand livre : solde et mouvements du portefeuille de jetons */
  ledger?: Ledger;
  /** partie en cours d'un joueur (profil : bouton « Regarder ») */
  liveGameOf?: (userId: string) => string | null;
  /** modération du chat : privés de chat (mis à jour à chaud) */
  chatMuted?: Set<string>;
  /** signalements gardés en mémoire quand il n'y a pas de base */
  memoryReports?: Array<{ reporter: string; reported: string; gameId: string; message: string; at: string }>;
  /** anti-triche de base sans base de données (tests, développement) */
  fairplayMem?: {
    signals: Array<{ gameId: string; userId: string; white: string; black: string; result: string; timeControl: string; reasons: string[]; focusLosses: number; timeCv: number | null; moves: number; flagged: boolean; at: string; reviewed: boolean }>;
    reports: Array<{ reporter: string; reported: string; gameId: string; reason: string; at: string; reviewed: boolean }>;
  };
  /** coupe immédiatement les connexions d'un joueur (compte suspendu) */
  kickUser?: (userId: string) => void;
  /** joueur connecté en ce moment (liste d'amis) */
  isOnline?: (userId: string) => boolean;
  /** retransmissions de tournois officiels */
  relays?: RelayService;
  /** analyses pédagogiques partagées des parties retransmises */
  reviews?: ReviewStore;
  /** lien d'une retransmission (LiveChessCloud ou Lichess) → source */
  parseRelaySource?: (raw: string) => { source: "lcc" | "lichess"; id: string; round: number } | null;
}

/** dernier envoi du rappel quotidien (au plus un par jour) */
let remindersAt = 0;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

function auth(req: IncomingMessage, cfg: GameServerConfig): ArenaJwtClaims {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ") || !cfg.jwtSecret) throw new HttpError(401, "UNAUTHORIZED");
  try {
    const c = jwt.verify(h.slice(7), cfg.jwtSecret, { algorithms: ["HS256"] }) as ArenaJwtClaims;
    if (typeof c.sub !== "string" || !/^[^:\s]{1,64}$/.test(c.sub)) throw new Error();
    if ((c as { aud?: unknown }).aud !== undefined) throw new Error(); // ni session web ni jeton de service
    return c;
  } catch {
    throw new HttpError(401, "UNAUTHORIZED");
  }
}

const isModerator = (c: ArenaJwtClaims) => c.role === "moderator" || c.role === "admin";
const isCompliance = (c: ArenaJwtClaims) => c.role === "compliance" || c.role === "admin";

async function rawBody(req: IncomingMessage, limit = 16 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "PAYLOAD_TOO_LARGE");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function body(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>> {
  const ct = req.headers["content-type"] ?? "";
  if (req.method !== "GET" && !ct.startsWith("application/json")) throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE");
  const raw = await rawBody(req, limit);
  try {
    const v = JSON.parse(raw || "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "BAD_JSON");
  }
}

const LIMIT_KINDS: readonly RgLimitKind[] = ["deposit_week", "stake_week", "stake_per_entry"];
const isCents = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

// ─── Limitation de débit HTTP par IP ────────────────────────────────────────
const buckets = new Map<string, { b: TokenBucket; seen: number }>();
let lastSweep = Date.now();
function rateLimited(ip: string, cfg: GameServerConfig): boolean {
  const now = Date.now();
  if (now - lastSweep > 60_000) {                       // purge des IP inactives : mémoire bornée
    for (const [k, v] of buckets) if (now - v.seen > 300_000) buckets.delete(k);
    lastSweep = now;
  }
  let e = buckets.get(ip);
  if (!e) buckets.set(ip, (e = { b: new TokenBucket(cfg.httpRateLimit.burst, cfg.httpRateLimit.perSecond), seen: now }));
  e.seen = now;
  return !e.b.take();
}

function securityHeaders(res: ServerResponse, cfg: GameServerConfig): void {
  res.setHeader("access-control-allow-origin", cfg.corsOrigin);
  res.setHeader("vary", "origin");
  res.setHeader("access-control-allow-headers", "authorization, content-type");
  res.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("cross-origin-resource-policy", "same-site");
  if (process.env.NODE_ENV === "production") res.setHeader("strict-transport-security", "max-age=63072000; includeSubDomains");
}

/** Retourne true si la requête a été prise en charge. */
/** Classement du mois des tournois officiels : recalculé au plus une fois par minute (la page Tournois se rafraîchit souvent). */
let officialCache: { at: number; month: string; value: ClubSeason } | null = null;
async function officialSeasonCached(store: TournamentStore, now = Date.now()): Promise<ClubSeason> {
  const { start, month } = monthOf(now);
  if (officialCache && officialCache.month === month && now - officialCache.at < 60_000) return officialCache.value;
  const value = officialSeason(await store.finishedBy(OFFICIAL_CREATOR, new Date(start).toISOString(), 400), now);
  officialCache = { at: now, month, value };
  return value;
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, d: ApiDeps): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://x");
  if (!/^\/(admin|wallet|account|kyc|auth)\//.test(url.pathname)) return false;

  securityHeaders(res, d.cfg);
  const send = (status: number, payload: unknown) => res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(payload));
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return true; }

  const origin = d.geo?.originOf(req.socket.remoteAddress, req.headers) ?? { ip: req.socket.remoteAddress ?? "", country: null, source: "none" as const };
  if (rateLimited(origin.ip, d.cfg)) {
    res.setHeader("retry-after", "1");
    send(429, { error: "RATE_LIMITED" });
    return true;
  }

  const need = <T>(v: T | null | undefined): T => {
    if (!v) throw new HttpError(503, "DATABASE_REQUIRED");
    return v;
  };

  try {
    // ─── Webhook KYC : authentifié par HMAC sur le corps BRUT (pas de JWT) ────────
    if (url.pathname === "/kyc/webhook" && req.method === "POST") {
      const kyc = need(d.kyc);
      if (!d.cfg.kycWebhookSecret) throw new HttpError(503, "WEBHOOK_NOT_CONFIGURED");
      const raw = await rawBody(req, 64 * 1024);
      const sig = req.headers["kyc-signature"];
      verifyWebhook(d.cfg.kycWebhookSecret, raw, Array.isArray(sig) ? sig[0] : sig);
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { throw new HttpError(400, "BAD_JSON"); }
      const r = await kyc.applyProviderResult(KycService.parseWebhook(parsed));
      send(200, { received: true, duplicate: r.duplicate });
      return true;
    }

    // ─── Comptes : appelés par le serveur web avec un jeton de service ─────────────
    if (url.pathname.startsWith("/auth/")) {
      if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
      const h = req.headers.authorization;
      try {
        if (!h?.startsWith("Bearer ") || !d.cfg.jwtSecret) throw new Error();
        jwt.verify(h.slice(7), d.cfg.jwtSecret, { algorithms: ["HS256"], audience: AUTH_SERVICE_AUDIENCE });
      } catch { throw new HttpError(401, "UNAUTHORIZED"); }
      const accounts = need(d.accounts);
      const b = await body(req);
      const str = (v: unknown) => (typeof v === "string" ? v : "");
      const clientIp = str(b.clientIp).slice(0, 64);
      const isAdmin = (u: string) => d.cfg.adminUsers.some((a) => a.toLowerCase() === u.toLowerCase());
      try {
        // ─── mot de passe ───
        if (url.pathname === "/auth/password/change") {
          await accounts.changePassword({ userId: str(b.userId), current: str(b.current), next: str(b.next) });
          send(200, { ok: true });
          return true;
        }
        if (url.pathname === "/auth/password/reset") {
          send(200, await accounts.resetWithCode({ pseudo: str(b.pseudo), code: str(b.code), password: str(b.password), clientIp }));
          return true;
        }
        // ─── rappel quotidien : le serveur web (tâche planifiée du soir) récupère les joueurs qui l'ont activé ───
        if (url.pathname === "/auth/reminders") {
          // une fois par jour au plus : un appel répété (ou usurpé) n'envoie pas une deuxième notification
          const t = Date.now();
          if (t - remindersAt < 12 * 3_600_000) { send(200, { users: [], skipped: "TOO_SOON" }); return true; }
          remindersAt = t;
          send(200, { users: await need(d.repo).listReminders() });
          return true;
        }
        // ─── organisateur (le serveur web transmet le pseudo connecté dans `by`) ───
        if (url.pathname.startsWith("/auth/admin/")) {
          const by = str(b.by);
          if (url.pathname === "/auth/admin/check") { send(200, { admin: isAdmin(by) }); return true; }
          if (!isAdmin(by)) throw new AccountError("NOT_ADMIN", 403);
          if (url.pathname === "/auth/admin/reset-code") {
            send(200, await accounts.issueResetCode({ target: str(b.target), by }));
            return true;
          }
          if (url.pathname === "/auth/admin/reports") {
            const reports = d.pool
              ? (await d.pool.query<{ id: string; reporter_id: string; reported_id: string; game_id: string; message: string; created_at: Date }>(
                  "SELECT id, reporter_id, reported_id, game_id, message, created_at FROM chat_reports WHERE handled_at IS NULL ORDER BY created_at DESC LIMIT 100")).rows
                  .map((r) => ({ id: String(r.id), reporter: r.reporter_id, reported: r.reported_id, gameId: r.game_id, message: r.message, at: r.created_at.toISOString() }))
              : (d.memoryReports ?? []).map((r, i) => ({ id: String(i), ...r }));
            send(200, { reports, muted: [...(d.chatMuted ?? [])].sort() });
            return true;
          }
          if (url.pathname === "/auth/admin/report-done") {
            if (d.pool) await d.pool.query("UPDATE chat_reports SET handled_at = now() WHERE id = $1", [str(b.id)]);
            else d.memoryReports?.splice(Number(str(b.id)), 1);
            send(200, { ok: true });
            return true;
          }
          if (url.pathname === "/auth/admin/mute") {
            const target = (await accounts.find(str(b.target)))?.id;
            if (!target) throw new AccountError("UNKNOWN_PLAYER", 404);
            const muted = b.muted === true;
            if (d.pool) await d.pool.query(`UPDATE users SET chat_muted_at = ${muted ? "now()" : "NULL"} WHERE id = $1`, [target]);
            if (muted) d.chatMuted?.add(target); else d.chatMuted?.delete(target);
            send(200, { ok: true, userId: target, muted });
            return true;
          }
          // ─── clubs : suppression d'un club au contenu inapproprié ───
          if (url.pathname === "/auth/admin/club-delete") {
            if (!d.clubs) throw new HttpError(503, "UNAVAILABLE");
            if (!(await d.clubs.remove(str(b.target).toLowerCase()))) throw new HttpError(404, "UNKNOWN_CLUB");
            send(200, { ok: true });
            return true;
          }
          // ─── retransmissions (DGT / LiveChessCloud) ───
          if (url.pathname === "/auth/admin/relays") {
            send(200, { relays: d.relays?.list() ?? [] });
            return true;
          }
          if (url.pathname === "/auth/admin/relay-add") {
            if (!d.relays || !d.parseRelaySource) throw new HttpError(503, "UNAVAILABLE");
            const ref = d.parseRelaySource(str(b.url));
            if (!ref) throw new HttpError(400, "BAD_URL");
            const round = Number.isInteger(b.round) && (b.round as number) >= 0 && (b.round as number) < 1000 ? (b.round as number) : ref.round;
            const name = str(b.name).trim().slice(0, 80) || "Retransmission";
            const rec = await d.relays.add({ name, source: ref.source, lccId: ref.id, round, createdBy: str(b.by) || "organisateur" });
            send(200, { ok: true, relay: rec });
            return true;
          }
          if (url.pathname === "/auth/admin/relay-remove") {
            if (!d.relays) throw new HttpError(503, "UNAVAILABLE");
            send(200, { ok: await d.relays.remove(str(b.id)) });
            return true;
          }
          // ─── Premium : activations à la main (après un paiement), livre des recettes, interrupteur ───
          if (url.pathname === "/auth/admin/premium") {
            const passes = need(d.passes);
            const book = await passes.book();
            const now = Date.now();
            // les comptes ayant un accès en cours ou à venir, avec la fin de cet accès
            const members = new Map<string, { userId: string; endsAt: string; source: string }>();
            for (const x of book) {
              if (x.revokedAt || Date.parse(x.endsAt) <= now) continue;
              const m = members.get(x.userId) ?? { userId: x.userId, endsAt: x.endsAt, source: x.source };
              if (Date.parse(x.endsAt) > Date.parse(m.endsAt)) m.endsAt = x.endsAt;
              if (Date.parse(x.startsAt) <= now) m.source = x.source; // la période en cours dit d'où vient l'accès
              members.set(x.userId, m);
            }
            send(200, {
              enforced: (await d.premiumGate?.enforced()) ?? false,
              members: [...members.values()].sort((a, b) => a.endsAt.localeCompare(b.endsAt)),
              book: book.filter((x) => x.source !== "beta_trial" || x.revokedAt === null).slice(0, 500),
            });
            return true;
          }
          if (url.pathname === "/auth/admin/premium-grant") {
            const target = (await accounts.find(str(b.target)))?.id;
            if (!target) throw new AccountError("UNKNOWN_PLAYER", 404);
            if (!validDays(b.days)) throw new HttpError(400, "BAD_DAYS");
            const source = b.source === "gift" ? "gift" : "paid";
            const amount = source === "paid" && Number.isInteger(b.amountCents) && (b.amountCents as number) >= 0 && (b.amountCents as number) <= 10_000_000 ? (b.amountCents as number) : null;
            const method = source === "paid" && (PAY_METHODS as readonly string[]).includes(str(b.method)) ? (str(b.method) as PayMethod) : null;
            const note = str(b.note).trim().slice(0, 200) || null;
            const st = await need(d.passes).grant({ userId: target, days: b.days, source, amountCents: amount, method, note, by: str(b.by) });
            send(200, { ok: true, userId: target, ...st });
            return true;
          }
          if (url.pathname === "/auth/admin/premium-revoke") {
            const target = (await accounts.find(str(b.target)))?.id;
            if (!target) throw new AccountError("UNKNOWN_PLAYER", 404);
            send(200, { ok: true, userId: target, revoked: await need(d.passes).revoke(target) });
            return true;
          }
          if (url.pathname === "/auth/admin/premium-gate") {
            if (!d.premiumGate) throw new HttpError(503, "UNAVAILABLE");
            await d.premiumGate.set(b.enforced === true, str(b.by));
            send(200, { ok: true, enforced: b.enforced === true });
            return true;
          }
          // ─── anti-triche : parties à revoir, revue, suspension ───
          if (url.pathname === "/auth/admin/fairplay") {
            if (d.pool) {
              const r = await d.pool.query<{
                game_id: string; user_id: string; reasons: string[]; focus_losses: number; time_cv: number | null; moves: number; created_at: Date;
                white_id: string; black_id: string; result: string; time_control: string; reports: string[] | null;
              }>(
                `SELECT s.game_id, s.user_id, s.reasons, s.focus_losses, s.time_cv, s.moves, s.created_at,
                        g.white_id, g.black_id, g.result, g.time_control,
                        (SELECT array_agg(r.reporter_id || ' : ' || coalesce(nullif(r.reason, ''), '(sans précision)'))
                           FROM cheat_reports r WHERE r.game_id = s.game_id AND r.reported_id = s.user_id AND r.reviewed_at IS NULL) AS reports
                   FROM cheat_signals s JOIN games g ON g.id::text = s.game_id
                  WHERE s.reviewed_at IS NULL
                    AND (s.flagged OR EXISTS (SELECT 1 FROM cheat_reports r WHERE r.game_id = s.game_id AND r.reported_id = s.user_id AND r.reviewed_at IS NULL))
                  ORDER BY s.created_at DESC LIMIT 100`);
              const sus = await d.pool.query<{ id: string }>("SELECT id FROM users WHERE state = 'suspended' ORDER BY id LIMIT 200");
              send(200, {
                cases: r.rows.map((x) => ({
                  gameId: x.game_id, userId: x.user_id, reasons: x.reasons, focusLosses: x.focus_losses, timeCv: x.time_cv, moves: x.moves,
                  at: x.created_at.toISOString(), white: x.white_id, black: x.black_id, result: x.result, timeControl: x.time_control, reports: x.reports ?? [],
                })),
                suspended: sus.rows.map((x) => x.id),
              });
            } else {
              const m = d.fairplayMem ?? { signals: [], reports: [] };
              const reportsOf = (gameId: string, userId: string) => m.reports.filter((r) => !r.reviewed && r.gameId === gameId && r.reported === userId).map((r) => `${r.reporter} : ${r.reason || "(sans précision)"}`);
              send(200, {
                cases: m.signals.filter((x) => !x.reviewed && (x.flagged || reportsOf(x.gameId, x.userId).length > 0))
                  .map((x) => ({ ...x, reports: reportsOf(x.gameId, x.userId) })).reverse().slice(0, 100),
                suspended: [],
              });
            }
            return true;
          }
          if (url.pathname === "/auth/admin/game") {
            const gameId = str(b.gameId);
            const g = d.repo ? await d.repo.getGamePublic(gameId, "") : null;
            if (!g) throw new HttpError(404, "NOT_FOUND");
            send(200, g);
            return true;
          }
          if (url.pathname === "/auth/admin/fairplay-review") {
            const gameId = str(b.gameId), userId = str(b.userId), verdict = str(b.verdict);
            if (verdict !== "clean" && verdict !== "cheat") throw new HttpError(400, "BAD_VERDICT");
            if (d.pool) {
              await d.pool.query("UPDATE cheat_signals SET reviewed_at = now(), verdict = $3 WHERE game_id = $1 AND user_id = $2", [gameId, userId, verdict]);
              await d.pool.query("UPDATE cheat_reports SET reviewed_at = now() WHERE game_id = $1 AND reported_id = $2", [gameId, userId]);
              if (verdict === "cheat") await d.pool.query("UPDATE users SET state = 'suspended' WHERE id = $1 AND state IN ('active', 'withdrawal_hold')", [userId]);
            } else if (d.fairplayMem) {
              for (const x of d.fairplayMem.signals) if (x.gameId === gameId && x.userId === userId) x.reviewed = true;
              for (const x of d.fairplayMem.reports) if (x.gameId === gameId && x.reported === userId) x.reviewed = true;
            }
            if (verdict === "cheat") d.kickUser?.(userId);
            send(200, { ok: true });
            return true;
          }
          if (url.pathname === "/auth/admin/suspend") {
            const target = (await accounts.find(str(b.target)))?.id;
            if (!target) throw new AccountError("UNKNOWN_PLAYER", 404);
            const suspended = b.suspended === true;
            if (d.pool) {
              await d.pool.query(suspended
                ? "UPDATE users SET state = 'suspended' WHERE id = $1 AND state IN ('active', 'withdrawal_hold')"
                : "UPDATE users SET state = 'active' WHERE id = $1 AND state = 'suspended'", [target]);
            }
            if (suspended) d.kickUser?.(target);
            send(200, { ok: true, userId: target, suspended });
            return true;
          }
          throw new HttpError(404, "NOT_FOUND");
        }
        if (url.pathname !== "/auth/signup" && url.pathname !== "/auth/login") throw new HttpError(404, "NOT_FOUND");
        const u = url.pathname === "/auth/signup"
          ? await accounts.signup({
              pseudo: str(b.pseudo), password: str(b.password), flag: str(b.flag) || null, email: str(b.email) || null,
              adult: b.adult === true, terms: b.terms === true, betaCodeOk: b.betaCodeOk === true, clientIp,
            })
          : await accounts.login({ pseudo: str(b.pseudo), password: str(b.password), clientIp });
        send(200, u);
      } catch (e) {
        if (e instanceof AccountError) { send(e.status, { error: e.code }); return true; }
        throw e;
      }
      return true;
    }

    const claims = auth(req, d.cfg);
    // ─── Confidentialité des parties ─────────────────────────────────────────────
    const adminUser = (u: string) => d.cfg.adminUsers.some((a) => a.toLowerCase() === u.toLowerCase()) || isModerator(claims);
    const inTournament = (snap: SngSnapshot, u: string) => snap.createdBy === u || snap.players.some((p) => p.userId === u);
    /** une partie terminée : ses deux joueurs ; si c'est une partie de tournoi, ses participants et son organisateur ; l'arbitrage */
    const canSeeGame = async (g: { player?: string; opponent: string; tournamentId: string | null }, u: string) => {
      if (g.player === u || g.opponent === u || adminUser(u)) return true;
      if (!g.tournamentId || !d.tournaments) return false;
      const snap = d.tournaments.live(g.tournamentId) ?? await d.tournaments.store.load(g.tournamentId);
      return !!snap && inTournament(snap, u);
    };
    const sessionMode = async () => {
      if (!d.geo) return { mode: "PLAY_MONEY_ONLY" as const, reason: "REAL_MONEY_DISABLED" as const };
      const u = d.pool ? (await d.pool.query<{ country: string | null }>("SELECT country FROM users WHERE id = $1", [claims.sub])).rows[0] : undefined;
      const excluded = d.limits ? await d.limits.isExcluded(claims.sub) : false;
      return d.geo.modeFor(origin.country, u?.country ?? null, excluded);
    };

    // ─── Back-office anti-triche ───────────────────────────────────────────────
    if (url.pathname.startsWith("/admin/anticheat/")) {
      if (!isModerator(claims)) throw new HttpError(403, "FORBIDDEN");
      const moderation = need(d.moderation);
      if (req.method === "GET" && url.pathname === "/admin/anticheat/cases") {
        const status = url.searchParams.get("status") === "resolved" ? "resolved" : "open";
        send(200, await moderation.listCases(status));
        return true;
      }
      const m = url.pathname.match(/^\/admin\/anticheat\/cases\/([0-9a-f-]{36})(\/decision)?$/);
      if (m && req.method === "GET" && !m[2]) {
        send(200, await moderation.getCase(m[1]!));
        return true;
      }
      // ─── alertes d'intégrité (multi-comptes, parties arrangées, sandbagging) ───
      if (req.method === "GET" && url.pathname === "/admin/anticheat/integrity") {
        const st = url.searchParams.get("status");
        send(200, await need(d.integrity).list(st === "dismissed" || st === "confirmed" ? st : "open"));
        return true;
      }
      const ia = url.pathname.match(/^\/admin\/anticheat\/integrity\/(\d+)\/decision$/);
      if (ia && req.method === "POST") {
        const b = await body(req);
        const decision = b.decision === "dismissed" || b.decision === "confirmed" ? b.decision : null;
        if (!decision) throw new HttpError(400, "BAD_DECISION");
        if (typeof b.note !== "string" || b.note.trim().length < 5) throw new HttpError(400, "NOTE_REQUIRED");
        const out = await need(d.integrity).review(Number(ia[1]), decision, claims.sub, b.note);
        if (!out) throw new HttpError(409, "ALREADY_REVIEWED");
        send(200, out);
        return true;
      }
      // ─── file d'analyse : état, relance manuelle d'une partie ───
      if (req.method === "GET" && url.pathname === "/admin/anticheat/analysis") {
        const q = d.analysisQueue;
        send(200, { mode: d.analyserActive ? "inprocess" : q ? "queued_only" : d.cfg.redisUrl ? "service" : "off", depth: d.cfg.analysisDepth, counts: q ? await q.counts() : null });
        return true;
      }
      if (req.method === "POST" && url.pathname === "/admin/anticheat/analyse") {
        const b = await body(req);
        if (typeof b.gameId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.gameId)) throw new HttpError(400, "BAD_GAME");
        await need(d.analysisQueue).enqueue(b.gameId, d.cfg.analysisDepth, "manual");
        send(200, { ok: true });
        return true;
      }
      if (m && req.method === "POST" && m[2]) {
        const b = (await body(req)) as Partial<DecisionRequest>;
        if (!b.decision || !["clean", "watch", "cheat"].includes(b.decision)) throw new HttpError(400, "BAD_DECISION");
        if (typeof b.note !== "string" || b.note.trim().length < 5) throw new HttpError(400, "NOTE_REQUIRED");
        send(200, await moderation.decide(m[1]!, claims.sub, b.decision, b.note));
        return true;
      }
      throw new HttpError(404, "NOT_FOUND");
    }

    // ─── Back-office conformité ────────────────────────────────────────────────
    if (url.pathname.startsWith("/admin/compliance/")) {
      if (!isCompliance(claims)) throw new HttpError(403, "FORBIDDEN");
      if (url.pathname === "/admin/compliance/kill-switch") {
        const ks = need(d.killSwitch);
        if (req.method === "GET") { send(200, await ks.state()); return true; }
        if (req.method === "POST") {
          const b = await body(req);
          if (typeof b.enabled !== "boolean") throw new HttpError(400, "BAD_ENABLED");
          if (typeof b.reason !== "string" || b.reason.trim().length < 5) throw new HttpError(400, "REASON_REQUIRED");
          if (b.countries !== undefined && (!Array.isArray(b.countries) || b.countries.some((c) => typeof c !== "string" || !/^[A-Za-z]{2}$/.test(c)))) {
            throw new HttpError(400, "BAD_COUNTRIES");
          }
          send(200, await ks.set(claims.sub, { enabled: b.enabled, countries: b.countries as string[] | undefined }, b.reason));
          return true;
        }
      }
      const kr = url.pathname.match(/^\/admin\/compliance\/kyc\/([^/:\s]{1,64})\/review$/);
      if (kr && req.method === "POST") {
        const b = await body(req);
        if (typeof b.approve !== "boolean") throw new HttpError(400, "BAD_APPROVE");
        if (typeof b.note !== "string" || b.note.trim().length < 5) throw new HttpError(400, "NOTE_REQUIRED");
        send(200, { status: await need(d.kyc).review(decodeURIComponent(kr[1]!), claims.sub, b.approve, b.note) });
        return true;
      }
      if (url.pathname === "/admin/compliance/exports" && req.method === "POST") {
        const b = await body(req);
        const from = new Date(String(b.from)), to = new Date(String(b.to));
        const bundle = await need(d.exporter).generate(from, to, claims.sub);
        send(201, bundle);
        return true;
      }
      if (url.pathname === "/admin/compliance/exports/public-key" && req.method === "GET") {
        const ex = need(d.exporter);
        const { keyFingerprint } = await import("../audit/regulatoryExport.js");
        send(200, { publicKeyPem: ex.publicKeyPem, fingerprint: keyFingerprint(ex.publicKeyPem) });
        return true;
      }
      throw new HttpError(404, "NOT_FOUND");
    }

    // ─── Compte joueur : historique des parties ──────────────────────────────────
    if (url.pathname === "/account/games" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit") ?? 30);
      const before = url.searchParams.get("before");
      if (before !== null && Number.isNaN(Date.parse(before))) throw new HttpError(400, "BAD_CURSOR");
      send(200, { games: await need(d.repo).listGames(claims.sub, Number.isFinite(limit) ? limit : 30, before ?? undefined) });
      return true;
    }
    const pub = url.pathname.match(/^\/account\/games\/([0-9a-f-]{36})\/public$/i);
    if (pub && req.method === "GET") {
      const g = await need(d.repo).getGamePublic(pub[1]!, claims.sub);
      if (!g) throw new HttpError(404, "NOT_FOUND");
      // confidentialité : l'historique d'un joueur n'est visible que de lui. Une partie se voit par ses deux joueurs,
      // et, pour une partie de tournoi, par les participants et l'organisateur de ce tournoi (et par l'arbitrage).
      if (!(await canSeeGame(g, claims.sub))) throw new HttpError(404, "NOT_FOUND");
      send(200, g);
      return true;
    }
    const gm = url.pathname.match(/^\/account\/games\/([0-9a-f-]{36})$/i);
    if (gm && req.method === "GET") {
      const g = await need(d.repo).getGame(claims.sub, gm[1]!);
      if (!g) throw new HttpError(404, "NOT_FOUND");
      send(200, g);
      return true;
    }

    // ─── Tournois : page d'un tournoi (direct ou terminé), historique d'un joueur ──────
    // ─── Clubs ──────────────────────────────────────────────────────────────────
    if (url.pathname === "/account/clubs" && req.method === "GET") {
      const c = need(d.clubs);
      send(200, { mine: await c.mine(claims.sub), all: await c.list(60) });
      return true;
    }
    if (url.pathname === "/account/clubs" && req.method === "POST") {
      const c = need(d.clubs);
      const b = await body(req, 4096);
      try {
        send(201, await c.create(claims.sub, cleanName(b.name), cleanDescription(b.description)));
      } catch (e) {
        if (e instanceof ClubError) throw new HttpError(e.code === "TOO_MANY_CLUBS" ? 409 : 400, e.code);
        throw e;
      }
      return true;
    }
    const cm = url.pathname.match(/^\/account\/clubs\/([a-z0-9-]{2,48})(?:\/(join|leave|describe|post|unpost|files))?$/);
    if (cm) {
      const c = need(d.clubs);
      const slug = cm[1]!;
      try {
        if (!cm[2] && req.method === "GET") {
          const club = await c.get(slug);
          if (!club) throw new HttpError(404, "UNKNOWN_CLUB");
          // tournois du club : à venir et en cours (en mémoire), terminés (base)
          const live = d.tournaments?.showcase?.() ?? { upcoming: [], running: [] };
          const ofClub = (s: SngSnapshot) => s.club?.slug === slug || !!s.teamBattle?.teams.some((t) => t.slug === slug);
          const finished = d.tournaments ? await d.tournaments.store.recentFinished(50, slug) : [];
          send(200, {
            club, member: club.members.some((m) => m.userId === claims.sub),
            tournaments: { upcoming: live.upcoming.filter(ofClub).map(tournamentCard), running: live.running.filter(ofClub).map(tournamentCard), finished: finished.slice(0, 10).map(tournamentCard) },
            season: clubSeason(finished, slug),
          });
          return true;
        }
        // le fichier du club : les fichiers que le fondateur partage, visibles des seuls membres
        if (cm[2] === "files" && req.method === "GET") {
          const club = await c.get(slug);
          if (!club) throw new HttpError(404, "UNKNOWN_CLUB");
          if (club.createdBy !== claims.sub && !(await c.isMember(slug, claims.sub))) throw new HttpError(403, "MEMBERS_ONLY");
          const saved = await need(d.repo).getBases(club.createdBy);
          const all = ((saved?.data as { bases?: unknown[] } | null)?.bases ?? []) as Array<{ id?: unknown; name?: unknown; side?: unknown; lines?: unknown; notes?: unknown; createdAt?: unknown; clubs?: unknown }>;
          const files = all.filter((b) => Array.isArray(b.clubs) && b.clubs.includes(slug) && typeof b.id === "string" && Array.isArray(b.lines))
            .map((b) => ({ id: b.id, name: b.name, side: b.side, lines: b.lines, notes: b.notes ?? {}, createdAt: b.createdAt }));
          send(200, { by: club.createdBy, files });
          return true;
        }
        if (cm[2] === "join" && req.method === "POST") { await c.join(slug, claims.sub); send(200, { ok: true }); return true; }
        if (cm[2] === "leave" && req.method === "POST") { await c.leave(slug, claims.sub); send(200, { ok: true }); return true; }
        if (cm[2] === "post" && req.method === "POST") {
          const b = await body(req, 4096);
          await c.post(slug, claims.sub, cleanPost(b.body)); // réservé au fondateur
          send(200, { ok: true });
          return true;
        }
        if (cm[2] === "unpost" && req.method === "POST") {
          const b = await body(req, 1024);
          await c.unpost(slug, claims.sub, typeof b.id === "string" ? b.id : "");
          send(200, { ok: true });
          return true;
        }
        if (cm[2] === "describe" && req.method === "POST") {
          const b = await body(req, 4096);
          await c.describe(slug, claims.sub, cleanDescription(b.description)); // réservé au fondateur
          send(200, { ok: true });
          return true;
        }
      } catch (e) {
        if (e instanceof ClubError) throw new HttpError(e.code === "UNKNOWN_CLUB" ? 404 : 409, e.code);
        throw e;
      }
    }

    // mon tournoi du moment (bandeau « ton tournoi commence dans… » sur toutes les pages)
    if (url.pathname === "/account/my-tournament" && req.method === "GET") {
      const s = d.tournaments?.mine?.(claims.sub) ?? null;
      send(200, { tournament: s ? tournamentCard(s) : null, inGame: !!d.liveGameOf?.(claims.sub) });
      return true;
    }
    if (url.pathname === "/account/tournaments" && req.method === "GET") {
      const t = need(d.tournaments);
      const live = t.showcase?.() ?? { upcoming: [], running: [] };
      const liveIds = new Set([...live.upcoming, ...live.running].map((s) => s.id));
      const finished = (await t.store.recentFinished(12)).filter((s) => !liveIds.has(s.id));
      const upcoming = live.upcoming.map(tournamentCard), running = live.running.map(tournamentCard);
      // l'onglet « Mises » n'ouvre que lorsqu'un administrateur organise un tournoi à mises (officiel ou créé par un admin)
      const byAdmin = (c: string | null) => c === OFFICIAL_CREATOR || (!!c && d.cfg.adminUsers.some((a) => a.toLowerCase() === c.toLowerCase()));
      const stakes = [...running, ...upcoming].filter((c) => byAdmin(c.createdBy) && (c.buyInCents > 0 || c.addedCents > 0));
      send(200, { upcoming, running, finished: finished.map(tournamentCard), officialSeason: await officialSeasonCached(t.store), stakesOpen: stakes.length > 0, stakesIds: stakes.map((c) => c.id) });
      return true;
    }
    // toutes les parties d'un tournoi en un PGN (ChessBase…) : Event = nom du tournoi, Round = ronde.échiquier
    const tpm = url.pathname.match(/^\/account\/tournaments\/([0-9a-f-]{36})\/pgn$/i);
    if (tpm && req.method === "GET") {
      const t = need(d.tournaments);
      const snap = t.live(tpm[1]!) ?? await t.store.load(tpm[1]!);
      if (!snap) throw new HttpError(404, "NOT_FOUND");
      // confidentialité : les parties du tournoi, pour ses participants et son organisateur seulement
      if (!inTournament(snap, claims.sub) && !adminUser(claims.sub)) throw new HttpError(403, "PRIVATE");
      const where = new Map<string, string>();
      snap.rounds.forEach((r, ri) => r.forEach((m) => m.games.forEach((g, gi) => {
        // arena : une seule « ronde » ; KO : revanche / Armageddon numérotés .2, .3
        where.set(g.gameId, snap.system === "arena" ? `${m.slot + 1}` : `${ri + 1}.${m.slot + 1}${m.games.length > 1 ? `.${gi + 1}` : ""}`);
      })));
      const event = (snap.name ?? (snap.club ? `Tournoi ${snap.club.name}` : snap.createdBy ? `Tournoi de ${snap.createdBy}` : "Tournoi")).replace(/["\\]/g, "");
      const games = (await need(d.repo).tournamentPgns(snap.id)).filter((g) => where.has(g.gameId));
      const order = [...where.keys()];
      games.sort((a, b) => order.indexOf(a.gameId) - order.indexOf(b.gameId));
      const out = games.map((g) => g.pgn.trim()
        .replace(/^\[Round "[^"]*"\]\r?\n?/m, "")
        .replace(/^\[Event "[^"]*"\]/m, `[Event "${event}"]\n[Round "${where.get(g.gameId)}"]`));
      res.writeHead(200, { "content-type": "application/x-chess-pgn; charset=utf-8", "cache-control": "no-store" });
      res.end(out.join("\n\n") + (out.length ? "\n" : ""));
      return true;
    }
    const tm = url.pathname.match(/^\/account\/tournaments\/([0-9a-f-]{36})$/i);
    if (tm && req.method === "GET") {
      const t = need(d.tournaments);
      const snap = t.live(tm[1]!) ?? await t.store.load(tm[1]!);
      if (!snap) throw new HttpError(404, "NOT_FOUND");
      send(200, snap);
      return true;
    }
    const pcm = url.pathname.match(/^\/account\/players\/([^/]{1,200})\/clubs$/);
    if (pcm && req.method === "GET") {
      let pseudo: string;
      try { pseudo = decodeURIComponent(pcm[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      const p = await need(d.repo).getProfile(pseudo);
      if (!p) throw new HttpError(404, "NOT_FOUND");
      send(200, { clubs: await need(d.clubs).mine(p.userId) });
      return true;
    }
    const ptm = url.pathname.match(/^\/account\/players\/([^/]{1,200})\/tournaments$/);
    if (ptm && req.method === "GET") {
      let pseudo: string;
      try { pseudo = decodeURIComponent(ptm[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      const p = await need(d.repo).getProfile(pseudo);
      if (!p) throw new HttpError(404, "NOT_FOUND");
      send(200, { tournaments: await need(d.tournaments).store.listFor(p.userId, 100) });
      return true;
    }

    // ─── Profils et classement (joueurs connectés) ───────────────────────────────
    const pgm = url.pathname.match(/^\/account\/players\/([^/]{1,200})\/games$/);
    if (pgm && req.method === "GET") {
      let pseudo: string;
      try { pseudo = decodeURIComponent(pgm[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      const before = url.searchParams.get("before");
      if (before !== null && Number.isNaN(Date.parse(before))) throw new HttpError(400, "BAD_CURSOR");
      const repo = need(d.repo);
      const p = await repo.getProfile(pseudo);
      if (!p) throw new HttpError(404, "NOT_FOUND");
      // confidentialité : on ne voit que son propre historique
      if (p.userId !== claims.sub) throw new HttpError(403, "PRIVATE");
      send(200, { games: await repo.listGames(p.userId, 30, before ?? undefined) });
      return true;
    }
    if (url.pathname === "/account/games/export" && req.method === "GET") {
      const pgns = await need(d.repo).exportPgns(claims.sub, 20_000);
      res.writeHead(200, { "content-type": "application/x-chess-pgn; charset=utf-8", "cache-control": "no-store" });
      res.end(pgns.map((x) => x.trim()).join("\n\n") + "\n");
      return true;
    }
    // ouvertures d'un joueur (pour préparer une partie contre lui) : agrégées, jamais les parties elles-mêmes
    const pom = url.pathname.match(/^\/account\/players\/([^/]{1,200})\/openings$/);
    if (pom && req.method === "GET") {
      let pseudo: string;
      try { pseudo = decodeURIComponent(pom[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      const repo = need(d.repo);
      const p = await repo.getProfile(pseudo);
      if (!p) throw new HttpError(404, "NOT_FOUND");
      // confidentialité : tirées de l'historique du joueur, donc réservées au joueur lui-même
      if (p.userId !== claims.sub) throw new HttpError(403, "PRIVATE");
      // parties du site + parties publiques importées de Lichess (jamais les fichiers PGN personnels)
      const [site, imported] = await Promise.all([repo.listRepertoireGames(p.userId, 200), repo.listImportedGames(p.userId, 300)]);
      send(200, openingTree(p.userId, [...site, ...imported.filter((g) => g.source === "lichess").map(importedToRepertoire)]));
      return true;
    }
    // ─── Confiance (badge des tournois) : identité vérifiée, ancienneté, nombre de parties — jamais l'historique ───
    if (url.pathname === "/account/trust" && req.method === "GET") {
      const ids = [...new Set((url.searchParams.get("ids") ?? "").split(",").map((x) => x.trim()).filter((x) => /^[^:\s,]{1,64}$/.test(x)))].slice(0, 64);
      const out: Record<string, { verified: boolean; since: string | null; games: number }> = {};
      if (ids.length && d.pool) {
        const r = await d.pool.query<{ id: string; kyc: string; created_at: Date; games: number }>(
          `SELECT u.id, u.kyc, u.created_at, COALESCE((SELECT sum(games) FROM ratings r WHERE r.user_id = u.id), 0)::int AS games
             FROM users u WHERE u.id = ANY($1) AND u.state <> 'suspended'`, [ids],
        );
        for (const x of r.rows) out[x.id] = { verified: x.kyc === "verified", since: x.created_at.toISOString(), games: x.games };
      } else if (ids.length && d.repo) {
        for (const id of ids) {
          const rt = await d.repo.getRatings(id).catch(() => null);
          if (rt) out[id] = { verified: false, since: null, games: Object.values(rt).reduce((a, x) => a + x.games, 0) };
        }
      }
      send(200, out);
      return true;
    }
    const pm = url.pathname.match(/^\/account\/players\/([^/]{1,200})$/);
    if (pm && req.method === "GET") {
      let pseudo: string;
      try { pseudo = decodeURIComponent(pm[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      const p = await need(d.repo).getProfile(pseudo);
      if (!p) throw new HttpError(404, "NOT_FOUND");
      // confidentialité : les dernières parties ne sont montrées qu'au joueur lui-même
      send(200, { ...p, recent: p.userId === claims.sub ? p.recent : [], liveGameId: d.liveGameOf?.(p.userId) ?? null });
      return true;
    }
    // ─── Amis : liste personnelle avec présence (en ligne, en partie) ─────────────
    // analyse pédagogique calculée dans un navigateur : partagée avec tous (trop grosse pour le websocket, borné à 16 Ko)
    if (url.pathname === "/account/relay-review" && req.method === "POST") {
      if (!d.relays || !d.reviews) throw new HttpError(503, "UNAVAILABLE");
      const b = await body(req, REVIEW_MAX_BYTES + 4096);
      const relayId = typeof b.relayId === "string" ? b.relayId : "";
      const round = typeof b.round === "number" ? b.round : -1;
      const index = typeof b.index === "number" ? b.index : -1;
      const sans = Array.isArray(b.sans) ? (b.sans as unknown[]) : null;
      if (!relayId || !sans) throw new HttpError(400, "BAD_PAYLOAD");
      // seulement une partie terminée, connue du serveur, avec exactement les mêmes coups
      const g = d.relays.findGame(relayId, round, index);
      if (!g || g.result === null) throw new HttpError(404, "UNKNOWN_GAME");
      if (g.sans.length !== sans.length || g.sans.some((x, i) => x !== sans[i])) throw new HttpError(409, "MOVES_MISMATCH");
      if (!validReview(b.review, g.sans)) throw new HttpError(400, "BAD_REVIEW");
      const saved = await d.reviews.putIfAbsent(reviewStoreKey(relayId, round, index, g.sans.length), b.review, claims.sub);
      send(200, { ok: true, saved });
      return true;
    }
    if (url.pathname === "/account/relays" && req.method === "GET") {
      send(200, { relays: d.relays?.list() ?? [] });
      return true;
    }
    if (url.pathname === "/account/friends" && req.method === "GET") {
      const repo = need(d.repo);
      const list = await repo.listFriends(claims.sub);
      // séries entre amis : seulement entre amis réciproques, et rien d'autre que le nombre de jours
      const back = await repo.friendedBy(claims.sub);
      const train = await repo.trainingDays(list.filter((f) => back.has(f.userId)).map((f) => f.userId));
      send(200, { friends: list.map((f) => {
        const mutual = back.has(f.userId);
        const t = mutual ? train.get(f.userId) : undefined;
        const st = t ? streakFromDays(Array.isArray(t.days) ? t.days.filter((x): x is string => typeof x === "string") : [], todayIn(t.tz)) : null;
        return { ...f, online: d.isOnline?.(f.userId) ?? false, liveGameId: d.liveGameOf?.(f.userId) ?? null, mutual, ...(mutual ? { streak: st?.days ?? 0, streakToday: st?.today ?? false } : {}) };
      }) });
      return true;
    }
    if (url.pathname === "/account/friends" && req.method === "POST") {
      const b = await body(req);
      const pseudo = typeof b.pseudo === "string" ? b.pseudo.trim() : "";
      if (!pseudo || pseudo.length > 40) throw new HttpError(400, "BAD_PSEUDO");
      const acc = await need(d.accounts).find(pseudo);
      if (!acc || acc.state === "suspended" || acc.state === "closed") throw new HttpError(404, "NOT_FOUND");
      if (acc.id === claims.sub) throw new HttpError(400, "SELF");
      if ((await need(d.repo).addFriend(claims.sub, acc.id)) === "full") throw new HttpError(409, "TOO_MANY_FRIENDS");
      send(200, { ok: true, userId: acc.id });
      return true;
    }
    const fm = url.pathname.match(/^\/account\/friends\/([^/]{1,200})$/);
    if (fm && req.method === "DELETE") {
      let id: string;
      try { id = decodeURIComponent(fm[1]!); } catch { throw new HttpError(400, "BAD_PSEUDO"); }
      await need(d.repo).removeFriend(claims.sub, id);
      send(200, { ok: true });
      return true;
    }
    // ─── Pass ChessAurum : état, essai gratuit de la bêta ───
    if (url.pathname === "/account/pass" && req.method === "GET") {
      const passes = need(d.passes);
      const st = await passes.status(claims.sub);
      const enforced = (await d.premiumGate?.enforced()) ?? false;
      const admin = d.cfg.adminUsers.some((a) => a.toLowerCase() === claims.sub.toLowerCase());
      send(200, {
        ...st, trialAvailable: st.trialAvailable && d.cfg.passTrialDays > 0, trialDays: d.cfg.passTrialDays,
        /** Premium : l'entraînement est-il payant, et ce compte y a-t-il accès ? */
        enforced, admin, premium: !enforced || st.active || admin,
        rakeBps: d.cfg.rakeBps, passRakeBps: d.cfg.passRakeBps,
        /** remise par entrée de 5 € (exemple affiché) */
        exampleRakebackCents: rakebackCents(500, d.cfg.rakeBps, d.cfg.passRakeBps),
      });
      return true;
    }
    if (url.pathname === "/account/pass/trial" && req.method === "POST") {
      if (d.cfg.passTrialDays <= 0) throw new HttpError(409, "TRIAL_CLOSED");
      const st = await need(d.passes).startTrial(claims.sub, d.cfg.passTrialDays);
      if (!st) throw new HttpError(409, "TRIAL_USED");
      send(200, st);
      return true;
    }
    // portefeuille de jetons : solde, derniers mouvements en clair, commissions en vigueur
    if (url.pathname === "/account/wallet" && req.method === "GET") {
      const ledger = need(d.ledger);
      const account = acct.user(claims.sub, "PLAY");
      const raw = ledger.history ? await ledger.history(account, "PLAY", 60) : [];
      const body: WalletResponse = {
        balanceCents: await ledger.balance(account, "PLAY"),
        entries: raw.map(describeEntry),
        duelRakeBps: d.cfg.duelRakeBps, tournamentRakeBps: d.cfg.rakeBps,
        dailyTopUp: { belowCents: DAILY_TOPUP.belowCents, amountCents: DAILY_TOPUP.amountCents },
      };
      send(200, body);
      return true;
    }

    if (url.pathname === "/account/leaderboard" && req.method === "GET") {
      const tc = url.searchParams.get("tc") ?? "blitz_3_0";
      if (!(tc in TIME_CONTROLS)) throw new HttpError(400, "BAD_TIME_CONTROL");
      const country = url.searchParams.get("pays") ?? "";
      if (country && !/^[A-Z]{2}$/.test(country)) throw new HttpError(400, "BAD_COUNTRY");
      const r = await need(d.repo).leaderboard(tc as TimeControlId, 100, claims.sub, country || undefined);
      send(200, { timeControl: tc, ...(country ? { country } : {}), ...r });
      return true;
    }

    // ─── Compte joueur : répertoire d'ouvertures et exercices ───────────────────
    // ─── Réglages du joueur (apparence, son), synchronisés entre ses appareils ──────
    if (url.pathname === "/account/settings" && req.method === "GET") {
      send(200, { data: await need(d.repo).getSettings(claims.sub) });
      return true;
    }
    if (url.pathname === "/account/settings" && req.method === "PUT") {
      const b = await body(req, SETTINGS_MAX_BYTES + 512);
      if (!b.data || typeof b.data !== "object" || Array.isArray(b.data)) throw new HttpError(400, "BAD_PAYLOAD");
      if (Buffer.byteLength(JSON.stringify(b.data)) > SETTINGS_MAX_BYTES) throw new HttpError(413, "TOO_LARGE");
      await need(d.repo).saveSettings(claims.sub, b.data);
      send(200, { ok: true });
      return true;
    }
    if (url.pathname === "/account/repertoire" && req.method === "GET") {
      const repo = need(d.repo);
      const [games, saved, imported] = await Promise.all([repo.listRepertoireGames(claims.sub, 500), repo.getRepertoire(claims.sub), repo.listImportedGames(claims.sub, 1000)]);
      // parties du site + parties importées (Lichess)
      send(200, { games: [...games, ...imported.map(importedToRepertoire)], data: saved?.data ?? null, updatedAt: saved?.updatedAt ?? null });
      return true;
    }
    // ─── Import de parties (Lichess) ─────────────────────────────────────────────
    if (url.pathname === "/account/imports" && req.method === "GET") {
      const imported = await need(d.repo).listImportedGames(claims.sub, 2000);
      const st = d.imports?.status(claims.sub) ?? { state: "idle", account: null, found: 0, added: 0, error: null, at: 0 };
      // ouvertures les plus jouées (famille : avant le « : » du nom Lichess)
      const by = new Map<string, { name: string; color: "w" | "b"; games: number; pts: number }>();
      for (const g of imported) {
        const name = (g.opening ?? "Ouverture inconnue").split(":")[0]!.trim();
        const k = `${g.color}|${name}`;
        const e = by.get(k) ?? { name, color: g.color, games: 0, pts: 0 };
        e.games++; e.pts += g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0;
        by.set(k, e);
      }
      const openings = [...by.values()].sort((a, b) => b.games - a.games).slice(0, 40)
        .map((e) => ({ name: e.name, color: e.color, games: e.games, score: Math.round((100 * e.pts) / e.games) }));
      const accountsOf = (src: string) => [...new Set(imported.filter((g) => g.source === src).map((g) => g.account))];
      send(200, {
        count: imported.length, accounts: accountsOf("lichess"), chesscomAccounts: accountsOf("chesscom"),
        sources: { lichess: imported.filter((g) => g.source === "lichess").length, pgn: imported.filter((g) => g.source === "pgn").length, chesscom: imported.filter((g) => g.source === "chesscom").length },
        status: { state: st.state, account: st.account, site: st.site ?? "lichess", found: st.found, added: st.added, error: st.error }, openings,
      });
      return true;
    }
    if (url.pathname === "/account/imports" && req.method === "POST") {
      if (!d.imports) throw new HttpError(503, "UNAVAILABLE");
      need(d.repo);
      const b = await body(req, 2048);
      const username = typeof b.username === "string" ? b.username.trim() : "";
      const site = b.site === "chesscom" ? "chesscom" : "lichess";
      if (!(site === "chesscom" ? validChesscomName(username) : validLichessName(username))) throw new HttpError(400, "BAD_USERNAME");
      const max = typeof b.max === "number" && Number.isFinite(b.max) ? b.max : 300;
      const speeds = (Array.isArray(b.speeds) ? b.speeds : ["blitz", "rapid"]).filter((x): x is ImportSpeed => (IMPORT_SPEEDS as readonly unknown[]).includes(x));
      if (!speeds.length) throw new HttpError(400, "BAD_SPEEDS");
      const r = d.imports.start(claims.sub, username, max, speeds, site);
      if (r === "BUSY") throw new HttpError(409, "IMPORT_RUNNING");
      if (r === "TOO_SOON") throw new HttpError(429, "IMPORT_TOO_SOON");
      send(202, { ok: true, status: { state: r.state, account: r.account, site, found: r.found, added: r.added, error: r.error } });
      return true;
    }
    if (url.pathname === "/account/imports/pgn" && req.method === "POST") {
      const repo = need(d.repo);
      const b = await body(req, PGN_IMPORT_MAX_BYTES + 4096);
      const players = Array.isArray(b.players) ? b.players.filter((x): x is string => typeof x === "string" && x.trim().length > 0 && x.length <= 80).slice(0, 6) : [];
      if (!players.length) throw new HttpError(400, "BAD_PLAYERS");
      if (typeof b.pgn !== "string" || !b.pgn.trim()) throw new HttpError(400, "BAD_PGN");
      const { games, skipped } = parsePgnImport(b.pgn, players);
      const added = await repo.saveImportedGames(claims.sub, games);
      send(200, { found: games.length, added, skipped });
      return true;
    }
    if (url.pathname === "/account/imports" && req.method === "DELETE") {
      const source = url.searchParams.get("source");
      send(200, { deleted: await need(d.repo).deleteImportedGames(claims.sub, source === "lichess" || source === "pgn" || source === "chesscom" ? source : undefined) });
      return true;
    }
    // ─── Bases d'ouvertures du joueur (créées dans l'outil) ───────────────────────
    if (url.pathname === "/account/bases" && req.method === "GET") {
      const saved = await need(d.repo).getBases(claims.sub);
      send(200, { data: saved?.data ?? null, updatedAt: saved?.updatedAt ?? null });
      return true;
    }
    if (url.pathname === "/account/bases" && req.method === "PUT") {
      const b = await body(req, BASES_MAX_BYTES + 1024);
      if (!b.data || typeof b.data !== "object" || Array.isArray(b.data)) throw new HttpError(400, "BAD_PAYLOAD");
      if (Buffer.byteLength(JSON.stringify(b.data)) > BASES_MAX_BYTES) throw new HttpError(413, "TOO_LARGE");
      send(200, await need(d.repo).saveBases(claims.sub, b.data));
      return true;
    }
    if (url.pathname === "/account/repertoire" && req.method === "PUT") {
      const b = await body(req, REPERTOIRE_MAX_BYTES + 1024);
      if (!b.data || typeof b.data !== "object" || Array.isArray(b.data)) throw new HttpError(400, "BAD_PAYLOAD");
      if (Buffer.byteLength(JSON.stringify(b.data)) > REPERTOIRE_MAX_BYTES) throw new HttpError(413, "TOO_LARGE");
      // la base plafonne aussi le document : un dépassement s'annonce comme tel, pas comme une panne
      send(200, await need(d.repo).saveRepertoire(claims.sub, b.data).catch((e: { code?: string }) => {
        if (e?.code === "23514") throw new HttpError(413, "TOO_LARGE");
        throw e;
      }));
      return true;
    }

    // ─── Compte joueur : jeu responsable ─────────────────────────────────────────
    if (url.pathname === "/account/compliance" && req.method === "GET") {
      send(200, { ...(await need(d.limits).view(claims.sub)), session: await sessionMode() });
      return true;
    }
    if (url.pathname === "/account/limits" && req.method === "PUT") {
      const b = await body(req);
      if (!LIMIT_KINDS.includes(b.kind as RgLimitKind)) throw new HttpError(400, "BAD_KIND");
      if (!isCents(b.amountCents)) throw new HttpError(400, "BAD_AMOUNT");
      send(200, await need(d.limits).setLimit(claims.sub, b.kind as RgLimitKind, b.amountCents));
      return true;
    }
    if (url.pathname === "/account/self-exclusion" && req.method === "POST") {
      const b = await body(req);
      const limits = need(d.limits);
      if (b.permanent === true) { send(200, await limits.selfExclude(claims.sub, { permanent: true })); return true; }
      if (typeof b.days !== "number" || !Number.isInteger(b.days)) throw new HttpError(400, "BAD_DURATION");
      send(200, await limits.selfExclude(claims.sub, { durationMs: b.days * 86_400_000 }));
      return true;
    }

    // ─── KYC (joueur) ─────────────────────────────────────────────────────────────
    if (url.pathname === "/kyc/status" && req.method === "GET") {
      const s = await need(d.kyc).state(claims.sub);
      send(200, { status: s.status, attemptsLeft: Math.max(0, 3 - s.attempts) }); // pas de détail de revue côté joueur
      return true;
    }
    if (url.pathname === "/kyc/start" && req.method === "POST") {
      send(201, await need(d.kyc).start(claims.sub));
      return true;
    }

    // ─── Portefeuille ──────────────────────────────────────────────────────────
    if (url.pathname === "/wallet/deposits" && req.method === "POST") {
      // En production, un dépôt n'est crédité QUE sur notification signée du PSP.
      if (process.env.NODE_ENV === "production") throw new HttpError(404, "NOT_FOUND");
      const mode = await sessionMode();
      if (mode.mode !== "REAL_MONEY") throw new HttpError(403, mode.mode === "LOCKED" ? "SELF_EXCLUDED" : "PLAY_MONEY_ONLY");
      const b = await body(req);
      if (!isCents(b.amountCents)) throw new HttpError(400, "BAD_AMOUNT");
      if (typeof b.pspRef !== "string") throw new HttpError(400, "BAD_PSP_REF");
      send(201, await need(d.deposits).credit(claims.sub, b.amountCents, b.pspRef));
      return true;
    }
    if (url.pathname === "/wallet/withdrawals") {
      // Pas de géo-filtrage ni de kill-switch : un joueur récupère toujours son solde
      // (KYC, solde et garde-fous comptables restent exigés).
      const withdrawals = need(d.withdrawals);
      if (req.method === "GET") { send(200, await withdrawals.list(claims.sub)); return true; }
      if (req.method === "POST") {
        const b = await body(req);
        send(201, await withdrawals.request(claims.sub, Number(b.amountCents)));
        return true;
      }
    }
    throw new HttpError(404, "NOT_FOUND");
  } catch (e) {
    if (e instanceof HttpError) send(e.status, { error: e.code });
    else if (e instanceof CaseNotFoundError) send(404, { error: "CASE_NOT_FOUND" });
    else if (e instanceof CaseAlreadyResolvedError) send(409, { error: "CASE_ALREADY_RESOLVED" });
    else if (e instanceof WithdrawalError) send(e.code === "ACCOUNT_CLOSED" || e.code === "KYC_REQUIRED" ? 403 : 400, { error: e.code });
    else if (e instanceof DepositError) send(400, { error: e.code });
    else if (e instanceof LimitExceededError) send(422, { error: e.code, kind: e.kind, limitCents: e.limitCents, usedCents: e.usedCents });
    else if (e instanceof ComplianceError || e instanceof LedgerError) send(e instanceof ComplianceError && e.code === "INVALID_LIMIT" ? 400 : 403, { error: e.code });
    else if (e instanceof KycError) send(e.code === "BAD_SIGNATURE" || e.code === "STALE_WEBHOOK" ? 401 : e.code === "BAD_PAYLOAD" ? 400 : 409, { error: e.code });
    else if (e instanceof ExportError) send(e.code === "NO_SIGNING_KEY" || e.code === "BAD_KEY" ? 503 : 400, { error: e.code });
    else {
      console.error("[api]", e);
      send(500, { error: "INTERNAL" });
    }
    return true;
  }
}
