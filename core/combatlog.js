// Reads WoWCombatLog.txt in the browser. Nothing is uploaded. Files run to hundreds of MB, so lines are streamed and
// only boss fights of players who cast Bloodthirst are kept.
import { BOSS_BY_ID } from './bosses.js';
const BT = 23894;
const HIT = { MISS: 'miss', DODGE: 'dodge', PARRY: 'parry', IMMUNE: 'immune', BLOCK: 'block', ABSORB: 'hit', DEFLECT: 'miss', EVADE: 'miss', RESIST: 'miss' };

/** Splits a combat log line's fields. Quoted names may hold commas. */
export function fields(s) {
  if (!s.includes('"')) return s.split(',');
  const out = []; let cur = '', q = false;
  for (const ch of s) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out;
}
/** "12/26/2026 22:57:01.1234" or "12/26 22:57:01.123" (with an optional UTC offset) to ms. */
export function stamp(s) {
  const m = /^(\d+)\/(\d+)(?:\/(\d+))? (\d+):(\d+):(\d+)\.(\d+)/.exec(s);
  return m ? Date.UTC(m[3] || 2026, m[1] - 1, m[2], m[4], m[5], m[6], Number(m[7].slice(0, 3).padEnd(3, '0'))) : NaN;
}
const dec = s => /^-?\d+\.\d+$/.test(s), int = s => /^-?\d+$/.test(s);
/** The advanced block ends with x, y, map, facing, level. Its length differs between clients, so find that tail. */
export function advanced(f, from) {
  for (let i = from + 6; i < f.length - 4; i++)
    if (dec(f[i]) && dec(f[i + 1]) && int(f[i + 2]) && dec(f[i + 3]) && int(f[i + 4]))
      return { guid: f[from], power: f[i - 4], cur: Number(f[i - 3]), max: Number(f[i - 2]), next: i + 5 };
  return null;
}
// The log writes rage in tenths (max 1000).
const rageOf = (a, guid) => a && a.guid === guid && String(a.power).split('|')[0] === '1' ? (a.max >= 1000 ? a.cur / 10 : a.cur) : null;

export class LogReader {
  constructor(onFight) { this.onFight = onFight; this.enc = null; this.lines = 0; this.advancedSeen = false; }
  line(l) {
    this.lines++;
    const i = l.indexOf('  '); if (i < 0) return;
    const ev = l.slice(i + 2, l.indexOf(',', i));
    if (ev === 'ENCOUNTER_START') {
      const f = fields(l.slice(i + 2).trim());
      this.enc = { boss: Number(f[1]), name: f[2], start: stamp(l), players: new Map() };
      return;
    }
    if (!this.enc) return;
    if (ev === 'ENCOUNTER_END') { const f = fields(l.slice(i + 2).trim()); this.close(stamp(l), f[5] === '1'); return; }
    if (ev === 'UNIT_DIED') { const f = fields(l.slice(i + 2).trim()), p = this.enc.players.get(f[5]); if (p && p.death == null) p.death = stamp(l) - this.enc.start; return; }
    const spell = ev.startsWith('SPELL_'), swing = ev.startsWith('SWING_');
    if (!spell && !swing) return;
    const kind = ev === 'SPELL_CAST_SUCCESS' ? 'cast' : /^(SPELL|SPELL_PERIODIC|SWING)_DAMAGE$/.test(ev) ? 'dmg' : /^(SPELL|SWING)_MISSED$/.test(ev) ? 'miss' : null;
    if (!kind || l.indexOf('Player-', i) !== i + 2 + ev.length + 1) return;
    const f = fields(l.slice(i + 2).trim()), guid = f[1], t = stamp(l) - this.enc.start;
    let p = this.enc.players.get(guid);
    if (!p) this.enc.players.set(guid, p = { player: f[2].split('-')[0], casts: [], hits: [], bt: 0, death: null });
    const id = swing ? 1 : Number(f[9]), at = swing ? 9 : 12;
    if (kind === 'miss') { p.hits.push({ t, id, type: HIT[f[at]] || 'miss', amt: 0, tgt: f[5] }); return; }
    const a = advanced(f, at); if (a) this.advancedSeen = true;
    if (kind === 'cast') { if (id === BT) p.bt++; p.casts.push({ t, id, rage: rageOf(a, guid) }); return; }
    // amount, base amount, overkill, school, resisted, blocked, absorbed, critical, glancing. Older clients leave out the
    // base amount, which moves the flags one field down.
    const d = a ? a.next : at, amt = Number(f[d]) || 0, on = x => x === '1', flag = [f[d + 7], f[d + 8]];
    p.hits.push({ t, id, type: on(flag[0]) ? 'crit' : on(flag[1]) ? 'glance' : 'hit', amt, tgt: f[5], rage: rageOf(a, guid) });
  }
  close(end, kill) {
    const e = this.enc; this.enc = null;
    if (!BOSS_BY_ID.has(e.boss)) return;
    for (const p of e.players.values()) if (p.bt >= 2)
      this.onFight({ boss: e.boss, name: BOSS_BY_ID.get(e.boss).name, player: p.player, dur: end - e.start, kill, casts: p.casts, hits: p.hits, death: p.death != null && p.death < end - e.start - 1500 ? p.death : null, when: e.start });
  }
}
export async function readLog(file, onFight, onProgress = () => {}) {
  const rd = new LogReader(onFight), dec = new TextDecoder(), r = file.stream().getReader();
  let rest = '', done = 0;
  for (;;) {
    const { value, done: end } = await r.read(); if (end) break;
    done += value.length;
    const parts = (rest + dec.decode(value, { stream: true })).split('\n'); rest = parts.pop();
    for (const l of parts) rd.line(l);
    onProgress(done / file.size);
    await new Promise(z => setTimeout(z));
  }
  if (rest) rd.line(rest);
  return rd;
}
