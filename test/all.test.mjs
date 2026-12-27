import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { score, advice, aplAt, middle } from '../core/score.js';
import { LogReader, fields, stamp } from '../core/combatlog.js';
import { parseLink, parseCharacter, parseGuild, playerKey, Wcl } from '../core/wcl.js';
import { update } from '../scripts/update.mjs';
import { BOSSES } from '../core/bosses.js';
const apl = JSON.parse(readFileSync(new URL('../data/apl.json', import.meta.url)));

// A fight that presses each button at the APL's own rate, times k.
export function fake({ dur = 180, k = 1, op = 1, boss = 3337, player = 'Test Fury' } = {}) {
  const r = aplAt(apl, 'yours', dur, 1), casts = [], hits = [], D = dur * 1000;
  const every = (id, cpm, from = 0, to = D, dmg = id) => { const n = Math.round(cpm * k * (to - from) / 60000); for (let i = 0; i < n; i++) { const t = from + (i + .5) * (to - from) / n; casts.push({ t, id, rage: 30 }); hits.push({ t, id: dmg, type: 'hit', amt: 800, tgt: 'a' }); } };
  every(23894, r.bt); every(1680, r.ww); every(11567, r.dump); every(7373, r.ham); every(1310222, r.ss); every(1329555, r.rs);
  every(20662, r.ex * 5, D * .8, D, 20647);
  for (let t = 500; t < D; t += 1000) hits.push({ t, id: 1, type: 'hit', amt: 200, tgt: 'a' });
  for (let i = 0; i < 10; i++) { const t = 3000 + i * (D * .75 / 10); hits.push({ t, id: 1, type: 'dodge', amt: 0, tgt: 'a' }); if (i < 10 * op) { casts.push({ t: t + 300, id: 2457, rage: 45 }, { t: t + 500, id: 11585, rage: 25 }, { t: t + 2000, id: 2458, rage: 20 }); } }
  casts.push({ t: D - 38000, id: 12328, rage: 10 });
  return { boss, name: 'Bandalar, Summit Guardian', player, dur: D, kill: true, casts, hits, death: null };
}
test('playing at the APL rate rates about 100', () => { const s = score(fake(), apl); assert.ok(s.score >= 97, s.score); assert.equal(s.targets, 1); assert.equal(s.uptime, 100); assert.equal(s.parts.op.you, 100); assert.equal(advice(s).length, 0, JSON.stringify(advice(s))); });
test('half the presses rates about half, and says why', () => { const s = score(fake({ k: .5, op: .5 }), apl); assert.ok(s.score > 40 && s.score < 60, s.score); assert.ok(advice(s).some(a => a.t === 'More Overpower' && a.d.includes('50%'))); });
test('benchmarks are read between points', () => { assert.equal(aplAt(apl, 'yours', 180, 1).dps, 1037); assert.ok(Math.abs(aplAt(apl, 'yours', 150, 1).dps - 1045.45) < .1); assert.equal(aplAt(apl, 'yours', 900, 9).dps, 1549.6); });
test('links', () => { assert.deepEqual(parseLink('https://forever.warcraftlogs.com/reports/wxpDvN4XM7tkQWVF?fight=1&type=damage-done&source=13'), { code: 'wxpDvN4XM7tkQWVF', fight: '1', source: 13 }); assert.equal(parseLink('hello'), null); assert.equal(parseLink('https://forever.warcraftlogs.com/character/us/pvp/nova%20nova'), null); });

const P = 'Player-1-AA,"Led Ski-Realm",0x511,0x0', M = 'Creature-0-1-1-1-3337-00,"Bandalar, Summit Guardian",0xa48,0x0';
const adv = (rage, guid = 'Player-1-AA') => `${guid},0000000000000000,5000,6000,1500,0,4000,0,1,${rage},1000,0,123.45,-67.89,1234,1.2345,60`;
const at = ms => { const d = new Date(Date.UTC(2026, 11, 26, 23, 59, 50) + ms), p = (n, l = 2) => String(n).padStart(l, '0'); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/2026 ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)}1`; };
test('combat log: quotes, midnight, rage, crits, misses, pets left out', () => {
  assert.equal(fields('a,"b, c",d')[1], 'b, c'); assert.ok(stamp('12/27/2026 00:00:01.0001') > stamp('12/26/2026 23:59:59.0001'));
  const got = [], rd = new LogReader(f => got.push(f)), L = (t, s) => rd.line(`${at(t)}  ${s}\r`);
  L(0, 'ENCOUNTER_START,3337,"Bandalar, Summit Guardian",3,20,2791');
  for (let i = 0; i < 4; i++) L(1000 + i * 6000, `SPELL_CAST_SUCCESS,${P},${M},23894,"Bloodthirst",0x1,${adv(420)}`);
  L(1010, `SPELL_DAMAGE,${P},${M},23894,"Bloodthirst",0x1,${adv(120)},1500,1600,-1,1,0,0,0,1,nil,nil,nil`);
  L(2000, `SWING_DAMAGE,${P},${M},${adv(200)},150,240,-1,1,0,0,0,nil,1,nil,nil`);
  L(2500, `SWING_MISSED,${P},${M},DODGE,nil`);
  L(2600, `SPELL_DAMAGE,Pet-0-1,"Battle Chicken",0x1111,0x0,${M},1,"x",0x1,${adv(0)},999,999,-1,1,0,0,0,nil,nil,nil,nil`);
  L(60000, 'ENCOUNTER_END,3337,"Bandalar, Summit Guardian",3,20,1,60000');
  assert.equal(got.length, 1); const f = got[0];
  assert.deepEqual([f.player, f.dur, f.kill, f.casts.length, f.casts[0].rage], ['Led Ski', 60000, true, 4, 42]);
  assert.deepEqual(f.hits.map(h => [h.id, h.type, h.amt]), [[23894, 'crit', 1500], [1, 'glance', 150], [1, 'dodge', 0]]);
  assert.equal(score(f, apl).dps, 28);
});
// Stands in for the real API, answering in its documented shape.
function mock({ fail, spent = () => 5 } = {}) {
  let calls = 0; const f = fake();
  const fetcher = async (u, o) => { calls++; const { query: q, variables: v } = JSON.parse(o.body); let data;
    if (q.includes('characterRankings')) { if (fail === v.e) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'boom' }] }) }; data = { worldData: { encounter: { name: 'x', characterRankings: { rankings: Array.from({ length: 14 }, (_, i) => ({ name: 'P' + i, amount: 1500 - i + .4, startTime: 1, server: { name: 'PvP', region: 'US' }, report: i === 2 ? {} : { code: 'A'.repeat(15) + 'abcdefghijklmn'[i], fightID: 1 } })) } } }, rateLimitData: { limitPerHour: 3600, pointsSpentThisHour: spent(calls), pointsResetIn: 9 } }; }
    else if (q.includes('masterData')) data = { reportData: { report: { title: 't', fights: BOSSES.slice(0, 1).map(b => ({ id: 1, encounterID: b.id, name: b.name, kill: true, startTime: 1000, endTime: 181000, friendlyPlayers: [1] })), masterData: { actors: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, name: 'P' + i, server: 'PvP', subType: 'Warrior' })) } } } };
    else if (q.includes('dataType:Deaths')) data = { reportData: { report: { events: { data: [] } } } };
    else { const c = q.includes('dataType:Casts'), all = c ? f.casts.map(x => ({ timestamp: 1000 + x.t, type: 'cast', sourceID: v.s, abilityGameID: x.id, resourceActor: 1, classResources: [{ type: 1, amount: x.rage * 10, max: 1000 }] })) : f.hits.map(x => ({ timestamp: 1000 + x.t, type: 'damage', sourceID: v.s, targetID: 9, abilityGameID: x.id, hitType: x.type === 'dodge' ? 7 : 1, amount: x.amt }));
      const half = all.length >> 1, first = v.a === 1000; data = { reportData: { report: { events: { data: first ? all.slice(0, half) : all.slice(half), nextPageTimestamp: first ? 5000 : null } } } }; }
    return { ok: true, status: 200, json: async () => ({ data }) }; };
  return { wcl: new Wcl('x', 'client', fetcher), calls: () => calls };
}
test('daily job: ten per boss, skips hidden logs, reuses yesterday, keeps a boss that fails', async () => {
  const m = mock(), a = await update({ wcl: m.wcl, apl, old: null, log() {}, pause: 0 });
  assert.equal(Object.keys(a.bosses).length, BOSSES.length); const t = a.bosses[3337].top;
  assert.equal(t.length, 10); assert.deepEqual([t[2].player, t[2].rank, t[0].s.dps], ['P3', 3, 1500]); assert.ok(t[0].s.score >= 97);
  assert.ok(!JSON.stringify(a).includes('"casts"')); assert.ok(middle(t.map(x => x.s)).dps > 1400);
  const n = mock({ fail: 3338 }), b = await update({ wcl: n.wcl, apl, old: a, log() {}, pause: 0 });
  assert.equal(n.calls(), BOSSES.length); assert.deepEqual(b.late, [3338]); assert.equal(b.bosses[3338].top.length, 10);
});
test('daily job: waits for the hourly limit to reset, then finishes', async () => {
  let slept = 0; const m = mock({ spent: () => slept ? 5 : 3500 });
  const a = await update({ wcl: m.wcl, apl, old: null, log() {}, pause: 0, sleep: async ms => { if (ms > 1000) slept += ms; } });
  assert.ok(slept >= 9000); assert.deepEqual(a.late, []); assert.equal(Object.keys(a.bosses).length, BOSSES.length);
});
test('character and guild links', () => {
  assert.deepEqual(parseCharacter('https://forever.warcraftlogs.com/character/us/pvp/nova%20nova?zone=1'), { region: 'us', server: 'pvp', name: 'Nova Nova' });
  assert.deepEqual(parseGuild('https://forever.warcraftlogs.com/guild/id/12345'), { id: 12345 }); assert.deepEqual(parseGuild('https://forever.warcraftlogs.com/guild/eu/pvp/numen'), { region: 'eu', server: 'pvp', name: 'numen' });
  assert.equal(parseCharacter('https://forever.warcraftlogs.com/reports/wxpDvN4XM7tkQWVF'), null); assert.equal(playerKey({ region: 'US', server: "Zul'Gurub East", name: 'Nova Nova' }), 'us/zulgurub-east/nova nova');
});
