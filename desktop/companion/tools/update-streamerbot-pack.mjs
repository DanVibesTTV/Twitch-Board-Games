// Puts the current streamerbot/BoardGamesBridge.cs into streamerbot/BoardGames.sb (the import
// string for Streamer.bot), keeping everything else in the pack as exported.
//   node tools/update-streamerbot-pack.mjs
// Format: base64( "SBAE" + gzip(JSON) ); the C# sits base64-encoded in the bridge action.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { SB_ACTIONS } from '../bridges/streamerbot.js';

const packUrl = new URL('../streamerbot/BoardGames.sb', import.meta.url);
const raw = Buffer.from(readFileSync(packUrl, 'utf8').trim(), 'base64');
if (raw.subarray(0, 4).toString() !== 'SBAE') throw new Error('not a Streamer.bot export');
const pack = JSON.parse(gunzipSync(raw.subarray(4)).toString('utf8'));
const bridge = pack.data.actions.find((a) => a.name === SB_ACTIONS.bridge);
const code = readFileSync(new URL('../streamerbot/BoardGamesBridge.cs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
bridge.subActions[0].byteCode = Buffer.from(code, 'utf8').toString('base64');
const out = Buffer.concat([Buffer.from('SBAE'), gzipSync(Buffer.from(JSON.stringify(pack), 'utf8'))]);
writeFileSync(packUrl, out.toString('base64') + '\n');
console.log('streamerbot/BoardGames.sb updated');
