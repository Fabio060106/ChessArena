import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { SITE_NAME } from "../../../../lib/site";
import { readStreakCard } from "../../../../lib/streakShare";

export const dynamic = "force-dynamic";

/** Image de partage de la série (WhatsApp, Instagram…) : 1200 × 630, ou 1080 × 1080 avec ?f=carre. */
export async function GET(req: NextRequest) {
  const c = readStreakCard(req.nextUrl.searchParams);
  const square = req.nextUrl.searchParams.get("f") === "carre";
  const size = square ? { width: 1080, height: 1080 } : { width: 1200, height: 630 };
  // une flamme : une goutte (trois coins arrondis, un coin pointu en haut), et son cœur plus clair
  const flame = (s: number) => (
    <div style={{ position: "relative", width: s, height: s * 1.25, display: "flex" }}>
      <div style={{ position: "absolute", left: s * 0.15, top: s * 0.3, width: s * 0.7, height: s * 0.7, borderRadius: `0 ${s * 0.35}px ${s * 0.35}px ${s * 0.35}px`, background: "linear-gradient(225deg, #ffb347 0%, #ff6a2b 55%, #e3341f 100%)", transform: "rotate(45deg)", display: "flex" }} />
      <div style={{ position: "absolute", left: s * 0.33, top: s * 0.62, width: s * 0.34, height: s * 0.34, borderRadius: `0 ${s * 0.17}px ${s * 0.17}px ${s * 0.17}px`, background: "linear-gradient(225deg, #fff3b0 0%, #ffd34d 100%)", transform: "rotate(45deg)", display: "flex" }} />
    </div>
  );
  const stat = (v: string, l: string, color: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: "18px 28px", borderRadius: 24, background: "rgba(255,255,255,0.06)", border: "2px solid rgba(255,255,255,0.08)" }}>
      <div style={{ display: "flex", fontSize: 56, fontWeight: 700, color }}>{v}</div>
      <div style={{ display: "flex", fontSize: 26, color: "#9fb0c3" }}>{l}</div>
    </div>
  );
  // un échiquier en filigrane (format large) : 8 × 8 cases
  const board = (
    <div style={{ position: "absolute", right: -60, top: 70, width: 520, height: 520, display: "flex", flexWrap: "wrap", transform: "rotate(-12deg)", opacity: 0.16 }}>
      {Array.from({ length: 64 }, (_, i) => <div key={i} style={{ width: 65, height: 65, display: "flex", background: (Math.floor(i / 8) + i) % 2 ? "#22d3ee" : "transparent" }} />)}
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: square ? 80 : 64, background: "linear-gradient(135deg, #070b12 0%, #0d1622 55%, #2a1608 100%)", color: "#e8eef6", fontFamily: "sans-serif" }}>
        {!square ? board : null}
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 36 }}>
          <div style={{ width: 42, height: 42, borderRadius: 10, background: "#22d3ee", display: "flex" }} /><span>Chess</span><span style={{ color: "#22d3ee", marginLeft: -16 }}>{SITE_NAME.replace(/^Chess/, "")}</span>
          {c.u ? <span style={{ marginLeft: "auto", fontSize: 30, color: "#9fb0c3" }}>{c.u}</span> : null}
        </div>
        <div style={{ display: "flex", flexDirection: square ? "column" : "row", alignItems: square ? "flex-start" : "center", gap: square ? 30 : 56 }}>
          {flame(square ? 170 : 150)}
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: square ? 220 : 190, fontWeight: 800, lineHeight: 0.95, color: "#ffc94d" }}>{c.j}</div>
            <div style={{ display: "flex", fontSize: square ? 64 : 54, fontWeight: 700 }}>{c.j > 1 ? "jours d'affilée" : "jour d'entraînement"}</div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ display: "flex", gap: 20 }}>
            {stat(String(c.m), c.m > 1 ? "lignes maîtrisées" : "ligne maîtrisée", "#22d3ee")}
            {c.p !== null ? stat(`${c.p} %`, "sans faute (30 jours)", "#3ddc97") : null}
          </div>
          <div style={{ display: "flex", fontSize: 30, color: "#9fb0c3" }}>Mon répertoire d&apos;échecs, su par cœur · chess-arena-97af.vercel.app</div>
        </div>
      </div>
    ),
    size,
  );
}
