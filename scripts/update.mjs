// Daily job: the best fury warrior parses on each boss, scored against the APL. Top 10 first, then down to 100 as the hourly
// API limit allows. Only scores, gear and links are kept, never the log events. Needs WCL_CLIENT_ID and WCL_CLIENT_SECRET.
//   data/top.json    ten per boss, what the page lists
//   data/deep.json   ranks 11 to 100, only read by this job
//   data/trends.json what the page shows from all of them: boss limits, downtime, who beats the sim and how
import { readFile, writeFile } from 'node:fs/promises';
import { BOSSES } from '../core/bosses.js';
import { score, SCORE_VERSION } from '../core/score.js';
import { Wcl, HOST } from '../core/wcl.js';
import { packGear } from '../core/sim.js';
import { bossLimit, downtime, overperformers, habits } from '../core/trends.js';

const STEP = 10;
export async function update({ wcl, apl, old = null, deep = null, sim = null, depth = 100, until = Infinity, now = Date.now, log = console.log, pause = 100, sleep = ms => new Promise(z => setTimeout(z, ms)) }) {
  const at = new Date(now()).toISOString(), known = new Map(), reports = new Map(), lists = new Map(), got = new Map(), late = [];
  // A fight read before is not read again, if its numbers came from this version of the scoring.
  for (const src of [old, deep]) for (const b of Object.values(src?.bosses || {})) for (const p of b.top) if (p.s.v === SCORE_VERSION) known.set(p.key, p);
  let read = 0, reset = 3600, stop = false;
  // Runs one step, waiting for the hourly limit to reset when it is reached. False when there is no time left for that.
  const step = async fn => {
    for (;;) {
      if (stop || now() > until) { stop = true; return false; }
      try { await fn(); return true; } catch (e) {
        if (e.code !== 429) throw e;
        const wait = (reset + 30) * 1000; if (now() + wait > until) { stop = true; return false; }
        log(`Hourly limit reached after ${read} fights. Waiting ${Math.ceil(wait / 60000)} minutes.`); await sleep(wait);
      }
    }
  };
  const room = async () => { const l = await wcl.limit(); reset = l.pointsResetIn; if (l.pointsSpentThisHour > l.limitPerHour * .92) throw Object.assign(new Error('hourly limit nearly used'), { code: 429 }); return l; };
  // APL v5 in this player's gear, for the same length and targets. Kept until the APL changes.
  const against = e => {
    const reck = !!e.s.habit?.reck; if (!sim || !e.gear || (e.sim?.apl === apl.version && !!e.sim.reck === reck)) return;
    try { const r = sim.run(e.gear, e.s.dur, e.s.targets, reck); e.sim = { ...(r || { dps: null }), apl: apl.version, reck }; e.weapons = [sim.name(e.gear[14][0]), sim.name(e.gear[15][0])]; } catch (x) { log(`  no sim for ${e.player}: ${x.message}`); }
  };
  for (const b of BOSSES) {
    try { if (!await step(async () => { await room(); lists.set(b.id, (await wcl.top(b.id)).slice(0, depth)); })) break; } catch (e) { if (e.code === 401) throw e; log(`${b.name}: ${e.message}`); }
    got.set(b.id, []);
  }
  const fromWcl = async (r, base) => {
    if (!reports.has(r.report.code)) reports.set(r.report.code, await wcl.report(r.report.code));
    const rep = reports.get(r.report.code), f = rep.fights.find(x => x.id === r.report.fightID), same = rep.warriors.filter(w => w.name === r.name), a = same.find(w => w.server === r.server?.name) || same[0];
    if (!f || !a) return null;
    const fight = await wcl.fight(rep.code, f, a), s = score(fight, apl);
    s.dps = Math.round(r.amount); // the ranked number, which counts pets
    return { ...base, s, gear: fight.gear && packGear(fight.gear) };
  };
  for (let from = 0; from < depth && !stop; from += STEP) {
    for (const b of BOSSES) {
      const list = lists.get(b.id); if (!list) continue;
      // The first round goes on past rank 10 when a log cannot be read, so every boss lists ten.
      for (let i = from; i < list.length && (from ? i < from + STEP : got.get(b.id).length < STEP && i < STEP * 2); i++) {
        const r = list[i], key = `${r.report.code}.${r.report.fightID}.${r.name}.${r.server?.name}`; if (got.get(b.id).some(e => e.key === key)) continue;
        const base = { key, rank: i + 1, player: r.name, server: r.server?.name || '', region: r.server?.region || '', date: r.startTime || null };
        let e = known.has(key) ? { ...known.get(key), ...base } : null;
        // A kill scored before rage lost to swaps was read is read again when there is time, and kept as it was until then.
        const was = e; if (e && !('lostMin' in e.s.stance)) e = null;
        if (!e) {
          try {
            if (!await step(async () => { if (read % 5 === 0) await room(); e = await fromWcl(r, base); })) { if (was && !got.get(b.id).some(x => x.key === key)) got.get(b.id).push(was); break; }
            read++; await sleep(pause);
          } catch (x) { if (x.code === 401) throw x; log(`  skipped ${r.name}: ${x.message}`); if (!was) continue; e = was; }
        }
        if (e) { against(e); got.get(b.id).push(e); }
      }
      if (stop) break;
    }
    if (!from) for (const b of BOSSES) log(`${b.name}: ${got.get(b.id)?.length || 0}, simmed ${got.get(b.id)?.filter(e => e.sim?.dps).length || 0}`);
  }
  const top = { updated: at, apl: apl.version, v: SCORE_VERSION, bosses: {}, late }, rest = { bosses: {} }, whole = {};
  for (const b of BOSSES) {
    const g = (got.get(b.id) || []).sort((x, y) => x.rank - y.rank), was = old?.bosses?.[b.id];
    // What this run had no time for keeps its last known numbers.
    const seen = new Set(g.map(e => e.key)), left = (lists.get(b.id) || []).map((r, i) => [known.get(`${r.report.code}.${r.report.fightID}.${r.name}.${r.server?.name}`), i + 1]).filter(([e]) => e && !seen.has(e.key)).map(([e, rank]) => ({ ...e, rank }));
    const all = [...g, ...left].sort((x, y) => x.rank - y.rank);
    if (g.length >= Math.min(STEP, lists.get(b.id)?.length ?? STEP)) { top.bosses[b.id] = { name: b.name, at, top: all.slice(0, STEP).map((e, i) => ({ ...e, rank: g.length >= STEP ? i + 1 : e.rank })) }; rest.bosses[b.id] = { top: all.slice(STEP) }; } else { late.push(b.id); if (was) top.bosses[b.id] = was; if (deep?.bosses?.[b.id]) rest.bosses[b.id] = deep.bosses[b.id]; }
    whole[b.id] = { name: b.name, top: [...(top.bosses[b.id]?.top || []), ...(rest.bosses[b.id]?.top || [])] };
  }
  log(`Read ${read} new fights. Depth now: ${BOSSES.map(b => whole[b.id].top.length).join(' ')}`);
  return { top, deep: rest, trends: trends(whole, top, at) };
}
export function trends(whole, top, at) {
  const usable = Object.fromEntries(Object.entries(whole).map(([id, b]) => [id, { ...b, top: b.top.filter(p => p.s.v === SCORE_VERSION && !p.s.death) }]).filter(([, b]) => b.top.length));
  const over = overperformers(usable), short = o => ({ boss: o.boss, player: o.p.player, region: o.p.region, rank: o.p.rank, link: o.p.s.link, dps: o.p.s.dps, sim: o.p.sim.dps, vsSim: o.vsSim, over: o.over, score: o.p.s.score, weapons: o.p.weapons || null, s: { dur: o.p.s.dur, targets: o.p.s.targets, parts: Object.fromEntries(Object.entries(o.p.s.parts).map(([k, p]) => [k, { you: p.you, apl: p.apl }])), habit: o.p.s.habit, by: o.p.s.by, stance: o.p.s.stance, uptime: o.p.s.uptime } });
  // Someone who stands out on several bosses is a better lead than one lucky kill.
  const who = new Map(); for (const o of over) { const k = `${o.p.player}|${o.p.server}|${o.p.region}`; if (!who.has(k)) who.set(k, []); who.get(k).push(o); }
  // How far from chance an average is, in standard errors. Among a few dozen players the best one reaches 2 by luck alone.
  const spread = Math.sqrt(over.reduce((a, o) => a + o.over ** 2, 0) / (over.length || 1)) || 1;
  const steady = [...who].filter(([, l]) => l.length >= 3).map(([k, l]) => ({ player: k.split('|')[0], server: k.split('|')[1], region: k.split('|')[2], kills: l.length, over: Math.round(1000 * l.reduce((a, o) => a + o.over, 0) / l.length) / 1000, above: l.filter(o => o.over > 0).length })).map(p => ({ ...p, sure: Math.round(10 * p.over / (spread / Math.sqrt(p.kills))) / 10 })).filter(p => p.over > 0).sort((a, b) => b.over - a.over).slice(0, 10);
  return { at, fights: Object.values(usable).reduce((a, b) => a + b.top.length, 0), simmed: over.length, bosses: Object.fromEntries(Object.entries(usable).map(([id, b]) => { const ten = b.top.slice(0, STEP); return [id, { n: b.top.length, limit: bossLimit(ten), ...downtime(ten) }]; })), over: over.slice(0, 30).map(short), steady, habits: habits(over, usable) };
}

// Led Ski's gear, which v5 does about 1,054 DPS in.
const CHECK = [[12640, 2543], [19491, 0], [272741, 0], [272414, 7667], [252484, 1891], [12936, 1885], [15063, 2563], [272403, 0], [15062, 2543], [272716, 0], [12548, 0], [19325, 0], [11815, 0], [13965, 0], [22384, 1900], [871, 1900], [19107, 0]];
if (process.argv[1]?.endsWith('update.mjs')) {
  const { WCL_CLIENT_ID: id, WCL_CLIENT_SECRET: secret, SITE_URL } = process.env;
  const save = (n, d) => d && writeFile(new URL(`../data/${n}.json`, import.meta.url), JSON.stringify(d));
  const live = n => SITE_URL ? fetch(`${SITE_URL}data/${n}.json?${Date.now()}`).then(x => x.ok ? x.json() : null).catch(() => null) : null;
  const [old, deep, was] = await Promise.all(['top', 'deep', 'trends'].map(live));
  if (!id || !secret) {
    await save('top', old); await save('deep', deep); await save('trends', was); // publish again without losing anything
    console.log('No Warcraft Logs key set. The leaderboard was left as it is.'); process.exit(0);
  }
  const r = await fetch(`${HOST}/oauth/token`, { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') }, body: new URLSearchParams({ grant_type: 'client_credentials' }) });
  if (!r.ok) throw new Error(`Warcraft Logs refused the key (${r.status}).`);
  const apl = JSON.parse(await readFile(new URL('../data/apl.json', import.meta.url)));
  let sim = null;
  if (process.env.WASM_EXEC) try { sim = await (await import('./engine.mjs')).engine(process.env.WASM_EXEC, process.env.PROTOS);
    // A quick sim first: an engine that answers wrongly is worse than none.
    const t = sim.run(CHECK, 120, 1); if (!t || Math.abs(t.dps - 1054) > 60) throw new Error(`the test sim gave ${t?.dps}, not about 1054`); console.log(`WoWSims engine ready, test sim ${t.dps}.`); } catch (e) { sim = null; console.log(`No WoWSims engine this time: ${e.message}`); }
  const wcl = new Wcl((await r.json()).access_token), res = await update({ wcl, apl, old, deep, sim, until: Date.now() + Number(process.env.MAX_MINUTES || 330) * 60000 });
  if (!Object.keys(res.top.bosses).length) throw new Error('No boss could be read.');
  await save('top', res.top); await save('deep', res.deep); await save('trends', res.trends);
  // Tries the lookups that pinned players use, so a change at Warcraft Logs shows up in this log. Never stops the update.
  try {
    const one = Object.values(res.top.bosses)[0].top[0], p = await wcl.profile({ name: one.player, server: one.server, region: one.region });
    console.log(`Self-check, player: ${Object.keys(p.best).length} bosses, ${Object.values(p.best)[0]?.dps} DPS`);
    const rep = await wcl.report(one.s.link.split('/reports/')[1].split('?')[0]);
    if (rep.guild) { const g = await wcl.guildWarriors(rep.guild); console.log(`Self-check, guild: ${g.list.length} warriors`); } else console.log('Self-check, guild: that report has none');
  } catch (e) { console.log(`Self-check failed: ${e.message}`); }
  for (const o of res.trends.over.slice(0, 10)) console.log(`Above the rest: ${o.player}, boss ${o.boss}, rank ${o.rank}, ${o.dps} DPS, ${o.vsSim}x sim, ${Math.round(100 * o.over)}% over the boss's middle`);
  for (const h of res.trends.habits.slice(0, 8)) console.log(`Habit: ${h.label}, r ${h.r}, n ${h.n}, best quarter minus worst ${h.diff}`);
  process.exit(0); // the engine keeps Node open
}
