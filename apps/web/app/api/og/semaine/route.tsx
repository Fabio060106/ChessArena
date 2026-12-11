import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { SITE_NAME } from "../../../../lib/site";
import { readWeekCard, tcLabel } from "../../../../lib/week";

export const dynamic = "force-dynamic";

/** Image de partage « Ma semaine » : 1200 × 630, ou 1080 × 1080 avec ?f=carre. */
export async function GET(req: NextRequest) {
  const c = readWeekCard(req.nextUrl.searchParams);
  const square = req.nextUrl.searchParams.get("f") === "carre";
  const size = square ? { width: 1080, height: 1080 } : { width: 1200, height: 630 };
  const eloColor = c.e === null ? "#9fb0c3" : c.e > 0 ? "#3ddc97" : c.e < 0 ? "#ff6b6b" : "#e8eef6";
  const big = c.e !== null && c.e !== 0 ? `${c.e > 0 ? "+" : "−"}${Math.abs(c.e)}` : String(c.n);
  const bigLabel = c.e !== null && c.e !== 0 ? `Elo${c.tc ? ` en ${tcLabel(c.tc)}` : ""}` : c.n > 1 ? "parties jouées" : "partie jouée";
  const stat = (v: string, l: string, color: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: square ? "22px 30px" : "16px 26px", borderRadius: 24, background: "rgba(255,255,255,0.06)", border: "2px solid rgba(255,255,255,0.08)" }}>
      <div style={{ display: "flex", fontSize: square ? 60 : 50, fontWeight: 700, color }}>{v}</div>
      <div style={{ display: "flex", fontSize: square ? 28 : 24, color: "#9fb0c3" }}>{l}</div>
    </div>
  );
  // les 7 jours de la semaine : autant de cases allumées que de jours d'entraînement
  const days = (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      {Array.from({ length: 7 }, (_, i) => <div key={i} style={{ width: square ? 54 : 44, height: square ? 54 : 44, borderRadius: 12, display: "flex", background: i < c.j ? "#ffc94d" : "rgba(255,255,255,0.08)", border: i < c.j ? "none" : "2px solid rgba(255,255,255,0.12)" }} />)}
      <div style={{ display: "flex", marginLeft: 12, fontSize: square ? 34 : 28, color: "#e8eef6" }}>{`${c.j}/7 jours d'entraînement`}</div>
    </div>
  );
  const stats = [
    c.e !== null && c.e !== 0 ? stat(String(c.n), c.n > 1 ? "parties" : "partie", "#e8eef6") : null,
    c.n ? stat(`${c.w}·${c.d}·${c.l}`, "victoires · nulles · défaites", "#22d3ee") : null,
    c.li ? stat(String(c.li), c.li > 1 ? "lignes revues" : "ligne revue", "#22d3ee") : null,
    c.f ? stat(String(c.f), c.f > 1 ? "positions corrigées" : "position corrigée", "#3ddc97") : null,
  ].filter(Boolean).slice(0, square ? 4 : 3);
  return new ImageResponse(
    (
      <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: square ? 80 : 60, background: "linear-gradient(135deg, #070b12 0%, #0d1622 55%, #0b2a2e 100%)", color: "#e8eef6", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "#22d3ee", display: "flex" }} /><span>Chess</span><span style={{ color: "#22d3ee", marginLeft: -16 }}>{SITE_NAME.replace(/^Chess/, "")}</span>
          <span style={{ marginLeft: 18, fontSize: 30, color: "#9fb0c3" }}>· Ma semaine</span>
          {c.u ? <span style={{ marginLeft: "auto", fontSize: 30, color: "#9fb0c3" }}>{c.u}</span> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: square ? 26 : 16 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 24 }}>
            <div style={{ display: "flex", fontSize: square ? 200 : 160, fontWeight: 800, lineHeight: 0.95, color: eloColor }}>{big}</div>
            <div style={{ display: "flex", fontSize: square ? 50 : 44, fontWeight: 700 }}>{bigLabel}</div>
          </div>
          {days}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>{stats}</div>
          <div style={{ display: "flex", fontSize: 28, color: "#9fb0c3" }}>Échecs en ligne, tournois et entraînement · chess-arena-97af.vercel.app</div>
        </div>
      </div>
    ),
    size,
  );
}
