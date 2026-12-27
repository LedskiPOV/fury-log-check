// Daily job: the 10 best fury warrior parses on each boss, scored against the APL. Writes data/top.json.
// Only scores and links are written, never the log events. Needs WCL_CLIENT_ID and WCL_CLIENT_SECRET.
import { readFile, writeFile } from 'node:fs/promises';
import { BOSSES } from '../core/bosses.js';
import { score, SCORE_VERSION } from '../core/score.js';
import { Wcl, HOST } from '../core/wcl.js';

export async function update({ wcl, apl, old, log = console.log, pause = 250, sleep = ms => new Promise(z => setTimeout(z, ms)) }) {
  const out = { updated: new Date().toISOString(), apl: apl.version, v: SCORE_VERSION, bosses: {}, late: [] };
  const known = new Map();
  if (old?.v === SCORE_VERSION && old.apl === apl.version) for (const b of Object.values(old.bosses)) for (const p of b.top) known.set(p.key, p);
  let stop = false, waits = 2, reset = 3600;
  for (let i = 0; i < BOSSES.length; i++) {
    const b = BOSSES[i];
    const keep = old?.bosses?.[b.id];
    if (stop) { if (keep) out.bosses[b.id] = keep; out.late.push(b.id); continue; }
    try {
      const { list, limit } = await wcl.top(b.id), top = []; reset = limit.pointsResetIn;
      // Leave room in the hourly budget.
      if (limit.pointsSpentThisHour > limit.limitPerHour * 0.85) throw Object.assign(new Error('hourly budget nearly used'), { code: 429 });
      for (const r of list) {
        if (top.length === 10) break;
        const key = `${r.report.code}.${r.report.fightID}.${r.name}.${r.server?.name}`;
        const base = { key, rank: top.length + 1, player: r.name, server: r.server?.name || '', region: r.server?.region || '', date: r.startTime || null };
        if (known.has(key)) { top.push({ ...known.get(key), ...base }); continue; }
        try {
          const rep = await wcl.report(r.report.code), f = rep.fights.find(x => x.id === r.report.fightID);
          const same = rep.warriors.filter(w => w.name === r.name), a = same.find(w => w.server === r.server?.name) || same[0];
          if (!f || !a) continue;
          const s = score(await wcl.fight(rep.code, f, a), apl);
          s.dps = Math.round(r.amount); // the ranked number, which counts pets
          const done = { ...base, s }; top.push(done); known.set(key, done);
          await sleep(pause);
        } catch (e) { if (e.code) throw e; log(`  skipped ${r.name}: ${e.message}`); }
      }
      out.bosses[b.id] = { name: b.name, top, at: out.updated };
      log(`${b.name}: ${top.length}`);
    } catch (e) {
      if (e.code === 401) throw e;
      if (e.code === 429 && waits-- > 0) { log(`Hourly limit reached at ${b.name}. Waiting ${Math.ceil(reset / 60)} minutes.`); await sleep((reset + 30) * 1000); i--; continue; }
      log(`${b.name}: ${e.message}`); out.late.push(b.id); if (keep) out.bosses[b.id] = keep; if (e.code === 429) stop = true;
    }
  }
  return out;
}

if (process.argv[1]?.endsWith('update.mjs')) {
  const { WCL_CLIENT_ID: id, WCL_CLIENT_SECRET: secret, SITE_URL } = process.env;
  const file = new URL('../data/top.json', import.meta.url);
  const old = SITE_URL ? await fetch(`${SITE_URL}data/top.json`).then(x => x.ok ? x.json() : null).catch(() => null) : null;
  if (!id || !secret) {
    if (old) await writeFile(file, JSON.stringify(old)); // publish again without losing the current leaderboard
    console.log('No Warcraft Logs key set. The leaderboard was left as it is.'); process.exit(0);
  }
  const r = await fetch(`${HOST}/oauth/token`, { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') }, body: new URLSearchParams({ grant_type: 'client_credentials' }) });
  if (!r.ok) throw new Error(`Warcraft Logs refused the key (${r.status}).`);
  const apl = JSON.parse(await readFile(new URL('../data/apl.json', import.meta.url)));
  const wcl = new Wcl((await r.json()).access_token), res = await update({ wcl, apl, old });
  if (!Object.keys(res.bosses).length) throw new Error('No boss could be read.');
  await writeFile(file, JSON.stringify(res));
  // Tries the lookups that pinned players use, so a change at Warcraft Logs shows up in this log. Never stops the update.
  try {
    const one = Object.values(res.bosses)[0].top[0], p = await wcl.profile({ name: one.player, server: one.server, region: one.region });
    console.log(`Self-check, player: ${Object.keys(p.best).length} bosses, ${Object.values(p.best)[0]?.dps} DPS`);
    const rep = await wcl.report(one.s.link.split('/reports/')[1].split('?')[0]);
    if (rep.guild) { const g = await wcl.guildWarriors(rep.guild); console.log(`Self-check, guild: ${g.list.length} warriors`); } else console.log('Self-check, guild: that report has none');
  } catch (e) { console.log(`Self-check failed: ${e.message}`); }
}
