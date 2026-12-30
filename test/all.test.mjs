import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { score, advice, aplAt, middle, rate } from '../core/score.js';
import { swaps, rageLine, opLimit } from '../core/swaps.js';
import { LogReader, fields, stamp } from '../core/combatlog.js';
import { parseLink, parseCharacter, parseGuild, playerKey, Wcl } from '../core/wcl.js';
import { update } from '../scripts/update.mjs';
import { SimBook, packGear } from '../core/sim.js';
import { bossLimit, downtime, overperformers, habits } from '../core/trends.js';
import { BOSSES } from '../core/bosses.js';
const apl = JSON.parse(readFileSync(new URL('../data/apl.json', import.meta.url)));

// A fight that presses each button at the APL's own rate, times k.
export function fake({ dur = 180, k = 1, op = 1, boss = 3337, player = 'Test Fury' } = {}) {
  const r = aplAt(apl, 'yours', dur, 1), casts = [], hits = [], D = dur * 1000;
  const every = (id, cpm, from = 0, to = D, dmg = id) => { const n = Math.round(cpm * k * (to - from) / 60000); for (let i = 0; i < n; i++) { const t = from + (i + .5) * (to - from) / n; casts.push({ t, id, rage: 30 }); hits.push({ t, id: dmg, type: 'hit', amt: 800, tgt: 'a' }); } };
  every(23894, r.bt); every(1680, r.ww); every(11567, r.dump); every(7373, r.ham); every(1310222, r.ss); every(1329555, r.rs);
  every(20662, r.ex * 5, D * .8, D, 20647);
  for (let t = 500; t < D; t += 1000) hits.push({ t, id: 1, type: 'hit', amt: 200, tgt: 'a' });
  for (let i = 0; i < 10; i++) { const t = 3000 + i * (D * .75 / 10); hits.push({ t, id: 1, type: 'dodge', amt: 0, tgt: 'a' }); if (i < 10 * op) { casts.push({ t: t + 300, id: 2457, rage: 22 }, { t: t + 500, id: 11585, rage: 25 }, { t: t + 2000, id: 2458, rage: 20 }); } }
  casts.push({ t: D - 38000, id: 12328, rage: 10 });
  return { boss, name: 'Bandalar, Summit Guardian', player, dur: D, kill: true, casts, hits, death: null };
}
test('playing at the APL rate rates about 100', () => { const s = score(fake(), apl); assert.ok(s.score >= 97, s.score); assert.equal(s.targets, 1); assert.equal(s.uptime, 100); assert.equal(s.parts.op.you, 100); assert.equal(advice(s).length, 0, JSON.stringify(advice(s))); });
test('half the presses rates about half, and says why', () => { const s = score(fake({ k: .5, op: .5 }), apl); assert.ok(s.score > 40 && s.score < 60, s.score); assert.ok(advice(s).some(a => a.t === 'More Overpower' && a.d.includes('5 of the 10'))); });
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
function mock({ fail, spent = () => 5, many = 14 } = {}) {
  let calls = 0; const f = fake();
  const fetcher = async (u, o) => { calls++; const { query: q, variables: v } = JSON.parse(o.body); let data;
    if (q.includes('characterRankings')) { if (fail === v.e) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'boom' }] }) }; data = { worldData: { encounter: { name: 'x', characterRankings: { rankings: Array.from({ length: many }, (_, i) => ({ name: 'P' + i, amount: 1500 - i + .4, startTime: 1, server: { name: 'PvP', region: 'US' }, report: i === 2 ? {} : { code: 'A'.repeat(12) + String(v.e) .slice(-2) + String(i).padStart(2, '0'), fightID: 1 } })) } } } }; }
    else if (q.includes('rateLimitData')) data = { rateLimitData: { limitPerHour: 3600, pointsSpentThisHour: spent(calls), pointsResetIn: 9 } };
    else if (q.includes('masterData')) data = { reportData: { report: { title: 't', fights: BOSSES.slice(0, 1).map(b => ({ id: 1, encounterID: b.id, name: b.name, kill: true, startTime: 1000, endTime: 181000, friendlyPlayers: [1] })), masterData: { actors: Array.from({ length: many }, (_, i) => ({ id: i + 1, name: 'P' + i, server: 'PvP', subType: 'Warrior' })) } } } };
    else { const page = l => { const half = l.length >> 1, first = v.a === 1000; return { data: first ? l.slice(0, half) : l.slice(half), nextPageTimestamp: first ? 5000 : null }; };
      const casts = f.casts.map(x => ({ timestamp: 1000 + x.t, type: 'cast', sourceID: v.s, abilityGameID: x.id, resourceActor: 1, classResources: [{ type: 1, amount: x.rage * 10, max: 1000 }] })), dmg = f.hits.map(x => ({ timestamp: 1000 + x.t, type: 'damage', sourceID: v.s, targetID: 9, abilityGameID: x.id, hitType: x.type === 'dodge' ? 7 : 1, amount: x.amt }));
      const gear = Array.from({ length: 18 }, (_, i) => ({ id: 100 + i, permanentEnchant: i === 15 ? 1900 : undefined }));
      data = { reportData: { report: q.includes('casts:events') ? { casts: page(casts), dmg: page(dmg), deaths: { data: [] }, info: { data: [{ type: 'combatantinfo', gear }] } } : { events: page(q.includes('dataType:Casts') ? casts : dmg) } } }; }
    return { ok: true, status: 200, json: async () => ({ data }) }; };
  return { wcl: new Wcl('x', 'client', fetcher), calls: () => calls };
}
const go = (m, o = {}) => update({ wcl: m.wcl, apl, log() {}, pause: 0, sleep: async () => {}, depth: 10, ...o });
test('daily job: ten per boss, skips hidden logs, reuses the last run, keeps a boss that fails', async () => {
  const m = mock(), a = (await go(m)).top; assert.equal(Object.keys(a.bosses).length, BOSSES.length); const t = a.bosses[3337].top;
  assert.deepEqual([t[2].player, t[0].s.dps], ['P3', 1500]); assert.ok(t[0].s.score >= 97); assert.ok(!JSON.stringify(a).includes('"casts"')); assert.ok(middle(t.map(x => x.s)).dps > 1400);
  const n = mock({ fail: 3338 }), b = (await go(n, { old: a })).top; assert.ok(n.calls() <= BOSSES.length * 2 + 1); assert.deepEqual(b.late, [3338]); assert.equal(b.bosses[3338].top.length, t.length);
});
test('daily job: waits for the hourly limit, and stops in time when it cannot', async () => {
  let clock = 0; const m = mock({ spent: () => clock > 5000 ? 5 : 3500 }), sleep = async ms => { clock += ms; };
  const a = await go(m, { sleep, now: () => clock }); assert.ok(clock >= 9000); assert.deepEqual(a.top.late, []);
  clock = 0; const b = await go(mock({ spent: () => 3500 }), { old: a.top, sleep, now: () => clock, until: 1000 }); assert.equal(b.top.late.length, BOSSES.length); assert.equal(b.top.bosses[3337].top.length, a.top.bosses[3337].top.length);
});
test('daily job: goes deeper over several runs without losing what it had', async () => {
  const one = await go(mock({ many: 40 }), { depth: 40, until: 1e9, now: (() => { let n = 0; return () => n++ > 700 ? 2e9 : 0; })() }), d1 = one.deep.bosses[3337].top.length; assert.equal(one.top.bosses[3337].top.length, 10); assert.ok(d1 >= 0);
  const m = mock({ many: 40 }), two = await go(m, { depth: 40, old: one.top, deep: one.deep }); assert.equal(two.top.bosses[3337].top.length + two.deep.bosses[3337].top.length, 39); assert.ok(two.trends.fights >= 39 * BOSSES.length); assert.ok(!two.trends.over.length);
  const k = mock({ many: 40 }); await go(k, { depth: 40, old: two.top, deep: two.deep }); assert.ok(k.calls() <= BOSSES.length * 2 + 1, k.calls());
});
test('character and guild links', () => {
  assert.deepEqual(parseCharacter('https://forever.warcraftlogs.com/character/us/pvp/nova%20nova?zone=1'), { region: 'us', server: 'pvp', name: 'Nova Nova' });
  assert.deepEqual(parseGuild('https://forever.warcraftlogs.com/guild/id/12345'), { id: 12345 }); assert.deepEqual(parseGuild('https://forever.warcraftlogs.com/guild/eu/pvp/numen'), { region: 'eu', server: 'pvp', name: 'numen' });
  assert.equal(parseCharacter('https://forever.warcraftlogs.com/reports/wxpDvN4XM7tkQWVF'), null); assert.equal(playerKey({ region: 'US', server: "Zul'Gurub East", name: 'Nova Nova' }), 'us/zulgurub-east/nova nova');
});
test('daily job: sims each player once, and again when the APL changes', async () => {
  let runs = 0; const sim = { name: id => 'item ' + id, run(gear, sec, n, reck) { runs++; assert.equal(reck, false); assert.equal(gear[14][0], 115); assert.equal(gear[14][1], 1900); assert.equal(gear[3][0], 114); assert.deepEqual([sec, n], [180, 1]); return { dps: 1000, unknown: 0 }; } };
  const a = await go(mock(), { sim }), was = runs; assert.ok(was > 0); assert.deepEqual(a.top.bosses[3337].top[0].weapons, ['item 115', 'item 116']);
  assert.ok(a.trends.over.length); assert.equal(a.trends.over[0].sim, 1000); assert.ok(a.trends.bosses[3337].limit > .9);
  await go(mock(), { old: a.top, sim }); assert.equal(runs, was); await go(mock(), { old: a.top, sim, apl: { ...apl, version: 'v6' } }); assert.ok(runs > was);
});
test('sim request: slots, enchants, two-handers refused', () => {
  const db = { items: [{ id: 115, name: 'MH', handType: 2, weaponSpeed: 2.6, icon: 'x', sources: [] }, { id: 116, name: 'OH', handType: 3, weaponSpeed: 2.6 }, { id: 9, handType: 4, weaponSpeed: 3.6 }], enchants: [{ effectId: 1900, name: 'Crusader', icon: 'y' }], consumables: [{ id: 13452 }, { id: 5 }], spellEffects: [], itemEffectRandPropPoints: [] };
  const book = new SimBook(JSON.parse(readFileSync(new URL('../data/sim-base.json', import.meta.url))), db), gear = packGear(Array.from({ length: 18 }, (_, i) => ({ id: 100 + i, permanentEnchant: i === 15 ? 1900 : 0 })));
  const q = book.request(gear, 99, 2), p = q.request.raid.parties[0].players[0]; assert.equal(q.request.encounter.targets.length, 2); assert.equal(q.unknown, 15); assert.deepEqual(p.equipment.items[14], { id: 115, enchant: 1900 });
  assert.equal(p.database.items[0].icon, undefined); assert.deepEqual(p.database.consumables, [{ id: 13452 }]); assert.equal(p.rotation.type, 'TypeAPL'); gear[14] = [9, 0]; assert.equal(book.request(gear, 99, 2), null);
});
test('trends: boss limit, downtime, who beats the sim and what they do', () => {
  const top = Array.from({ length: 10 }, (_, i) => { const s = score(fake({ dur: 120, k: .6 + i * .005, op: 1 }), apl); s.quiet = [[30, 41]]; s.habit.rend = i; s.dps = 1000 + i * 20; return { player: 'P' + i, s, sim: { dps: 1000 } }; });
  const lim = bossLimit(top); assert.ok(lim > .6 && lim < .68, lim); assert.deepEqual(downtime(top).windows, [[30, 40]]);
  const before = rate(top[9].s, apl).score, after = rate(top[9].s, apl, lim).score; assert.ok(after > before + 15, `${before} ${after}`);
  const bosses = Object.fromEntries([1, 2, 3, 4, 5].map(i => [i, { top }])), o = overperformers(bosses); assert.equal(o[0].p.player, 'P9'); assert.ok(o[0].over > .07);
  const h = habits(o, bosses).find(x => x.k === 'rend'); assert.ok(h.r > .95 && h.solid && h.n === 50);
});
test('trends: hitting more targets is not held against anyone, and v5 gets Recklessness when the player used it', () => {
  const top = Array.from({ length: 10 }, (_, i) => { const s = score(fake({ dur: 120 }), apl); s.targets = 2 + i * .1; s.dps = Math.round(1000 * (1 - i * .02)); return { player: 'P' + i, s, sim: { dps: 1000 } }; });
  assert.ok(Math.max(...overperformers({ 1: { top } }).map(o => Math.abs(o.over))) < .005);
  const book = new SimBook(JSON.parse(readFileSync(new URL('../data/sim-base.json', import.meta.url))), { items: [{ id: 1, handType: 2, weaponSpeed: 2 }], enchants: [], consumables: [], spellEffects: [], itemEffectRandPropPoints: [] }), gear = Array.from({ length: 17 }, () => [1, 0]);
  const on = r => book.request(gear, 60, 1, 10, r).request.raid.parties[0].players[0].rotation.priorityList.find(x => x.action.groupReference?.groupName === 'Recklessness ON/OFF').hide; assert.equal(on(false), true); assert.equal(on(true), undefined); assert.equal(on(false), true);
});

test('rage lost to swaps: read from before the swap, whichever way the log shows costs and white hits', () => {
  // The true rage. Every reading is made from it, in one of four styles.
  const run = (pre, late) => { let rage = 30; const casts = [], hits = [], say = {}; let lost = 0, t = 0;
    const cast = (id, cost, left) => { t += 200; const was = rage; rage = left ?? rage - cost; casts.push({ t, id, rage: [2457, 2458].includes(id) || !pre ? rage : was }); };
    const swing = () => { t += 400; const amt = 400 + (t % 7) * 20, was = rage; rage = Math.min(100, rage + amt / 25); hits.push({ t, id: 1, type: 'hit', amt, tgt: 'a', rage: late ? was : rage }); };
    for (let i = 0; i < 12; i++) { swing(); swing(); cast(23894, 30); swing(); swing(); if (i % 3 === 0) { swing(); swing(); } hits.push({ t: t + 10, id: 1, type: 'dodge', amt: 0, tgt: 'a' }); lost += Math.max(0, rage - 25); cast(2457, 0, Math.min(25, rage)); cast(11585, 5); cast(2458, 0); t += 3500; }
    return { s: swaps(casts, hits, 1e9, 1), lost }; };
  for (const pre of [true, false]) for (const late of [true, false]) { const { s, lost } = run(pre, late); assert.ok(lost > 60); assert.ok(Math.abs(s.lost - lost) < lost * .12, `${pre} ${late}: ${s.lost} for ${lost}`); assert.equal(s.dodges.filter(d => d.used).length, 12); }
});
test('Overpower: dodges at high rage are not held against anyone, and less so on several targets', () => {
  assert.ok(opLimit(1) > 48 && opLimit(1) < 56 && opLimit(2) < 41 && opLimit(4) < 36);
  const hit = (t, rage, type = 'hit') => ({ t, id: 1, type, amt: type === 'hit' ? 300 : 0, tgt: 'a', rage }), zerk = { t: 0, id: 2458, rage: 10 };
  const one = (rage, n) => swaps([zerk], [hit(1000, rage), hit(1100, null, 'dodge'), hit(1500, rage), hit(3000, rage)], 1e9, n).dodges[0].worth;
  assert.deepEqual([one(30, 1), one(45, 1), one(80, 1), one(30, 2), one(45, 2)], [true, true, false, true, false]);
  assert.equal(swaps([zerk], [hit(1000, 80), hit(1100, null, 'dodge'), hit(3000, 30)], 1e9, 2).dodges[0].worth, true); // spent it first
  const none = swaps([{ t: 5, id: 2457, rage: null }], [hit(1100, null, 'dodge')], 1e9, 1); assert.equal(none.read, 0); assert.equal(none.dodges[0].worth, true);
  assert.equal(score(fake({ op: 0 }), apl).stance.lostMin, 0); // no swaps, so nothing lost
  const f = fake(); for (const c of f.casts) if (c.id === 2457) { f.hits.push({ t: c.t - 50, id: 2, type: 'hit', amt: 0, tgt: 'a', rage: 85 }); c.rage = 25; } const s = score(f, apl);
  assert.equal(s.stance.lost, 600); assert.ok(advice(s).some(a => a.t === 'Less rage lost to swaps')); assert.equal(s.stance.worst.length, 3); assert.equal(s.parts.op, undefined);
});
test('daily job: reads old kills again for the new numbers, and keeps them when there is no time', async () => {
  const a = await go(mock()), old = structuredClone(a.top); for (const b of Object.values(old.bosses)) for (const p of b.top) delete p.s.stance.lostMin;
  const b = await go(mock(), { old: structuredClone(old) }); assert.ok(Object.values(b.top.bosses).every(x => x.top.every(p => 'lostMin' in p.s.stance)));
  let n = 0; const c = await go(mock(), { old, until: 10, now: () => n++ > 40 ? 99 : 0 }); assert.equal(c.top.bosses[3337].top.length, a.top.bosses[3337].top.length);
});
