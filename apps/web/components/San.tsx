import { memo } from "react";

/**
 * Un coup en notation figurine, comme dans les livres : la pièce dessinée (♘f3), puis la case. Lisible dans toutes
 * les langues. Accepte le SAN anglais (Nf3) ou français (Cf3).
 */
const EN: Record<string, string> = { K: "K", Q: "Q", R: "R", B: "B", N: "N" };
const FR: Record<string, string> = { R: "K", D: "Q", T: "R", F: "B", C: "N" };
const NAME: Record<string, string> = { K: "roi", Q: "dame", R: "tour", B: "fou", N: "cavalier" };

function Fig({ p }: { p: string }) {
  return (
    <img src={`/pieces/cburnett/w${p}.svg`} alt={NAME[p]} draggable={false}
      className="inline-block h-[1.15em] w-[1.15em] align-[-0.22em] [filter:drop-shadow(0_0_.5px_rgba(0,0,0,.6))]" />
  );
}

export const San = memo(function San({ san, fr = false }: { san: string; fr?: boolean }) {
  const map = fr ? FR : EN;
  const lead = /^[KQRBNDTFC]/.test(san) ? map[san[0]!] : undefined;
  const body = lead ? san.slice(1) : san;
  // promotion : « e8=Q » / « e8=D »
  const promo = /=([QRBNDTFC])/.exec(body);
  const p = promo ? map[promo[1]!] : undefined;
  const [before, after] = promo ? [body.slice(0, promo.index), body.slice(promo.index + 2)] : [body, ""];
  return (
    <span className="whitespace-nowrap">
      {lead && <Fig p={lead} />}{before}{p && <>=<Fig p={p} /></>}{after}
    </span>
  );
});

/** Annotations de coups, couleurs habituelles : !! et ! bons, !? intéressant, ?! douteux, ? faute, ?? gaffe. */
export const NAG_CLASS: Record<string, string> = {
  "!!": "text-[#22c1a5]", "!": "text-[#5fb878]", "!?": "text-[#7ba4f0]", "?!": "text-[#e0b44c]", "?": "text-[#ef8b45]", "??": "text-[#e46a6a]",
};
