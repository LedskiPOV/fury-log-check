// Scores one fury warrior's fight against the APL benchmark in data/apl.json.
// Input is a "normalized fight", the same shape whether it came from the Warcraft Logs API or a combat log file:
//   { boss, name, player, dur, kill, casts: [{t, id, rage|null}], hits: [{t, id, type, amt, tgt}], death|null }
// t and dur are milliseconds from the pull. type is hit, crit, glance, block, miss, dodge, parry or immune.
export const SCORE_VERSION = 1;

export const SPELL = {
  bt: [23894], ww: [1680], hs: [11567], cl: [20569], ex: [20662], op: [11585], ss: [1310222], rend: [11574],
  ham: [7373], rs: [1329555], sun: [11597], dw: [12328], reck: [1719], rage: [17528], sap: [13241],
};
export const WW_DAMAGE = [1680, 462891];
const BATTLE = 2457, BERSERKER = 2458, DEFENSIVE = 71;
const BATTLE_ONLY = [11585, 1310222, 11574];
// Abilities that show the player is in reach of a target. Bleeds, sappers and item procs do not.
const MELEE = new Set([1, 11567, 20569, 23894, 1680, 462891, 20647, 11585, 7373, 1310222, 11597]);

// DPS that one more cast per minute is worth. "measured" ones come from removing the ability from the APL in WoWSims
// on Led Ski's gear. The others are the ability's sim damage less a rough share for what the cast replaces.
export const VALUE = {
  op: [6.2, 'measured'], ham: [3.1, 'measured'], ss: [2.3, 'measured'],
  bt: [11, 'estimated'], ww: [12, 'estimated'], ex: [14, 'estimated'], dump: [7, 'estimated'], rs: [2, 'estimated'],
};
// How much each part counts in the 0-100 rating. Follows VALUE x the APL's casts per minute, rounded.
const WEIGHT = { bt: 22, ww: 20, dump: 20, ex: 14, op: 12, ham: 7, ss: 3, rs: 2 };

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
  return { dps: at(r => r.dps), bt: cpm('bt'), ww: cpm('ww'), dump: cpm('hs') + cpm('cl'), ex: cpm('ex'), op: cpm('op'), ss: cpm('ss'), ham: cpm('ham'), rs: cpm('rs') };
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

  // One Overpower window per dodge, not counting dodges in the same 5 s.
  let windows = 0, w = -1e9;
  for (const h of hits) if (h.type === 'dodge' && h.t < xs && h.t - w > 5000) { windows++; w = h.t; }

  const st = casts.filter(c => [BATTLE, BERSERKER, DEFENSIVE].includes(c.id));
  let visits = 0, empty = 0, full = 0, lost = 0, rageSeen = 0;
  st.forEach((c, i) => {
    if (c.rage != null) { rageSeen++; lost += Math.max(0, c.rage - 25); }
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
  if (windows) parts.op = { you: Math.min(100, Math.round(100 * of('op').filter(c => c.t < xs).length / windows)), apl: 100, unit: '% of dodges', n: n('op'), windows };
  // The APL casts its Executes in the last 20% of the fight.
  if (exSec >= 6) parts.ex = { you: r2(exIn / exSec * 60), apl: r2(ref.ex * 5), unit: 'per min in Execute', n: exIn };

  let got = 0, max = 0;
  for (const [k, p] of Object.entries(parts)) {
    p.ratio = Math.min(1, p.you / p.apl);
    got += WEIGHT[k] * p.ratio; max += WEIGHT[k];
    const missing = k === 'op' ? windows * (1 - p.ratio) / (end / 60000) : k === 'ex' ? Math.max(0, p.apl - p.you) * exSec / (end / 1000) : Math.max(0, p.apl - p.you);
    p.dps = Math.round(missing * VALUE[k][0]);
  }

  const total = hits.filter(h => h.t <= f.dur).reduce((a, h) => a + (h.amt || 0), 0);
  const sec = t => Math.round(t / 1000);
  return {
    v: SCORE_VERSION, boss: f.boss, name: f.name, player: f.player, kill: f.kill, link: f.link || null, dur: sec(f.dur),
    dps: Math.round(total / (f.dur / 1000)), aplDps: Math.round(ref.dps), score: max ? Math.round(100 * got / max) : null,
    targets: r1(targets), uptime: Math.round(100 * (1 - off / end)), death: f.death ? sec(f.death) : null, execAt: xs < end ? sec(xs) : null,
    parts, sunder: n('sun'), sapper: n('sap'),
    stance: { perMin: r1(st.length / onMin), visits, empty, full, lost: rageSeen > st.length / 2 ? Math.round(lost / onMin) : null },
    cds: { dw: of('dw').map(c => sec(c.t)), reck: of('reck').map(c => sec(c.t)), rage: of('rage').map(c => sec(c.t)) },
  };
}

/** Plain-language things to fix, biggest first. */
export function advice(s) {
  const out = [];
  if (s.death) out.push({ dps: 999, t: `Died at ${mmss(s.death)} of ${mmss(s.dur)}`, d: 'Everything after this is lost damage. Fix this first.' });
  if (s.uptime < 92) out.push({ dps: Math.round(s.dps * (95 - s.uptime) / 100), t: `On target ${s.uptime}% of the fight`, d: 'Time out of melee costs more than any rotation mistake. Some of it may be the boss.' });
  const why = {
    bt: 'Press it as soon as it is ready. If rage is the reason, queue fewer Heroic Strikes when it is about to come up.',
    ww: 'Use it on cooldown, during Execute too.',
    dump: s.targets > 1.5 ? 'With 2+ targets, queue Cleave from 25 rage.' : 'Queue Heroic Strike from 35 rage.',
    ex: 'Press Execute at once in the last 20%. Do not pool rage.',
    op: 'Swap for a dodge at 35 rage or less.',
    ham: 'Use it in empty globals while Bloodthirst and Whirlwind are both on cooldown. It procs Windfury.',
    ss: 'Use it while both main cooldowns are away, at 35 rage or less.',
    rs: 'Press it before Hamstring when both main cooldowns are away.',
  };
  for (const [k, p] of Object.entries(s.parts)) if (p.dps >= 2 && p.ratio < 0.93)
    out.push({ dps: p.dps, t: k === 'op' ? `Overpower on ${p.you}% of dodges` : `${LABEL[k]}: ${p.you} ${p.unit}, APL ${p.apl}`, d: why[k], kind: VALUE[k][1] });
  if (s.stance.visits >= 4 && s.stance.empty / s.stance.visits > 0.1) out.push({ dps: 1, t: `${s.stance.empty} of ${s.stance.visits} Battle Stance trips used nothing`, d: 'Only swap when Overpower, Spearing Strike or Rend is ready to press.' });
  const dw = s.cds.dw;
  if (!dw.length) out.push({ dps: 20, t: 'No Death Wish', d: 'Use it once per kill, timed to end with the boss.', kind: 'estimated' });
  else if (s.kill && s.dur - dw.at(-1) < 28) out.push({ dps: 4, t: `Death Wish with ${s.dur - dw.at(-1)}s left`, d: 'It lasts 30s, so part of it was wasted. Aim for 35 to 40s left.', kind: 'estimated' });
  return out.sort((a, b) => b.dps - a.dps);
}
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export const median = a => { const b = a.filter(x => x != null).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
/** One row standing for a group of scored fights: the median of each number. */
export function middle(list) {
  if (!list.length) return null;
  const parts = {};
  for (const k of Object.keys(WEIGHT)) { const v = median(list.map(s => s.parts[k]?.you)); if (v != null) parts[k] = { you: r2(v) }; }
  return { dps: Math.round(median(list.map(s => s.dps))), score: Math.round(median(list.map(s => s.score))), dur: Math.round(median(list.map(s => s.dur))), uptime: Math.round(median(list.map(s => s.uptime))), parts, stance: { perMin: r1(median(list.map(s => s.stance.perMin))) }, dwLeft: median(list.map(s => s.cds.dw.length ? s.dur - s.cds.dw.at(-1) : null)) };
}
