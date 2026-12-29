// What a boss's best players have in common, and who among them does more than their gear explains.
import { median } from './score.js';
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const r2 = x => Math.round(x * 100) / 100;

/**
 * How much of the APL's pace a boss allows: the second best of its top 10 on Bloodthirst, Whirlwind and Heroic Strike or
 * Cleave together. If even they fall short, the boss is the reason (phases, movement, immune adds), not the player.
 */
export function bossLimit(list) {
  const pace = list.map(p => mean(['bt', 'ww', 'dump'].map(k => p.s.parts[k]).filter(Boolean).map(x => Math.min(1.1, x.you / x.apl)))).filter(x => x != null).sort((a, b) => b - a);
  return pace.length < 5 ? 1 : Math.min(1, Math.max(.5, r2(pace[1])));
}
/** Share of the top 10 that pressed nothing, for each 5 s of the fight. Only where at least 4 were still fighting. */
export function downtime(list) {
  const with_ = list.filter(p => p.s.quiet), end = Math.max(0, ...with_.map(p => p.s.dur)), out = [];
  for (let t = 0; t < end; t += 5) {
    const on = with_.filter(p => (p.s.death || p.s.dur) >= t + 5); if (on.length < 4) break;
    out.push(r2(on.filter(p => p.s.quiet.some(([a, b]) => a <= t + 2.5 && b >= t + 2.5)).length / on.length));
  }
  const windows = []; out.forEach((x, i) => { if (x >= .5) { const w = windows.at(-1); if (w && w[1] === i * 5) w[1] += 5; else windows.push([i * 5, i * 5 + 5]); } });
  return { step: 5, share: out, windows, idle: with_.length ? r2(median(with_.map(p => p.s.quiet.reduce((a, [x, y]) => a + y - x, 0) / p.s.dur))) : null };
}
/**
 * Damage against APL v5 in the player's own gear, then against the other top players on that boss, which takes out what
 * the whole boss shares, such as short kills or bonus damage phases. Two things are then allowed for, measured across all
 * kills: the sim keeps every target alive all fight, so it asks too much of whoever hits more of them, and it gets more
 * out of Recklessness than players do.
 */
export function overperformers(bosses) {
  const out = [], by = new Map();
  for (const [id, b] of Object.entries(bosses)) {
    const l = b.top.filter(p => p.sim?.dps); if (l.length < 5) continue;
    const m = median(l.map(p => p.s.dps / p.sim.dps)), g = l.map(p => ({ boss: Number(id), p, vsSim: r2(p.s.dps / p.sim.dps), over: p.s.dps / p.sim.dps / m - 1, t: p.s.targets || 1, k: p.sim.reck ? 1 : 0 }));
    for (const f of ['t', 'k']) { const a = mean(g.map(o => o[f])); for (const o of g) o['d' + f] = o[f] - a; }
    const a = mean(g.map(o => o.over)); for (const o of g) o.dy = o.over - a;
    by.set(id, g); out.push(...g);
  }
  const sum = f => out.reduce((a, o) => a + f(o), 0), tt = sum(o => o.dt ** 2), kk = sum(o => o.dk ** 2), tk = sum(o => o.dt * o.dk), ty = sum(o => o.dt * o.dy), ky = sum(o => o.dk * o.dy), det = tt * kk - tk ** 2;
  const [ct, ck] = det > 1e-9 ? [(ty * kk - ky * tk) / det, (ky * tt - ty * tk) / det] : [tt ? ty / tt : 0, kk ? ky / kk : 0];
  for (const g of by.values()) {
    for (const o of g) o.over -= ct * o.dt + ck * o.dk;
    const m = median(g.map(o => o.over)); for (const o of g) { o.over = Math.round(1000 * (o.over - m)) / 1000; for (const f of ['t', 'k', 'dt', 'dk', 'dy']) delete o[f]; }
  }
  return out.sort((a, b) => b.over - a.over);
}
export const HABITS = {
  bt: ['Bloodthirst per minute', s => s.parts.bt?.you], ww: ['Whirlwind per minute', s => s.parts.ww?.you], dump: ['Heroic Strike + Cleave per minute', s => s.parts.dump?.you], ex: ['Execute pace', s => s.parts.ex?.you],
  op: ['Dodges used for Overpower', s => s.parts.op ? Math.min(100, Math.round(100 * s.parts.op.n / s.parts.op.windows)) : null], ham: ['Hamstring per minute', s => s.parts.ham?.you], ss: ['Spearing Strike per minute', s => s.parts.ss?.you], rs: ['Reckless Swings per minute', s => s.parts.rs?.you],
  swaps: ['Stance swaps per minute', s => s.stance.perMin], lost: ['Rage lost to swaps per minute', s => s.stance.lostMin], presses: ['Abilities pressed per minute', s => s.habit?.presses], sunder: ['Sunder Armor per minute', s => s.habit?.sunder], rend: ['Rend per minute', s => s.habit?.rend],
  cleaveShare: ['Cleave instead of Heroic Strike', s => s.habit?.cleaveShare], hsRage: ['Rage when Heroic Strike lands', s => s.habit?.hsRage], exWw: ['Whirlwind during Execute', s => s.habit?.exWw], exBt: ['Bloodthirst during Execute', s => s.habit?.exBt], exDump: ['Heroic Strike or Cleave during Execute', s => s.habit?.exDump],
  dwLeft: ['Seconds left at the last Death Wish', s => s.habit?.dwLeft], reck: ['Recklessness used', s => s.habit?.reck], rage: ['Mighty Rage potions', s => s.habit?.rage], sapper: ['Sapper Charges', s => s.habit?.sapper], uptime: ['Time on target', s => s.uptime],
  dur: ['Kill time', s => s.dur, 'outside'], crit: ['Crit rate', s => s.habit?.crit, 'outside'], wf: ['Windfury hits per minute', s => s.habit?.wf, 'outside'],
};
/**
 * Habits that go with beating the sim. Each value is taken against the middle of that boss's top 10, so bosses do not mix.
 * r is the correlation. With about 200 fights, anything under 0.2 can be chance, and a link is not yet a cause.
 */
export function habits(overs, bosses, min = .2) {
  const out = [];
  for (const [k, [label, get, kind]] of Object.entries(HABITS)) {
    const mid = Object.fromEntries(Object.entries(bosses).map(([id, b]) => [id, median(b.top.map(p => get(p.s)).filter(x => x != null))]));
    const xy = overs.map(o => [get(o.p.s), o.over, mid[o.boss]]).filter(([x, , m]) => x != null && m != null).map(([x, y, m]) => [x - m, y]);
    if (xy.length < 40) continue;
    const mx = mean(xy.map(v => v[0])), my = mean(xy.map(v => v[1])), sx = xy.reduce((a, v) => a + (v[0] - mx) ** 2, 0), sy = xy.reduce((a, v) => a + (v[1] - my) ** 2, 0);
    const r = sx && sy ? xy.reduce((a, v) => a + (v[0] - mx) * (v[1] - my), 0) / Math.sqrt(sx * sy) : 0;
    const best = xy.slice().sort((a, b) => b[1] - a[1]), q = Math.round(best.length / 4);
    out.push({ k, label, kind: kind || 'play', r: r2(r), n: xy.length, diff: r2(mean(best.slice(0, q).map(v => v[0])) - mean(best.slice(-q).map(v => v[0]))) });
  }
  return out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).map(h => ({ ...h, solid: Math.abs(h.r) >= min }));
}
