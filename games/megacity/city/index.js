// The 3D city on the board: models, property networks, plaza buildings, turn lights and, when the
// "City life" look is on, moving traffic. The renderer creates one per game; if the models
// can't be loaded in time, createCity() returns null and the renderer keeps its built-in shapes.
//
// Everything else in this folder comes from Megacity Tycoon Standalone (src/local/ there) and keeps
// its file names, so changes can be carried over file by file.
//
//   const city = await createCity(stage, { colors, look });
//   city.start(game)            after the board has risen into place
//   city.sync(game)             after every move
//   city.turn(game)             a decision came up: lights when the turn has passed on
//   city.setLook('calm' | 'life')
//   city.dispose()
import { loadModels, prefetchModels } from './models.js';
import { createLod } from './lod.js';
import { createBoardNetworks } from './board-networks.js';
import { createCitySkyline } from './city-skyline.js';
import { createCityLife } from './city-life.js';
import { createBoardFx } from './board-fx.js';

export { prefetchModels };

const LOAD_MS = 10000;  // then the game starts with the built-in shapes
const WARM_MS = 4000;   // uploading the models to the graphics card ahead of time: nice to have
const within = (promise, ms) => Promise.race([promise, new Promise((r) => { setTimeout(r, ms, null); })]);

export async function createCity(stage, { colors, look = null }) {
  const models = await within(loadModels(stage), LOAD_MS);
  if (!models) return null;

  const lod = createLod(stage);
  const fx = createBoardFx(stage);
  await within(models.warmUp(), WARM_MS);
  models.setAmbient(false, stage);
  let nets = null;
  let sky = null;
  let life = null;
  let lifeOn = look === 'life';
  let lastGame = null;
  let turnSeat = null;
  let disposed = false;

  // Calm city (the default): vehicles are parked and the board is only redrawn when something
  // happens. City life: traffic drives, which redraws the board all the time.
  async function applyLook() {
    if (disposed || !nets) return;
    models.setAmbient(lifeOn, stage);
    nets.setAnimated(lifeOn);
    if (!lifeOn) { life?.dispose(); life = null; stage.invalidate(); return; }
    const lib = await models.life();
    if (!lib || disposed || !lifeOn || life) return;
    life = createCityLife(stage, { lib });
    life.setDetail(lod.detailFor);
    life.sync(lastGame);
  }

  return {
    models,
    start(game) {
      if (disposed) return;
      lastGame = game;
      nets = createBoardNetworks(stage, { colors, models });
      nets.setAnimated(lifeOn);
      nets.sync(game);
      sky = createCitySkyline(stage, { kit: models.towerKit, landmark: models.landmark, streets: models.streets, megastructure: models.megastructure, colors });
      sky.sync(game);
      applyLook().catch((err) => console.warn('[megacity] no city life', err));
    },
    sync(game) {
      lastGame = game;
      nets?.sync(game);
      sky?.sync(game);
      life?.sync(game);
    },
    turn(game) {
      const s = game.state;
      const g = s.current;
      if (g === turnSeat || g == null || s.players[g]?.out || s.phase === 'over') return;
      turnSeat = g;
      fx.turnStart({ color: colors[g], owned: s.owner.flatMap((o, i) => (o === g ? [i] : [])), pos: s.players[g].pos });
    },
    setLook(next) {
      lifeOn = next === 'life';
      applyLook().catch((err) => console.warn('[megacity] no city life', err));
    },
    dispose() {
      disposed = true;
      models.setAmbient(false);
      life?.dispose();
      sky?.dispose();
      nets?.dispose();
      fx.dispose();
      lod.dispose();
    },
  };
}
