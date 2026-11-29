/**
 * Stream Board Games — tester feedback form
 * -----------------------------------------
 * Creates a Google Form plus a linked Google Sheet that collects every answer.
 *
 * How to use:
 *   1. Open https://script.google.com and click "New project".
 *   2. Delete the example code, paste this whole file, click Save.
 *   3. Pick the function "createTesterForm" at the top and click Run.
 *      Google asks for permission once (to create a form and a sheet in your Drive).
 *   4. Open "Execution log": it shows three links —
 *        - the link to send to testers,
 *        - the form editor (change questions any time),
 *        - the spreadsheet with the answers.
 *
 * Streamers see a page about setup (companion app, OBS, Lumia / Streamer.bot);
 * viewers skip straight to the playing questions.
 */

const GAMES = ['Ludo', 'Tubes & Teleporters', 'Four in a Row', 'Trivia Champ', 'Jazzy Dice', 'Poker Dice', "Texas Hold 'em", 'Neon Chess'];

function createTesterForm() {
  const form = FormApp.create('Stream Board Games — tester feedback');
  form.setDescription(
    'Thanks for testing Stream Board Games! This takes about 5 minutes. ' +
    'Honest answers help most — especially anything that confused you or made you give up. ' +
    'Everything is optional except the first question.'
  );
  form.setProgressBar(true);
  form.setCollectEmail(false);
  form.setAllowResponseEdits(true);
  form.setConfirmationMessage('Thank you! Your feedback goes straight into the next version.');

  // ── Page 1: about you ──────────────────────────────────────────────
  form.addTextItem()
    .setTitle('Your Twitch name (optional)')
    .setHelpText('Only so I can ask a follow-up question if something is unclear.');

  const role = form.addMultipleChoiceItem()
    .setTitle('How did you test it?')
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('Which devices did you use?')
    .setChoiceValues(['Android phone (Stream Board Games app)', 'Android tablet (app)', 'PC browser', 'OBS (overlay / streamer dock)', 'Twitch chat only']);

  // ── Page 2: setup (streamers only) ─────────────────────────────────
  const setupPage = form.addPageBreakItem()
    .setTitle('Setting it up')
    .setHelpText('Only for streamers who set up the overlay.');

  form.addMultipleChoiceItem()
    .setTitle('Which chat connection did you use?')
    .setChoiceValues(['Stream Board Games companion app', 'Lumia Stream', 'Streamer.bot', 'Not sure'])
    .showOtherOption(true);

  form.addScaleItem()
    .setTitle('How easy was the setup overall?')
    .setBounds(1, 5).setLabels('Very hard', 'Very easy');

  form.addMultipleChoiceItem()
    .setTitle('How long did it take until the first game ran on stream?')
    .setChoiceValues(['Under 10 minutes', '10–30 minutes', '30–60 minutes', 'More than an hour', "I didn't get it running"]);

  form.addCheckboxItem()
    .setTitle('Which parts did you use?')
    .setChoiceValues(['Overlay in OBS', 'Streamer dock in OBS', 'Phone players (viewers on the app)', 'Twitch predictions', 'Lumia alerts plugin', 'Streamer.bot triggers', 'Bot account in the companion app']);

  form.addParagraphTextItem()
    .setTitle('Where did you get stuck or have to guess during setup?');

  // ── Page 3: playing (everyone) ─────────────────────────────────────
  const playPage = form.addPageBreakItem()
    .setTitle('Playing');

  form.addCheckboxItem()
    .setTitle('Which games did you play?')
    .setChoiceValues(GAMES);

  form.addScaleItem()
    .setTitle('When a game started, did you know what to do?')
    .setHelpText('The lobby "How to play" panel, the numbered options, the commands.')
    .setBounds(1, 5).setLabels('No idea', 'Completely clear');

  form.addScaleItem()
    .setTitle('How easy was it to make your moves (chat commands or taps)?')
    .setBounds(1, 5).setLabels('Very hard', 'Very easy');

  form.addScaleItem()
    .setTitle('Phone app: how easy was installing it?')
    .setHelpText("Skip if you didn't use the app.")
    .setBounds(1, 5).setLabels('Very hard', 'Very easy');

  form.addScaleItem()
    .setTitle('Phone app: how easy was joining a stream (Join a stream → Twitch login → Join the game)?')
    .setHelpText("Skip if you didn't use the app.")
    .setBounds(1, 5).setLabels('Very hard', 'Very easy');

  form.addScaleItem()
    .setTitle('Did the game run smoothly (no lag, freezes or stutter)?')
    .setBounds(1, 5).setLabels('Very choppy', 'Perfectly smooth');

  form.addParagraphTextItem()
    .setTitle('What confused you while playing?');

  form.addParagraphTextItem()
    .setTitle('Did anything break? (bugs, wrong results, stuck games)')
    .setHelpText('What happened, which game, and on which device if you remember.');

  // ── Page 4: your opinion (everyone) ────────────────────────────────
  form.addPageBreakItem()
    .setTitle('Your opinion');

  form.addListItem()
    .setTitle('Favourite game')
    .setChoiceValues(GAMES);

  form.addParagraphTextItem()
    .setTitle('Which game did you like least, and why?');

  form.addMultipleChoiceItem()
    .setTitle('Would you use it on your stream / play it again on a stream?')
    .setChoiceValues(['Yes, definitely', 'Maybe', 'Probably not']);

  form.addCheckboxItem()
    .setTitle('What should come next?')
    .setChoiceValues([
      'Bigger strategy games (Catan- or Risk-style)',
      'Play right under the stream (Twitch Extension, no app needed)',
      'Join with a QR code',
      'A Steam release',
      'More party / quiz games',
    ])
    .showOtherOption(true);

  form.addParagraphTextItem()
    .setTitle('Anything else you want to tell me?');

  // Streamers go to the setup page, viewers skip it.
  role.setChoices([
    role.createChoice('As a streamer (I ran it on my channel)', setupPage),
    role.createChoice('As a viewer (I played on someone else\'s stream)', playPage),
    role.createChoice('Both', setupPage),
  ]);

  // Linked spreadsheet with all answers.
  const sheet = SpreadsheetApp.create('Stream Board Games — tester feedback (answers)');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());

  Logger.log('Send this link to testers: ' + form.getPublishedUrl());
  Logger.log('Edit the form:             ' + form.getEditUrl());
  Logger.log('Answers spreadsheet:       ' + sheet.getUrl());
}
