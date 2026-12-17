// Turns a normalized chat message into a command object, or null.
//
// Normalized chat message (every bridge produces this shape):
//   { user: { id, login, name, isMod, isBroadcaster }, text, platform }
//
// Commands:
//   !1 .. !99           → { kind: 'choose', index }
//   !roll / !r          → { kind: 'alias', alias: 'roll' } (any alias a game defines)
//   !join [seat]        → { kind: 'join', arg }
//   !leave              → { kind: 'leave' }
//   !bgstats [me|page]  → { kind: 'stats', arg }         (everyone)
//   !vote 2             → { kind: 'sidevote', index }       (a side vote that runs while play goes on)
//   !back <seat>        → { kind: 'back', arg }             (back a player; plain !back stays an alias)
//   !bg <sub> [arg]     → { kind: 'admin', sub, arg, rawArg }   (mods/broadcaster only)

const ALIASES = { r: 'roll' };

export function parseCommand(msg, prefix = '!') {
  const text = (msg?.text ?? '').trim();
  if (!text.startsWith(prefix)) return null;
  const [head, ...rest] = text.slice(prefix.length).trim().split(/\s+/);
  if (!head) return null;
  const word = head.toLowerCase();
  const arg = rest.join(' ').trim() || null;

  if (/^\d{1,2}$/.test(word)) return { kind: 'choose', index: Number(word) };
  if (word === 'join' || word === 'play') return { kind: 'join', arg: arg?.toLowerCase() ?? null };
  if (word === 'leave' || word === 'quit') return { kind: 'leave' };
  if (word === 'vote' && /^\d{1,2}$/.test(arg ?? '')) return { kind: 'sidevote', index: Number(arg) };
  if (word === 'back' && arg) return { kind: 'back', arg: arg.toLowerCase() };
  if (word === 'bgstats') return { kind: 'stats', arg: arg?.toLowerCase() ?? null };
  if (word === 'bg') {
    if (!(msg.user?.isMod || msg.user?.isBroadcaster)) return null;
    const [sub, ...subArgs] = (arg ?? '').split(/\s+/);
    // rawArg keeps the original spelling (e.g. a display name for "!bg seat 2 DanVibes").
    return { kind: 'admin', sub: (sub || 'help').toLowerCase(), arg: subArgs.join(' ').toLowerCase() || null, rawArg: subArgs.join(' ') || null };
  }
  return { kind: 'alias', alias: ALIASES[word] ?? word, arg };
}
