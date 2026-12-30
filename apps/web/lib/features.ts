/**
 * Interrupteurs du site, en un seul endroit.
 *
 * STAKES_TAB : le pôle « Mises » (tournois à mises, jetons, Pass, fair-play des gains) et tout ce qui y mène.
 * Masqué tant qu'on ne s'en sert pas : remettre `true` le fait réapparaître partout, sans rien d'autre à changer.
 * Les pages elles-mêmes restent en place (un ancien lien ne casse pas) ; /mises renvoie vers Jouer.
 */
export const STAKES_TAB = false;
