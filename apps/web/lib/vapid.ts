import { createECDH, createHmac } from "node:crypto";

const b64u = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Clés VAPID des notifications (serveur uniquement) : celles des variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY si
 * elles existent, sinon dérivées du secret du site (toujours les mêmes, rien à configurer).
 */
export function vapidKeys(secret: string): { publicKey: string; privateKey: string } {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const key = createHmac("sha256", secret).update("chessaurum-vapid-v1").digest();
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(key);
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(key) };
}
