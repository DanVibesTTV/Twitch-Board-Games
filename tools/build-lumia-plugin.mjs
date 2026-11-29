// Builds the Lumia Stream plugin from lumia-plugin/ and core/alert-list.js.
//
//   node tools/build-lumia-plugin.mjs            → writes lumia-plugin/manifest.json and
//                                                   dist/stream-board-games-<version>.lumiaplugin
//   node tools/build-lumia-plugin.mjs --manifest → only (re)writes lumia-plugin/manifest.json
//
// A .lumiaplugin file is a plain zip of the plugin folder (manifest.json at the top). Lumia
// Stream supplies @lumiastream/plugin at runtime, so the plugin ships no node_modules.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALERTS, COMMON_VARS, GAME_NAMES } from '../core/alert-list.js';
import { zipFolder } from './zip.mjs';
import { CATEGORIES } from '../games/trivia/questions.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const games = JSON.parse(readFileSync(join(root, 'games', 'index.json'), 'utf8'))
  .map((id) => JSON.parse(readFileSync(join(root, 'games', id, 'manifest.json'), 'utf8')));

export function buildManifest() {
  const gameSelections = games.map((g) => ({ label: g.name, value: g.id }));
  const variation = (a) => {
    if (['trivia_question', 'trivia_answered', 'trivia_correct', 'trivia_wrong', 'trivia_wedge'].includes(a.key)) {
      return [{ type: 'EQUAL_SELECTION', description: 'Trivia category (as shown on the question card).', dynamicOptions: true, selections: Object.values(CATEGORIES).map((c) => ({ label: c.name, value: c.name })) }];
    }
    if (a.key === 'chess_capture') {
      return [{ type: 'EQUAL_SELECTION', description: 'The captured piece.', selections: ['Runner', 'Jetpack', 'Technomancer', 'Mech', 'Assassin'].map((p) => ({ label: p, value: p })) }];
    }
    if (a.game) return [];
    return [{ type: 'EQUAL_SELECTION', description: 'Only for one game.', selections: gameSelections }];
  };
  return {
    id: 'stream_board_games',
    name: 'Stream Board Games',
    version: pkg.version,
    author: 'DanVibes',
    website: 'https://danvibesttv.github.io/Twitch-Board-Games/',
    repository: 'https://github.com/DanVibesTTV/Twitch-Board-Games',
    description: 'Alerts from Stream Board Games, the chat-played board games overlay: lobby opened, game started, game ended (with the winner), trivia answers, poker all-ins, chess captures and more — with variables for chat messages, lights and sounds. Setup, alert list and source: https://github.com/DanVibesTTV/Twitch-Board-Games',
    license: 'See repository',
    lumiaVersion: '^9.0.0',
    category: 'apps',
    keywords: 'board games, chat games, twitch, trivia, poker, chess, ludo, overlay',
    icon: 'icon.png',
    config: {
      settings: [
        {
          key: 'port', label: 'Port', type: 'number', defaultValue: 39250, min: 1024, max: 65535,
          helperText: 'The overlay sends its alerts to 127.0.0.1 on this port. Only change it if another program uses 39250 (then use the same port in the overlay URL: lumiaport=…).',
        },
      ],
      settings_tutorial: './settings_tutorial.md',
      variables: [
        { name: 'current_game', description: 'The game whose lobby or match is running (empty when none).', value: '' },
        { name: 'current_players', description: 'Players of the running game, comma-separated.', value: '' },
        { name: 'last_game', description: 'The last game that finished.', value: '' },
        { name: 'last_winner', description: 'The winner of the last game (empty after a draw).', value: '' },
      ],
      alerts: ALERTS.map((a) => ({
        title: a.game ? `${GAME_NAMES[a.game]}: ${a.title}` : a.title,
        key: a.key,
        acceptedVariables: [...COMMON_VARS, ...a.vars],
        defaultMessage: a.message,
        variationConditions: variation(a),
      })),
    },
  };
}

const manifest = buildManifest();
const manifestText = JSON.stringify(manifest, null, '\t') + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, 'lumia-plugin', 'manifest.json'), manifestText);
  if (!process.argv.includes('--manifest')) {
    const stage = join(root, 'dist', 'lumia-plugin');
    rmSync(stage, { recursive: true, force: true });
    mkdirSync(stage, { recursive: true });
    for (const f of ['manifest.json', 'main.js', 'package.json', 'settings_tutorial.md']) copyFileSync(join(root, 'lumia-plugin', f), join(stage, f));
    copyFileSync(join(root, 'lumia-plugin', 'icon.png'), join(stage, 'icon.png'));
    const out = join(root, 'dist', `stream-board-games-${manifest.version}.lumiaplugin`);
    const n = zipFolder(stage, out);
    console.log(`${out} (${n} files)`);
  } else {
    console.log('lumia-plugin/manifest.json written');
  }
}

export { manifestText };
