import type { FriendView } from "@chessarena/shared";

export type Row = { userId: string; streak: number; today: boolean; me?: boolean };

/** Le classement des séries : toi et tes amis réciproques, du plus long au plus court. */
export function streakRows(friends: readonly FriendView[], me: { userId: string; streak: number; today: boolean } | null): Row[] {
  const rows: Row[] = friends.filter((f) => f.mutual).map((f) => ({ userId: f.userId, streak: f.streak ?? 0, today: !!f.streakToday }));
  if (me) rows.push({ ...me, me: true });
  return rows.sort((a, b) => b.streak - a.streak || Number(b.today) - Number(a.today) || Number(!!b.me) - Number(!!a.me) || a.userId.localeCompare(b.userId));
}
