// Sims v5 in one known set of gear. In the browser this gave 1,054 DPS at 2:00 on one target and 1,327 on two.
import { engine } from './engine.mjs';
const gear = [[12640, 2543], [19491, 0], [272741, 0], [272414, 7667], [252484, 1891], [12936, 1885], [15063, 2563], [272403, 0], [15062, 2543], [272716, 0], [12548, 0], [19325, 0], [11815, 0], [13965, 0], [22384, 1900], [871, 1900], [19107, 0]];
const e = await engine(process.env.WASM_EXEC, process.env.PROTOS); let bad = 0;
for (const [n, want, reck] of [[1, 1054], [2, 1327], [1.5, 1190], [1, 1106, true]]) { const t = Date.now(), r = e.run(gear, 120, n, reck), ok = r && Math.abs(r.dps - want) < want * .03; if (!ok) bad++; console.log(`${n} targets${reck ? ' with Recklessness' : ''}: ${r?.dps} DPS, expected about ${want}, ${Date.now() - t} ms, ${ok ? 'ok' : 'OFF'}`); }
console.log(e.name(22384)); process.exit(bad ? 1 : 0);
