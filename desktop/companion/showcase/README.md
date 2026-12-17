# Rules Showcase

A static, clickable version of a game board for explaining the rules: tutorial videos,
screenshots, and later a **Rules** tab in the game browser. No gameplay runs here.

Open it through the local server (ES modules don't load from `file://`):

```
npm run serve
http://127.0.0.1:8765/showcase/?game=megacity
```

On GitHub Pages it's at `…/showcase/?game=megacity`.

## Using it

| Action | How |
| --- | --- |
| Highlight a square | click it (pick mode **Square**, key `1`) |
| Highlight its district / type | pick mode **District** (`2`) or **Type** (`3`), or click a district name on the rim, or a legend entry |
| Add to the highlight | Shift- or Ctrl-click |
| Colour for square highlights | the swatches in the top bar |
| Step through the rules | ← / → (each step highlights and zooms to what it explains) |
| Zoom / pan | mouse wheel / drag; `F` zooms to the highlight, `0` or double-click shows the whole board |
| Dim the rest | **Spotlight** (`H`) |
| Recording view | **Present** (`P`): board plus a caption; `C` hides the caption, `Esc` exits |
| Mode | the Mode menu re-reads the rules of that game mode (Quick, Full, Classic …) |

URL parameters: `game`, `mode`, `chapter` (e.g. `&chapter=district`), `present=1`. The URL keeps
the current chapter, so a link opens straight at that step.

## Staying up to date

Nothing in the showcase copies game data:

- the board is drawn by the game's own `board.js`, so new squares, names or prices show up as-is;
- the rule text lives next to the game in `games/<id>/rules.js` and builds its numbers from the
  game's `DEFAULT_RULES` merged with each mode's `rules` from `manifest.json`;
- modes come from the manifest, so a new mode appears in the menu by itself;
- `tests/megacity-rules.test.mjs` fails when the game gains a corner, card, council event or mode
  the rulebook doesn't explain. When a rule changes in `logic.js`, change the sentence in `rules.js`.

## Adding another game

List it in `showcase/games/index.json` (`{ "id", "name" }`): the companion panel's
showcase button gets a game menu, and the showcase title becomes a game switcher, as soon as
there is more than one. Then write `showcase/games/<id>.js` exporting:

- `name`, `manifest` (URL of the game's manifest.json), `pickModes` (`[{ id, label }]`)
- optional `view = { maxZoom }`: how far a page may zoom in (default 2; Ludo uses 1: its pages only spotlight)
- `build(rules)` → `{ texture, regions, groups, legend, rulebook, info, focus, pick }`
  - `texture`: a square canvas of the board
  - `regions`: `Map(key → { poly: [[u, v]…] in 0–1 texture space, clickable, hidden })`
  - `groups`: `Map(groupKey → { label, color, keys })` (districts, colours, rows …)
  - `legend`: `[{ title, items: [{ group, label, color }] }]`
  - `rulebook`: `{ chapters: [{ id, title, text: [...], focus }], cards }`
  - `info(highlight)`, `focus(chapterFocus)`, `pick(regionKey, pickMode)`

See `games/megacity.js` for a complete example.
