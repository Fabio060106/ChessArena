import { describe, expect, it } from "vitest";
import { formatLine, isQuestion, isReviewQuestion, looksFrench, mainLine, parseLine, positionAt, serialize, tokenize, toEnglish, trainLines } from "./bookLine";

const LUCENA = "1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1";

describe("lecture des coups d'un livre", () => {
  it("numéros, signes et commentaires ignorés, parenthèses gardées", () => {
    expect(tokenize("1.Td4! Rf7 {le pont} 2.Tf4+?! (2.Rc7?? Tc2+) Re6 1-0")).toEqual(["Td4", "Rf7", "Tf4+", "(", "Rc7", "Tc2+", ")", "Re6"]);
  });
  it("français → anglais, roques et promotions", () => {
    expect(toEnglish("Td4", true)).toBe("Rd4");
    expect(toEnglish("Rc7", true)).toBe("Kc7");
    expect(toEnglish("c8=T", true)).toBe("c8=R");
    expect(toEnglish("b8D+", true)).toBe("b8=Q+");
    expect(toEnglish("0-0", false)).toBe("O-O");
    expect(toEnglish("e8Q", false)).toBe("e8=Q");
    expect(toEnglish("Nf3", false)).toBe("Nf3");
  });
  it("notation devinée : D/T/F/C = français ; K/Q/B/N = anglais ; sinon français", () => {
    expect(looksFrench(["Td4"])).toBe(true);
    expect(looksFrench(["Kc7", "Rd4"])).toBe(false);
    expect(looksFrench(["Rc7"])).toBe(true);
  });
});

describe("arbre de l'exposé", () => {
  it("Lucena en français, avec une variante", () => {
    const r = parseLine(LUCENA, "1.Td4 Ta1 (1...Re6 2.Rc7) 2.Rc7 Tc1+ 3.Rb6");
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    expect(r.moves).toBe(7);
    expect(mainLine(r.tree)).toEqual(["Rd4", "Ra1", "Kc7", "Rc1+", "Kb6"]);
    expect(r.tree.k[0]!.k.map((x) => x.m)).toEqual(["Ra1", "Ke6"]);
    expect(serialize(r.tree)).toBe("Rd4 Ra1 (Ke6 Kc7) Kc7 Rc1+ Kb6");
    // la forme stockée se relit à l'identique
    const again = parseLine(LUCENA, serialize(r.tree));
    expect("error" in again ? null : serialize(again.tree)).toBe(serialize(r.tree));
  });
  it("le même exposé en anglais", () => {
    const r = parseLine(LUCENA, "1. Rd4 Ra1 2. Kc7 Rc1+ 3. Kb6");
    expect("error" in r ? r.error : mainLine(r.tree)).toEqual(["Rd4", "Ra1", "Kc7", "Rc1+", "Kb6"]);
  });
  it("erreurs claires : coup impossible, parenthèses", () => {
    expect(parseLine(LUCENA, "1.Td4 Tb5")).toMatchObject({ error: expect.stringMatching(/Coup 2 : « Tb5 »/) });
    expect(parseLine(LUCENA, "(1.Td4)")).toMatchObject({ error: expect.stringMatching(/premier coup/) });
    expect(parseLine(LUCENA, "1.Td4 (1.Tc1")).toMatchObject({ error: expect.stringMatching(/Il manque/) });
  });
  it("position au bout d'un chemin", () => {
    const r = parseLine(LUCENA, "1.Td4 Ta1 2.Rc7");
    if ("error" in r) throw new Error(r.error);
    const p = positionAt(LUCENA, r.tree, [0, 0, 0]);
    expect(p.sans).toEqual(["Rd4", "Ra1", "Kc7"]);
    expect(p.last).toBe("b8c7");
  });
});

describe("lignes à rejouer de mémoire", () => {
  const fen = "1k6/8/1K6/1P6/8/8/8/8 w - - 0 1";
  it("la suite principale d'abord, puis chaque variante avec le bon camp", () => {
    const r = parseLine(fen, "1. Ka6! (1. Kc6?! Ka7! 2. Kc7 Ka8) 1... Ka8 (1... Kc7 2. Ka7 Kd6 3. b6) 2. b6 Kb8 3. b7 Kc7 4. Ka7");
    if ("error" in r) throw new Error(r.error);
    const lines = trainLines(fen, r.tree);
    expect(lines.map((l) => [l.start, l.side])).toEqual([[0, "w"], [0, "b"], [1, "w"]]);
    // la faute blanche 1.Kc6 ?! : on joue les Noirs qui la punissent
    expect(lines[1]!.path).toEqual([1, 0, 0, 0]);
    // l'écart noir 1...Rc7 : on reste avec les Blancs
    expect(lines[2]!.path).toEqual([0, 1, 0, 0, 0]);
  });
  it("une variante d'un seul coup n'a rien à jouer", () => {
    const r = parseLine(fen, "1. Ka6 (1. Kc6) 1... Ka8 2. b6");
    if ("error" in r) throw new Error(r.error);
    expect(trainLines(fen, r.tree)).toHaveLength(1);
  });
});

describe("affichage de l'exposé", () => {
  it("numéros et notation française, variantes entre parenthèses ; le texte se relit", () => {
    const r = parseLine(LUCENA, "1.Td4 Ta1 (1...Re6 2.Rc7) 2.Rc7 Tc1+ 3.Rb6");
    if ("error" in r) throw new Error(r.error);
    const txt = formatLine(LUCENA, r.tree);
    expect(txt).toBe("1.Td4 Ta1 (1...Re6 2.Rc7) 2.Rc7 Tc1+ 3.Rb6");
    const again = parseLine(LUCENA, txt);
    expect("error" in again ? again.error : serialize(again.tree)).toBe(serialize(r.tree));
  });
  it("les Noirs au trait : 1...", () => {
    const fen = "4k3/7R/8/3KP3/8/8/8/r7 b - - 0 1";
    const r = parseLine(fen, "1...Ta6 2.e6 Ta1");
    if ("error" in r) throw new Error(r.error);
    expect(formatLine(fen, r.tree)).toBe("1...Ta6 2.e6 Ta1");
  });
});

describe("signes et commentaires du livre", () => {
  it("les signes restent sur les coups, les commentaires aussi ; la forme stockée se relit", () => {
    const r = parseLine(LUCENA, "{Le pont.} 1.Td4! Ta1 (1...Re6? 2.Rc7 {gagne}) 2.Rc7 $1 Tc1+ 3.Rb6!! 1-0");
    if ("error" in r) throw new Error(r.error);
    expect(mainLine(r.tree)).toEqual(["Rd4", "Ra1", "Kc7", "Rc1+", "Kb6"]);
    expect(r.tree.c).toBe("Le pont.");
    expect(r.tree.k[0]!.g).toBe("!");
    expect(r.tree.k[0]!.k[1]!.g).toBe("?");
    expect(r.tree.k[0]!.k[1]!.k[0]!.c).toBe("gagne");
    expect(r.tree.k[0]!.k[0]!.k[0]!.g).toBe("!");
    const s = serialize(r.tree);
    expect(s).toBe("{Le pont.} Rd4! Ra1 (Ke6? Kc7 {gagne}) Kc7! Rc1+ Kb6!!");
    const again = parseLine(LUCENA, s);
    expect("error" in again ? again.error : serialize(again.tree)).toBe(s);
    expect(serialize(r.tree, "main")).toBe("{Le pont.} Rd4! Ra1 (Ke6? Kc7) Kc7! Rc1+ Kb6!!");
    expect(serialize(r.tree, "none")).toBe("Rd4! Ra1 (Ke6? Kc7) Kc7! Rc1+ Kb6!!");
  });
  it("en français, avec les numéros relancés après un commentaire", () => {
    const r = parseLine(LUCENA, "1.Td4! {seul coup} Ta1 2.Rc7");
    if ("error" in r) throw new Error(r.error);
    const txt = formatLine(LUCENA, r.tree);
    expect(txt).toBe("1.Td4! {seul coup} 1...Ta1 2.Rc7");
    const again = parseLine(LUCENA, txt);
    expect("error" in again ? again.error : serialize(again.tree)).toBe(serialize(r.tree));
  });
  it("échec puis signe, signe détaché, évaluations ignorées", () => {
    const r = parseLine(LUCENA, "1.Td4 Ta1 2.Rc7 Tc1+! 3.Rb6 ! ±");
    if ("error" in r) throw new Error(r.error);
    expect(serialize(r.tree)).toBe("Rd4 Ra1 Kc7 Rc1+! Kb6!");
  });
});

describe("coups qui comptent ($8)", () => {
  it("lus, gardés et réécrits, sans devenir un signe du livre", () => {
    const fen = "1k6/8/1K6/1P6/8/8/8/8 w - - 0 1";
    const r = parseLine(fen, "1. Ka6! $8 Ka8 2. b6 $8 {seul coup} Kb8");
    if ("error" in r) throw new Error(r.error);
    const [a] = r.tree.k; const b6 = a!.k[0]!.k[0]!;
    expect([a!.g, a!.o, b6.g, b6.o, b6.c]).toEqual(["!", true, undefined, true, "seul coup"]);
    expect(serialize(r.tree)).toBe("Ka6! $8 Ka8 b6 $8 {seul coup} Kb8");
    expect(serialize(r.tree, "none")).toBe("Ka6! $8 Ka8 b6 $8 Kb8");
  });
});

describe("une faute du livre ne se joue jamais de mémoire", () => {
  // 1-6, Spielmann – Duras 1907 : la partie continue par la faute 1 Tf4 ??, punie par 1...Rg5 !
  const FEN = "8/8/5pk1/5r2/R7/5K2/8/8 w - - 0 1";
  it("la suite principale qui commence par une faute : on joue le camp qui la punit", () => {
    const r = parseLine(FEN, "1. Rf4?? Kg5! 2. Rxf5+ Kxf5 3. Kf2 Kf4 *");
    if ("error" in r) throw new Error(r.error);
    const [main] = trainLines(FEN, r.tree);
    expect(main).toMatchObject({ start: 0, side: "b" });
    expect(isQuestion(r.tree.k[0]!, true)).toBe(false);
    expect(isReviewQuestion(r.tree.k[0]!, true)).toBe(false);
    expect(isQuestion(r.tree.k[0]!.k[0]!, true)).toBe(true);
  });
  it("sans faute au premier coup, rien ne change", () => {
    const r = parseLine(FEN, "1. Ke3 Kg5 *");
    if ("error" in r) throw new Error(r.error);
    expect(trainLines(FEN, r.tree)[0]).toMatchObject({ side: "w" });
  });
});

