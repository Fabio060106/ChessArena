import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@chessarena/shared";

export type ArenaSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Fournit les credentials à CHAQUE (re)connexion : un JWT expiré est renouvelé automatiquement. */
export type AuthProvider = () => Promise<Record<string, unknown>>;

let socket: ArenaSocket | null = null;

/**
 * Identifiant aléatoire de l'appareil (navigateur), gardé localement. Le serveur n'en garde
 * qu'un condensat : il sert uniquement à repérer plusieurs comptes joués depuis le même
 * appareil dans un tournoi payant (règle : un compte par personne).
 */
export function deviceId(): string | null {
  try {
    let id = localStorage.getItem("ca.device");
    if (!id || !/^[a-f0-9]{32}$/.test(id)) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      id = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("ca.device", id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Un seul socket par onglet, partagé par tous les composants. */
export function getSocket(getAuth: AuthProvider): ArenaSocket {
  if (socket) return socket;
  const s: ArenaSocket = io(process.env.NEXT_PUBLIC_GAME_SERVER_URL ?? "http://localhost:4000", {
    transports: ["websocket"],
    autoConnect: true,
    auth: (cb) => void getAuth().then((a) => { const device = deviceId(); cb(device ? { ...a, device } : a); }, () => cb({})),
    reconnectionDelay: 250,
    reconnectionDelayMax: 2_000,
  });
  // Sonde de latence du serveur (ADR-8) : répondre IMMÉDIATEMENT, sans travail.
  s.on("lag:probe", (_serverTs, ack) => ack(Date.now()));
  socket = s;
  return s;
}

export function resetSocketForTests(): void {
  socket?.disconnect();
  socket = null;
}
