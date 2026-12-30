// Scores one fury warrior's fight against the APL benchmark in data/apl.json.
// Input is a "normalized fight", the same shape whether it came from the Warcraft Logs API or a combat log file:
//   { boss, name, player, dur, kill, casts: [{t, id, rage|null, cost?}], hits: [{t, id, type, amt, tgt, rage?}], death|null }
// t and dur are milliseconds from the pull. type is hit, crit, glance, block, miss, dodge, parry or immune.
import { swaps, rageWorth, opWorth, APL_LOST } from './swaps.js';
export const SCORE_VERSION = 2;

export const SPELL = {
  bt: [23894], ww: [1680], hs: [11567], cl: [20569], ex: [20662], op: [11585], ss: [1310222], rend: [11574],
  ham: [7373], rs: [1329555], sun: [11597], dw: [12328], reck: [1719], rage: [17528], sap: [13241], brage: [18499, 2687],
};
export const WW_DAMAGE = [1680, 462891];
const BATTLE = 2457, BERSERKER = 2458, DEFENSIVE = 71;
const BATTLE_ONLY = [11585, 1310222, 11574];
// Abilities that show the player is in reach of a target. Bleeds, sappers and item procs do not.
const MELEE = new Set([1, 11567, 20569, 23894, 1680, 462891, 20647, 11585, 7373, 1310222, 11597]);

// What the APL gains from an ability, as a share of the damage the sim shows for it. The rest is what the player would
// have done with that time and rage instead (a Heroic Strike takes the place of a white hit).
const NET = { bt: .75, ww: .8, ex: .8, dump: .55 };
// DPS for one more cast per minute, measured by taking the ability out of the APL in WoWSims. Overpower gave 8 to 13
// across two gear sets and 1, 2 and 4 targets.
const PER_CAST = { op: 10, ham: 3.1, ss: 3.5, rs: 2 };

export const LABEL = {
  bt: 'Bloodthirst', ww: 'Whirlwind', dump: 'Heroic Strike + Cleave', ex: 'Execute', op: 'Overpower',
  ham: 'Hamstring', ss: 'Spearing Strike', rs: 'Reckless Swings',
};

const lerp = (a, b, k) => a + (b - a) * k;
const between = (xs, x) => {
  if (x <= xs[0]) return [0, 0, 0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return [i - 1, i, (x - xs[i - 1]) / (xs[i] - xs[i - 1])];
  return [xs.length - 1, xs.length - 1, 0];
};
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;

/** The APL's numbers for a fight length and target count, read between the simmed points. */
export function aplAt(apl, set, seconds, targets) {
  const T = [1, 2, 4], D = [75, 120, 180, 300], tab = apl.table[set];
  const [t0, t1, tk] = between(T, targets), [d0, d1, dk] = between(D, seconds);
  const get = (t, d, f) => f(tab[T[t]][D[d]]);
  const at = f => lerp(lerp(get(t0, d0, f), get(t0, d1, f), dk), lerp(get(t1, d0, f), get(t1, d1, f), dk), tk);
  const cpm = k => at(r => r[k][0]);
  const dmg = k => at(r => r[k][1]);
  return { worth: { bt: dmg('bt') * NET.bt, ww: dmg('ww') * NET.ww, ex: dmg('ex') * NET.ex, dump: (dmg('hs') + dmg('cl')) * NET.dump }, dps: at(r => r.dps), bt: cpm('bt'), ww: cpm('ww'), dump: cpm('hs') + cpm('cl'), ex: cpm('ex'), op: cpm('op'), ss: cpm('ss'), ham: cpm('ham'), rs: cpm('rs') };
}

export function score(f, apl, set = 'yours') {
  const end = f.death ? Math.min(f.death, f.dur) : f.dur;
  const casts = f.casts.filter(c => c.t >= -500 && c.t <= end + 50).sort((a, b) => a.t - b.t);
  const hits = f.hits.filter(h => h.t >= -500).sort((a, b) => a.t - b.t);
  const of = k => casts.filter(c => SPELL[k].includes(c.id));
  const n = k => of(k).length;

  // Time off target: gaps of over 3 s with no melee swing or strike.
  let off = 0, last = 0;
  for (const h of [...hits.filter(h => MELEE.has(h.id) && h.t <= end), { t: end }]) {
    if (h.t - last > 3000) off += h.t - last - 1500;
    last = Math.max(last, h.t);
  }
  const onMin = Math.max(1, end - off) / 60000;

  // Average enemies hit by the main-hand Whirlwind, which says how much of the fight was cleave.
  const wh = hits.filter(h => h.id === 1680 && h.t <= end).length, wc = n('ww');
  const targets = wc ? Math.min(4, Math.max(1, wh / wc)) : 1;

  // Final Execute phase: walk back from the end while Executes are under 15 s apart.
  const exT = of('ex').map(c => c.t);
  let xs = end;
  for (let i = exT.length - 1; i >= 0; i--) { if (xs - exT[i] < 15000) xs = exT[i]; else break; }
  const exSec = (end - xs) / 1000, exIn = exT.filter(t => t >= xs).length;

  // One Overpower window per dodge, not counting dodges in the same 5 s, and the rage every swap cost.
  const sw = swaps(casts, hits.filter(h => h.t <= end), xs, targets), windows = sw.dodges.length;

  const st = casts.filter(c => [BATTLE, BERSERKER, DEFENSIVE].includes(c.id));
  let visits = 0, empty = 0, full = 0;
  st.forEach((c, i) => {
    if (c.id !== BATTLE) return;
    const to = st[i + 1] ? st[i + 1].t : end, k = casts.filter(x => BATTLE_ONLY.includes(x.id) && x.t >= c.t && x.t <= to + 50).length;
    visits++; if (!k) empty++; if (k > 1) full++;
  });

  const ref = aplAt(apl, set, f.dur / 1000, targets);
  const cpm = k => n(k) / onMin;
  const you = { bt: cpm('bt'), ww: cpm('ww'), dump: cpm('hs') + cpm('cl'), op: cpm('op'), ss: cpm('ss'), ham: cpm('ham'), rs: cpm('rs') };
  const parts = {};
  for (const k of ['bt', 'ww', 'dump', 'ham', 'ss', 'rs']) if (ref[k] > 0.4) parts[k] = { you: r2(you[k]), apl: r2(ref[k]), unit: 'per min' };
  // Overpower is judged on the dodges this player got, since the number of dodges depends on gear.
  // Only the ones worth a swap count: at high rage the swap throws away more than the Overpower gives.
  const good = sw.dodges.filter(d => d.worth), hit = good.filter(d => d.used).length;
  if (good.length) parts.op = { you: Math.round(100 * hit / good.length), apl: 100, unit: '% of dodges worth it', n: n('op'), hit, good: good.length, bait: sw.dodges.filter(d => d.used && !d.worth).length, windows };
  // The APL casts its Executes in the last 20% of the fight.
  if (exSec >= 6) parts.ex = { you: r2(exIn / exSec * 60), apl: r2(ref.ex * 5), unit: 'per min in Execute', n: exIn };

  const total = hits.filter(h => h.t <= f.dur).reduce((a, h) => a + (h.amt || 0), 0);
  const sec = t => Math.round(t / 1000), mins = end / 60000;
  // Damage per second by source, and what a player does that the rating does not judge. Used to look for trends.
  const by = {}, src = h => h.id === 1 ? 'melee' : WW_DAMAGE.includes(h.id) ? 'ww' : h.id === 10610 ? 'wf' : [412609, 412613].includes(h.id) ? 'dwound' : h.id === 20647 ? 'ex' : Object.keys(SPELL).find(k => SPELL[k].includes(h.id)) || 'other';
  for (const h of hits) if (h.amt) by[src(h)] = (by[src(h)] || 0) + h.amt / (f.dur / 1000);
  for (const k in by) by[k] = Math.round(by[k]);
  const press = casts.filter(c => GLOBAL.has(c.id)), quiet = []; let q = 0;
  for (const c of [...press, { t: end }]) { if (c.t - q > 4000) quiet.push([sec(q), sec(c.t)]); q = Math.max(q, c.t); }
  const inEx = ids => exSec >= 6 ? r2(casts.filter(c => ids.includes(c.id) && c.t >= xs).length / exSec * 60) : null;
  const landed = hits.filter(h => ['hit', 'crit', 'glance', 'block'].includes(h.type) && h.id !== 1), hsRage = casts.filter(c => c.id === 11567 && c.t < xs && c.rage != null).map(c => c.rage);
  const habit = {
    presses: r1(press.length / onMin), sunder: r2(n('sun') / mins), rend: r2(n('rend') / mins), sapper: n('sap'), cleaveShare: n('hs') + n('cl') ? r2(n('cl') / (n('hs') + n('cl'))) : null,
    hsRage: hsRage.length > 3 ? median(hsRage) : null, exWw: inEx([1680]), exBt: inEx([23894]), exDump: inEx([11567, 20569]), dwCount: n('dw'), dwLeft: n('dw') ? sec(f.dur - of('dw').at(-1).t) : null,
    reck: n('reck') ? 1 : 0, rage: n('rage'), brage: r2(n('brage') / mins), crit: landed.length ? Math.round(100 * landed.filter(h => h.type === 'crit').length / landed.length) : null, wf: r1(hits.filter(h => h.id === 10610).length / mins), swings: r1(hits.filter(h => h.id === 1).length / mins),
  };
  const out = {
    v: SCORE_VERSION, boss: f.boss, name: f.name, player: f.player, kill: f.kill, link: f.link || null, dur: sec(f.dur),
    dps: Math.round(total / (f.dur / 1000)), aplDps: Math.round(ref.dps), score: null,
    targets: r1(targets), uptime: Math.round(100 * (1 - off / end)), death: f.death ? sec(f.death) : null, execAt: xs < end ? sec(xs) : null,
    parts, sunder: n('sun'), sapper: n('sap'),
    stance: { perMin: r1(st.length / onMin), visits, empty, full, read: sw.read, lost: Math.round(sw.lost), lostMin: !sw.all ? 0 : sw.read ? r1(sw.lost / mins * sw.all / sw.read) : null, limit: Math.round(sw.limit),
      how: sw.how, // how this log shows rage: swaps read at the 25 you keep, swaps read above it, rage per 1000 white damage still to come
      worst: sw.list.filter(x => x.lost >= 15).sort((a, b) => b.lost - a.lost).slice(0, 3).map(x => [sec(x.t), Math.round(x.from), Math.round(x.lost), x.to === BATTLE ? 1 : 0]) },
    cds: { dw: of('dw').map(c => sec(c.t)), reck: of('reck').map(c => sec(c.t)), rage: of('rage').map(c => sec(c.t)) },
    by, habit, quiet: quiet.slice(0, 40),
  };
  return rate(out, apl);
}
const GLOBAL = new Set([23894, 1680, 20662, 11585, 1310222, 11574, 7373, 1329555, 11597, 11551, 11556, 11581, 20617, 11578, 402927, 5246, 1719, 20230, 6554, 12323]);

/**
 * Rates a scored fight from its parts, so stored fights follow a change here without being read again. Abilities count
 * by the damage they are worth at this fight's length and number of targets, Overpower by the dodges the player got.
 * limit is how much of the APL's pace this boss allows (see core/trends.js), 1 for all of it.
 */
export function rate(s, apl, limit = 1) {
  const worth = aplAt(apl, 'bis', s.dur, s.targets).worth; let got = 0, max = 0;
  for (const [k, p] of Object.entries(s.parts)) {
    const cap = k === 'op' ? 1 : limit;
    p.ratio = Math.min(1, p.you / (p.apl * cap));
    let w = worth[k] ?? PER_CAST[k] * p.apl;
    if (k === 'op') w = (p.good != null ? opWorth(s.targets) * p.good : 60 * PER_CAST.op * p.windows) / s.dur;
    if (k === 'ham' && s.targets > 1) w *= Math.max(0, 2 - s.targets);
    got += w * p.ratio; max += w; p.dps = Math.round(w * (1 - p.ratio));
  }
  s.score = max ? Math.round(100 * got / max) : null; s.limit = limit;
  return s;
}

/** DPS lost to rage thrown away in stance swaps, over what v5 loses itself. */
export const swapCost = s => s.stance.lostMin == null ? null : { dps: s.stance.lostMin / 60 * rageWorth(s.targets), over: Math.max(0, s.stance.lostMin - APL_LOST) / 60 * rageWorth(s.targets) };

/** Plain-language things to fix, biggest first. */
export function advice(s) {
  const out = [];
  if (s.death) out.push({ k: 'dead', dps: 999, t: `Died at ${mmss(s.death)} of ${mmss(s.dur)}`, d: 'Everything after this is lost damage. Fix this first.' });
  if (s.uptime < 92) out.push({ k: 'range', dps: Math.round(s.dps * (95 - s.uptime) / 100), t: `On target ${s.uptime}% of the fight`, d: 'Time out of melee costs more than any rotation mistake. Some of it may be the boss.' });
  const why = {
    bt: 'Press it as soon as it is ready. If rage is the reason, queue fewer Heroic Strikes when it is about to come up.',
    ww: 'Use it on cooldown, during Execute too.',
    dump: s.targets > 1.5 ? 'With 2+ targets, queue Cleave from 25 rage.' : 'Queue Heroic Strike from 35 rage.',
    ex: 'Press Execute at once in the last 20%. Do not pool rage.',
    op: s.parts.op?.good != null ? `You used ${s.parts.op.hit} of the ${s.parts.op.good} dodges worth a swap. Swap at ${s.stance.limit} rage or less here, or spend the rest first.` : `You used ${s.parts.op?.you}% of the dodges you got.`,
    ham: 'Use it in empty globals while Bloodthirst and Whirlwind are both on cooldown. It procs Windfury.',
    ss: 'Use it while both main cooldowns are away, at 35 rage or less.',
    rs: 'Press it before Hamstring when both main cooldowns are away.',
  };
  for (const [k, p] of Object.entries(s.parts)) if (p.dps >= 2 && p.ratio < 0.93)
    out.push({ k, dps: p.dps, t: `More ${LABEL[k]}`, d: why[k] });
  if (s.stance.visits >= 4 && s.stance.empty / s.stance.visits > 0.1) out.push({ k: 'battle', dps: 1, t: `${s.stance.empty} of ${s.stance.visits} Battle Stance trips used nothing`, d: 'Only swap when Overpower, Spearing Strike or Rend is ready to press.' });
  const cost = swapCost(s);
  if (cost?.over >= 3) { const w = s.stance.worst?.[0]; out.push({ k: 'zerk', dps: Math.round(cost.over), t: 'Less rage lost to swaps', d: `Swaps cost you ${s.stance.lost} rage. ${w ? `The worst was at ${mmss(w[0])}, with about ${w[1]} rage. ` : ''}You keep 25, so spend the rest before you swap.` }); }
  const dw = s.cds.dw;
  if (!dw.length) out.push({ k: 'dw', dps: 20, t: 'No Death Wish', d: 'Use it once per kill, timed to end with the boss.', kind: 'estimated' });
  else if (s.kill && s.dur - dw.at(-1) < 28) out.push({ k: 'dw', dps: 4, t: `Death Wish with ${s.dur - dw.at(-1)}s left`, d: 'It lasts 30s, so part of it was wasted. Aim for 35 to 40s left.', kind: 'estimated' });
  return out.sort((a, b) => b.dps - a.dps);
}
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export const median = a => { const b = a.filter(x => x != null).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
/** One row standing for a group of scored fights: the median of each number. */
export function middle(list) {
  if (!list.length) return null;
  const parts = {};
  for (const k of Object.keys(LABEL)) { const v = median(list.map(s => s.parts[k]?.you)); if (v != null) parts[k] = { you: r2(v) }; }
  return { dps: Math.round(median(list.map(s => s.dps))), score: Math.round(median(list.map(s => s.score))), dur: Math.round(median(list.map(s => s.dur))), uptime: Math.round(median(list.map(s => s.uptime))), parts, stance: { perMin: r1(median(list.map(s => s.stance.perMin))) }, dwLeft: median(list.map(s => s.cds.dw.length ? s.dur - s.cds.dw.at(-1) : null)) };
}
