// Runs the WoWSims engine (MIT licence) in Node: v5 in a player's own gear. The job goes on without it if it fails.
import { readFile } from 'node:fs/promises'; import { gunzipSync } from 'node:zlib'; import vm from 'node:vm';
import { SimBook } from '../core/sim.js';
import { wire } from './wire.mjs';
const SITE = 'https://www.wowsims.com/forever';

export async function engine(wasmExec, protos, log = console.log) {
  const form = await wire(protos);
  const get = async p => { const r = await fetch(`${SITE}/${p}`); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; };
  const [wasm, db, base] = await Promise.all([get('lib.wasm.gz').then(r => r.arrayBuffer()), get('assets/database/db.json').then(r => r.json()), readFile(new URL('../data/sim-base.json', import.meta.url), 'utf8').then(JSON.parse)]);
  vm.runInThisContext(await readFile(wasmExec, 'utf8'));
  const go = new globalThis.Go(), bytes = Buffer.from(wasm), raw = bytes[0] === 0x1f ? gunzipSync(bytes) : bytes;
  const up = new Promise((ok, no) => { globalThis.wasmready = ok; setTimeout(() => no(new Error('the engine did not start')), 60000).unref(); });
  const { instance } = await WebAssembly.instantiate(raw, go.importObject);
  go.run(instance).catch(e => log(`Engine stopped: ${e.message}`));
  await up;
  const book = new SimBook(base, db);
  const one = (gear, sec, n, reck) => {
    const q = book.request(gear, sec, n, 400, reck); if (!q) return null;
    const out = globalThis.raidSim(form.encode(q.request)); if (!out) throw new Error('the engine refused the request');
    const r = form.result(out); if (r.error) throw new Error(r.error.slice(0, 200)); if (!(r.dps > 0)) throw new Error('the engine gave no DPS');
    return { dps: r.dps, unknown: q.unknown };
  };
  return {
    name: id => book.name(id),
    /** Between two whole numbers of targets, reads between two sims. */
    run(gear, sec, targets, reck = false) {
      const lo = Math.floor(targets), hi = Math.ceil(targets), a = one(gear, sec, lo, reck); if (!a) return null;
      const b = hi > lo ? one(gear, sec, hi, reck) : a;
      return { dps: Math.round(a.dps + (b.dps - a.dps) * (targets - lo)), unknown: a.unknown };
    },
  };
}
