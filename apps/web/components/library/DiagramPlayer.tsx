"use client";
import { KeyMove, ProveIt, VerdictBlitz } from "../finales/FinaleTrainers";
import { MinimalPair } from "../finales/MinimalPair";
import { diagramCard, lineOf, type Diagram, type Game } from "../../lib/library";
import { LineTrainer } from "./Expose";

/**
 * Un diagramme de ta bibliothèque, joué avec l'un des jeux : rejouer l'exposé du livre, ou ceux de la forge
 * (verdict, coup unique, paire minimale, démontre-le). `onNext` : enchaîner sur le diagramme suivant (séance).
 */
export function DiagramPlayer({ diagram, bookTitle, game, onResult, onDone, onNext }: {
  diagram: Diagram; bookTitle: string; game: Game;
  onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void;
}) {
  const card = diagramCard(diagram, bookTitle);
  const tree = game === "line" ? lineOf(diagram) : null;
  if (tree) return <LineTrainer key={`l-${diagram.id}`} fen={diagram.fen} tree={tree} title={card.name} onResult={onResult} onDone={onDone} onNext={onNext} />;
  if (game === "verdict") return <VerdictBlitz key={`v-${diagram.id}`} cards={[card]} onAnswer={(_, ok) => onResult(ok)} onDone={onDone} onNext={onNext} />;
  if (game === "key") return <KeyMove key={`k-${diagram.id}`} card={card} onResult={onResult} onDone={onDone} onNext={onNext} />;
  if (game === "pair") return <MinimalPair key={`m-${diagram.id}`} fen={diagram.fen} name={card.name} rule={diagram.note} onResult={onResult} onDone={onDone} onNext={onNext} />;
  return <ProveIt key={`p-${diagram.id}`} card={card} onResult={onResult} onDone={onDone} onNext={onNext} />;
}
