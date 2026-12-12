/**
 * ChessAurum — crée le sondage Google Forms en une fois, avec une feuille Google Sheets pour les réponses.
 *
 * Mode d'emploi (2 minutes) :
 *  1. Ouvre https://script.google.com, connecté à ton compte Google, et clique « Nouveau projet ».
 *  2. Efface le contenu, colle tout ce fichier, puis enregistre (icône disquette).
 *  3. Choisis la fonction « creerSondageChessAurum » et clique « Exécuter ».
 *     Google demande l'autorisation de créer un formulaire et une feuille dans ton Drive : accepte
 *     (si Google affiche « application non validée », clique « Paramètres avancés », puis « Accéder au projet » :
 *     c'est ton propre script).
 *  4. Le « Journal d'exécution » affiche le lien à partager, le lien pour modifier et la feuille des réponses.
 *
 * Structure : profil → (18 ans et plus) parties et tournois avec enjeu → entraînement → fin.
 * Les moins de 18 ans sautent directement la partie sur les enjeux.
 */
function creerSondageChessAurum() {
  const form = FormApp.create('ChessAurum : ton avis en 3 minutes');
  form.setDescription(
    "Nous construisons ChessAurum, une plateforme d'échecs avec duels, tournois entre amis et clubs, " +
    "et un entraînement tiré de tes propres parties. Ce sondage anonyme prend 3 minutes et nous aide à " +
    "décider quoi construire en priorité.\n\n" +
    "Pendant la bêta, toutes les parties se jouent en jetons sans valeur. Les questions sur les enjeux " +
    "mesurent seulement l'intérêt : aucune mise réelle n'est proposée."
  );
  form.setCollectEmail(false);
  form.setProgressBar(true);
  form.setAllowResponseEdits(false);
  form.setConfirmationMessage(
    "Merci ! Tes réponses vont directement guider la suite. " +
    "Tu peux déjà jouer et t'entraîner gratuitement sur https://chess-arena-97af.vercel.app"
  );

  // ── 1. Profil ─────────────────────────────────────────────────────────────
  const age = form.addMultipleChoiceItem().setTitle('Quel âge as-tu ?').setRequired(true);

  form.addListItem().setTitle('Où vis-tu ?').setRequired(true)
    .setChoiceValues(['France', 'Belgique', 'Suisse', 'Canada', 'Maroc, Algérie, Tunisie', 'Afrique subsaharienne', 'Royaume-Uni', 'États-Unis', 'Autre pays']);

  form.addMultipleChoiceItem().setTitle('Ton niveau aux échecs').setRequired(true)
    .setChoiceValues(['Débutant (moins de 1200)', 'Joueur de club (1200 à 1600)', 'Confirmé (1600 à 2000)', 'Fort (plus de 2000)', 'Je ne sais pas']);

  form.addCheckboxItem().setTitle('Où joues-tu ? (plusieurs réponses possibles)').setRequired(true)
    .setChoiceValues(['Chess.com', 'Lichess', 'En club', 'Tournois sur échiquier', 'Entre amis', 'Autre']);

  form.addMultipleChoiceItem().setTitle('À quelle fréquence joues-tu ?').setRequired(true)
    .setChoiceValues(['Tous les jours', 'Plusieurs fois par semaine', 'Une fois par semaine', 'Moins souvent']);

  // ── 2. Parties et tournois avec enjeu (18 ans et plus) ───────────────────
  const pEnjeu = form.addPageBreakItem().setTitle('Parties et tournois avec enjeu')
    .setHelpText("Imagine des duels et des tournois en ligne avec une petite mise, dans un cadre légal, réservés aux majeurs et protégés par un anti-triche strict.");

  form.addMultipleChoiceItem().setTitle("As-tu déjà joué aux échecs avec un enjeu ? (paris entre amis, parties d'argent, tournois avec dotation)")
    .setRequired(true).setChoiceValues(['Jamais', 'Parfois', 'Souvent']);

  form.addScaleItem().setTitle("Serais-tu intéressé par des duels et des tournois en ligne avec une mise ?")
    .setRequired(true).setBounds(1, 5).setLabels('Pas du tout', 'Énormément');

  form.addMultipleChoiceItem().setTitle('Quelle mise jouerais-tu le plus souvent par partie ou par tournoi ?')
    .setRequired(true).setChoiceValues(['1 €', '2 à 5 €', '5 à 10 €', '10 à 20 €', 'Plus de 20 €', 'Je ne jouerais pas avec une mise']);

  form.addCheckboxItem().setTitle('Quels formats te tenteraient ? (plusieurs réponses possibles)')
    .setChoiceValues(['Duels 1 contre 1 (bullet, blitz)', 'Tournoi du soir ouvert à tous', 'Tournois de mon club', 'Tournois entre amis sur invitation', 'Paris sur les grands tournois (championnat du monde, Candidats)']);

  form.addCheckboxItem().setTitle("Qu'est-ce qui te donnerait confiance ? (plusieurs réponses possibles)").setRequired(true)
    .setChoiceValues(['Un anti-triche strict', 'Des retraits rapides', 'Une licence ou un agrément officiel', 'Une commission faible', 'Mon club ou mes amis y jouent', 'Des avis de joueurs connus']);

  // ── 3. Entraînement ───────────────────────────────────────────────────────
  const pEntrainement = form.addPageBreakItem().setTitle('Ton entraînement');

  form.addCheckboxItem().setTitle("Quels outils d'entraînement utilises-tu ? (plusieurs réponses possibles)").setRequired(true)
    .setChoiceValues(['Chessable', 'Chess Tempo', 'Listudy', 'ChessBase', 'Études Lichess', 'Leçons ou problèmes Chess.com', 'Un entraîneur ou des cours', 'Des livres', 'Aucun']);

  form.addMultipleChoiceItem().setTitle('Combien dépenses-tu par mois pour les échecs ? (abonnements, cours, livres)')
    .setRequired(true).setChoiceValues(['Rien', 'Moins de 5 €', '5 à 10 €', '10 à 20 €', 'Plus de 20 €']);

  form.addCheckboxItem().setTitle("Qu'est-ce qui te ferait revenir chaque jour ? (plusieurs réponses possibles)").setRequired(true)
    .setChoiceValues([
      'Réviser mes ouvertures (mes fichiers ChessBase ou Lichess)',
      'Des exercices tirés de mes propres fautes',
      'Une série de jours et des défis avec mes amis',
      'Les tournois de mon club',
      'Des parties de champions commentées',
      'Un bilan de ma semaine',
    ]);

  form.addMultipleChoiceItem().setTitle("Combien paierais-tu par mois pour l'entraînement complet ? (ouvertures, tactique tirée de tes parties, bilan, rappels)")
    .setRequired(true).setChoiceValues(['Rien, seulement si c\'est gratuit', '2 à 3 €', '4 à 6 €', '7 à 10 €', 'Plus de 10 €']);

  // ── 4. Fin ────────────────────────────────────────────────────────────────
  const pFin = form.addPageBreakItem().setTitle('Pour finir');

  form.addTextItem().setTitle('Ton e-mail, si tu veux être prévenu des nouveautés (facultatif)')
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().build());

  form.addParagraphTextItem().setTitle("Une idée, une remarque, ce qui te manque ailleurs ? (facultatif)");

  // Aiguillage : les moins de 18 ans passent directement à l'entraînement.
  age.setChoices([
    age.createChoice('Moins de 18 ans', pEntrainement),
    age.createChoice('18 à 24 ans', FormApp.PageNavigationType.CONTINUE),
    age.createChoice('25 à 34 ans', FormApp.PageNavigationType.CONTINUE),
    age.createChoice('35 à 49 ans', FormApp.PageNavigationType.CONTINUE),
    age.createChoice('50 ans et plus', FormApp.PageNavigationType.CONTINUE),
  ]);
  // Après l'entraînement, tout le monde va à la fin (pas de retour vers la section enjeu).
  pFin.setGoToPage(FormApp.PageNavigationType.CONTINUE);
  pEnjeu.setGoToPage(FormApp.PageNavigationType.CONTINUE);

  // Réponses dans une feuille Google Sheets, prête pour les graphiques.
  const sheet = SpreadsheetApp.create('ChessAurum : réponses au sondage');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());

  Logger.log('Lien à partager : ' + form.getPublishedUrl());
  Logger.log('Lien pour modifier : ' + form.getEditUrl());
  Logger.log('Feuille des réponses : ' + sheet.getUrl());
}
