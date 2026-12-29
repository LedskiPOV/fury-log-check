// What stance swaps cost, and which dodges were worth an Overpower. Works on the same normalized fight as score.js,
// with rage (and cost) on casts and rage on hits where the log has them.
const BATTLE = 2457, STANCES = [2457, 2458, 71];
const COST = { 23894: 30, 1680: 25, 11567: 12, 20569: 20, 11585: 5, 7373: 10, 11574: 10, 1310222: -15 }, EXECUTE = 20662, OVERPOWER = 11585;
const WINDOW = 5000, FRESH = 2500, KEPT = [10, 15, 20, 25];
const lerp = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys.at(-1); };
const mid = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };

// From WoWSims with v5 on Led Ski's gear: Overpower swaps allowed only in one band of rage at a time, on 1, 2 and 4 targets.
/** Damage one point of rage is worth when a swap throws it away. */
export const rageWorth = targets => lerp([1, 2, 4], [15, 30, 30], targets);
/** Damage an Overpower adds when the swap for it costs no rage. */
export const opWorth = targets => lerp([1, 2, 4], [610, 600, 430], targets);
/** The most rage to swap for an Overpower at. Below it the swap still gains at least 200 damage. */
export const opLimit = targets => 25 + (opWorth(targets) - 200) / rageWorth(targets);
/** Rage v5 itself loses to swaps per minute, about the same on 1, 2 and 4 targets. */
export const APL_LOST = 37;

/**
 * The player's rage over time, from every event that carries it. Logs differ in two ways, so both are read from the fight:
 * whether a cast shows rage before or after its cost, and whether a white hit shows it before or after the rage it gives.
 */
export function rageLine(casts, hits) {
  const seen = casts.filter(c => c.rage != null && c.id === 23894).map(c => c.rage);
  // Bloodthirst cannot be cast below 30, so a lower number was taken after paying for it.
  const before = seen.length > 0 && !seen.some(r => r < 29);
  const line = [...casts.filter(c => c.rage != null && !STANCES.includes(c.id)).map(c => {
    const pay = c.cost ?? COST[c.id] ?? 0, r = c.id === EXECUTE ? 0 : before ? c.rage - pay : c.rage;
    // was: the rage just before this cast, unknown for an Execute seen after it spent everything.
    return { t: c.t, rage: Math.max(0, Math.min(100, r)), cast: true, was: before ? c.rage : c.id === EXECUTE ? null : c.rage + pay };
  }), ...hits.filter(h => h.rage != null).map(h => ({ t: h.t, rage: h.rage, swing: h.id === 1 && h.amt > 0 ? h.amt : 0, was: h.rage }))].sort((a, b) => a.t - b.t || (b.cast ? 1 : 0) - (a.cast ? 1 : 0));
  // A white hit followed by something else shows it: the rage has gone up only if the hit was logged before its rage came in.
  const gain = [], stops = casts.filter(c => STANCES.includes(c.id)).map(c => c.t);
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    if (a.swing && !b.swing && b.was != null && b.t > a.t && b.t - a.t < 900 && a.rage < 80 && !stops.some(t => t >= a.t && t <= b.t)) gain.push((b.was - a.rage) / a.swing);
  }
  const per = gain.length >= 5 ? Math.max(0, mid(gain)) : 0;
  const out = line.map(p => ({ t: p.t, rage: Math.min(100, p.rage + (p.swing || 0) * per) })); out.per = per; return out;
}

/** Every swap with the rage it threw away, and every dodge with whether an Overpower was worth the swap. */
export function swaps(casts, hits, until, targets) {
  const line = rageLine(casts, hits), at = t => { let r = null; for (const p of line) { if (p.t >= t) break; r = p; } return r && t - r.t <= FRESH ? r.rage : null; };
  const all = casts.filter(c => STANCES.includes(c.id)), top = Math.max(-1, ...all.map(c => c.rage ?? -1).filter(r => r <= 25.6)), kept = KEPT.find(k => Math.abs(k - top) <= .6) ?? null;
  let read = 0, lost = 0; const list = [];
  for (const c of all) {
    if (c.rage == null) continue;
    let from = null;
    if (c.rage > 25.6) from = c.rage; // this log shows the rage from before the swap
    else if (kept == null || c.rage < kept - .6) from = c.rage; // under the limit, so nothing was thrown away
    else from = Math.max(at(c.t) ?? NaN, c.rage);
    if (Number.isNaN(from)) continue;
    const gone = Math.max(0, from - (c.rage > 25.6 ? 25 : c.rage)); read++; lost += gone;
    list.push({ t: c.t, to: c.id, from, lost: gone });
  }
  const limit = opLimit(targets), form = t => { let s = null; for (const c of all) { if (c.t > t) break; s = c.id; } return s; };
  const ops = casts.filter(c => c.id === OVERPOWER), dodges = []; let last = -1e9;
  for (const h of hits) if (h.type === 'dodge' && h.t < until && h.t - last > WINDOW) {
    last = h.t;
    const used = ops.find(c => c.t >= h.t && c.t <= h.t + WINDOW + 300), swap = used && list.filter(s => s.to === BATTLE && s.t >= h.t - 200 && s.t <= used.t).at(-1);
    // Rage can be spent first, so what counts is the lowest it got while the Overpower was up.
    const low = Math.min(at(h.t) ?? Infinity, ...line.filter(p => p.t >= h.t && p.t <= h.t + WINDOW - 1000).map(p => p.rage));
    const rage = swap ? swap.from : low, free = form(h.t) === BATTLE || (used && !swap);
    dodges.push({ t: h.t, used: !!used, rage: Number.isFinite(rage) ? rage : null, worth: free || !Number.isFinite(rage) || rage <= limit });
  }
  return { read, all: all.length, lost, list, dodges, limit, how: [all.filter(c => c.rage != null && Math.abs(c.rage - 25) <= .6).length, all.filter(c => c.rage > 25.6).length, Math.round(line.per * 1e4) / 10] };
}
