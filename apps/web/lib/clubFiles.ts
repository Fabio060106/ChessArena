import type { BasesDoc, ClubFilesResponse, UserBase } from "@chessarena/shared";
import { mergeLines } from "./bases";

type ClubFile = ClubFilesResponse["files"][number];

/** Ta copie d'un fichier du club, s'il est déjà dans ton répertoire. */
export const copyOf = (bases: BasesDoc, slug: string, f: ClubFile) => bases.bases.find((b) => b.fromClub?.slug === slug && b.fromClub.id === f.id);

/**
 * Ajoute le fichier du club à ton répertoire, ou met à jour ta copie : les nouvelles lignes du club arrivent, les
 * tiennes restent (ta progression est gardée).
 */
export function addClubFile(bases: BasesDoc, slug: string, by: string, f: ClubFile, now = new Date()): { doc: BasesDoc; added: number; created: boolean } {
  const cur = copyOf(bases, slug, f);
  const fromClub = { slug, by, id: f.id, syncedAt: now.toISOString() };
  if (cur) {
    const m = mergeLines(cur.lines, f.lines);
    const next: UserBase = { ...cur, lines: m.lines, notes: { ...(f.notes ?? {}), ...(cur.notes ?? {}) }, fromClub };
    return { doc: { v: 1, bases: bases.bases.map((b) => (b.id === cur.id ? next : b)) }, added: m.added + m.extended, created: false };
  }
  const copy: UserBase = { id: Math.random().toString(36).slice(2, 10), name: f.name, side: f.side, lines: [...f.lines], ...(f.notes && Object.keys(f.notes).length ? { notes: f.notes } : {}), createdAt: now.toISOString(), fromClub };
  return { doc: { v: 1, bases: [...bases.bases, copy] }, added: f.lines.length, created: true };
}
