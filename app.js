import { BOSSES, BOSS_BY_ID } from './core/bosses.js';
import { score, advice, aplAt, middle, mmss, LABEL, SCORE_VERSION } from './core/score.js';
import { readLog } from './core/combatlog.js';
import { Wcl, parseLink, connect, finishConnect } from './core/wcl.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('furylog.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('furylog.' + k, JSON.stringify(v)); } catch {} } };
const say = t => { $('status').textContent = t; };
const load = async (f, d) => { try { const r = await fetch(f, { cache: 'no-cache' }); return r.ok ? await r.json() : d; } catch { return d; } };
const here = location.origin + location.pathname;

const [apl, top, config] = await Promise.all([load('data/apl.json'), load('data/top.json', { bosses: {} }), load('config.json', {})]);
// A set is one player in one log: { id, player, source, fights: [scored] }.
let sets = store.get('sets', []).filter(s => s.fights?.[0]?.v === SCORE_VERSION);
let cur = store.get('cur', null), boss = store.get('boss', BOSSES[0].id), versus = 'top';
let auth = null; try { auth = JSON.parse(sessionStorage.getItem('furylog.auth')); } catch {}
if (auth && auth.until < Date.now()) auth = null;

const set = () => sets.find(s => s.id === cur) || sets[0] || null;
// The best attempt on a boss: a kill before a wipe, then the higher DPS.
const best = (s, id) => (s?.fights || []).filter(f => f.boss === id).sort((a, b) => b.kill - a.kill || b.dps - a.dps)[0] || null;
const ten = id => top.bosses?.[id]?.top || [];

function addSet(player, source, fights, extra = {}) {
  if (!fights.length) return;
  const id = `${player}|${source}`;
  sets = [{ id, player, source, fights, ...extra }, ...sets.filter(s => s.id !== id)].slice(0, 12);
  cur = id; if (!best(set(), boss)) boss = fights[0].boss;
  versus = 'top'; store.set('sets', sets); store.set('cur', cur); draw();
}

function drawStrip() {
  const s = set();
  $('sets').innerHTML = sets.map(x => `<button class="chip" data-set="${esc(x.id)}" aria-pressed="${x === s}">${esc(x.player)}, ${esc(x.source)}</button><button class="x" data-drop="${esc(x.id)}" aria-label="Remove ${esc(x.player)}, ${esc(x.source)}">Remove</button>`).join('') || '<p class="soft">No log open yet. Pick a boss to see what APL v5 does on it.</p>';
  $('strip').innerHTML = [...new Set(BOSSES.map(b => b.raid))].map(r => `<h3>${esc(r)}</h3><div class="bosses">${BOSSES.filter(b => b.raid === r).map(b => {
    const f = best(s, b.id); return `<button class="boss" data-boss="${b.id}" aria-pressed="${b.id === boss}"><span>${esc(b.name)}</span><b>${f ? f.score ?? '–' : '–'}</b><small>${f ? `${f.dps} DPS${f.kill ? '' : '<br>wipe'}` : ''}</small>${f ? `<i style="width:${Number(f.score) || 0}%"></i>` : ''}</button>`; }).join('')}</div>`).join('');
}
const verdict = n => n >= 92 ? 'Close to the APL.' : n >= 82 ? 'Strong, with a few presses missing.' : n >= 70 ? 'Solid, with clear room to gain.' : n >= 55 ? 'A lot of damage is left in the rotation.' : 'Well below what the APL presses.';

function other(f) { // what the tan marks stand for
  const list = ten(boss);
  if (versus.startsWith('p:')) { const p = list.find(x => x.key === versus.slice(2)); if (p) return { name: p.player, s: p.s }; }
  if (versus.startsWith('s:')) { const x = sets.find(y => y.id === versus.slice(2)), b = best(x, boss); if (b && b !== f) return { name: x.player, s: b }; }
  const m = middle(list.map(x => x.s)); return m ? { name: 'Top 10 middle', s: m } : null;
}
function lanes(f) {
  const lane = (n, ts, len) => `<div class="lane"><span>${n}</span><div role="img" aria-label="${n}: ${ts.length ? ts.map(mmss).join(', ') : 'not used'}">${f.execAt != null ? `<span class="z" style="width:${100 * (1 - f.execAt / f.dur)}%"></span>` : ''}${ts.map(t => `<span class="c" style="left:${100 * t / f.dur}%;width:${100 * Math.min(len, f.dur - t) / f.dur}%"></span>`).join('')}</div></div>`;
  return `<div class="cd"><h3>Cooldowns over the fight</h3>${lane('Death Wish', f.cds.dw, 30)}${lane('Recklessness', f.cds.reck, 15)}${lane('Mighty Rage', f.cds.rage, 20)}<p class="soft">The lighter end is your Execute phase.</p></div>`;
}
function drawDetail() {
  const b = BOSS_BY_ID.get(boss), f = best(set(), boss);
  if (!f) {
    const r = aplAt(apl, 'yours', 150, 1), rows = [['bt', r.bt], ['ww', r.ww], ['dump', r.dump], ['ham', r.ham], ['op', r.op], ['rs', r.rs], ['ss', r.ss]], hi = Math.max(...rows.map(x => x[1]));
    $('detail').innerHTML = `<h2>${esc(b.name)}</h2><p class="soft" style="margin:8px 0 18px">${set() ? 'This log has no attempt on this boss.' : 'Open a log to rate your kill.'} APL v5 on one target in a 2:30 fight does about ${Math.round(r.dps)} DPS in Led Ski's gear, with these presses per minute.</p>${rows.map(([k, v]) => `<div class="m"><div><strong>${LABEL[k]}</strong><span>${v.toFixed(1)}</span></div><div class="bar"><i style="width:${100 * v / hi}%"></i></div></div>`).join('')}`;
    return;
  }
  const o = other(f), list = ten(boss), tips = advice(f), dw = f.cds.dw.at(-1);
  const opts = [['top', list.length ? 'Middle of the top 10' : 'Top 10 (not loaded yet)'], ...list.map(p => ['p:' + p.key, `${p.rank}. ${p.player}, ${p.s.dps} DPS`]), ...sets.filter(s => s !== set() && best(s, boss)).map(s => ['s:' + s.id, `${s.player}, ${s.source}`])];
  $('detail').innerHTML = `<div class="head"><div class="big">${f.score ?? '–'}</div><div><h2>${esc(b.name)}</h2><p>${verdict(f.score)}</p>
    <div class="facts"><span><b>${f.dps}</b> DPS</span><span><b>${mmss(f.dur)}</b> ${f.kill ? 'kill' : 'wipe'}</span><span><b>${f.uptime}%</b> on target</span><span><b>${f.targets}</b> targets on average</span>${o ? `<span>${esc(o.name)}: <b>${o.s.dps}</b> DPS, rating <b>${o.s.score}</b></span>` : ''}<span>APL v5 in Led Ski's gear: <b>${f.aplDps}</b> DPS</span>${f.link ? `<a href="${esc(f.link)}">Open on Warcraft Logs</a>` : ''}</div></div></div>
  <div class="cols"><div><div class="pickrow"><label for="versus">Compare with</label><select id="versus">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === versus ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    <div class="key"><span>${esc(f.player)}</span><span class="a">APL v5</span>${o ? `<span class="t">${esc(o.name)}</span>` : ''}</div>
    ${Object.entries(f.parts).map(([k, p]) => { const t = o?.s.parts?.[k]?.you, hi = Math.max(p.you, p.apl, t || 0) * 1.04, u = k === 'op' ? '%' : ''; return `<div class="m"><div><strong>${LABEL[k]}</strong><span>${p.you}${u} <span class="soft">${esc(p.unit.replace('% ', ''))} · APL ${p.apl}${u}${t != null ? ` · ${esc(o.name)} ${t}${u}` : ''}</span></span></div><div class="bar"><i style="width:${100 * p.you / hi}%"></i><u style="left:${100 * p.apl / hi}%"></u>${t != null ? `<u class="t" style="left:${100 * t / hi}%"></u>` : ''}</div></div>`; }).join('')}</div>
  <div><h3>Fix first</h3>${tips.length ? `<ol>${tips.slice(0, 6).map(t => `<li><b>${esc(t.t)}</b><em>${t.dps > 1 && t.dps < 900 ? `~${t.dps} DPS` : ''}</em><p>${esc(t.d)}</p></li>`).join('')}</ol>` : '<p class="soft" style="margin-top:10px">Nothing stands out. The rest is gear, buffs and kill speed.</p>'}
    <p class="soft" style="margin-top:14px">${f.stance.perMin} stance swaps a minute${f.stance.lost != null ? `, losing ${f.stance.lost} rage a minute` : ''}. ${f.stance.full} of ${f.stance.visits} Battle Stance trips used two or more abilities.${dw != null ? ` Last Death Wish with ${f.dur - dw}s left.` : ''}</p>${lanes(f)}</div></div>`;
}
function drawBoard() {
  const list = ten(boss), mine = best(set(), boss), b = BOSS_BY_ID.get(boss), per = (s, k) => s.parts[k] ? s.parts[k].you + (k === 'op' ? '%' : '') : '–', left = s => s.cds.dw.length ? s.dur - s.cds.dw.at(-1) + 's' : 'none';
  const row = (n, name, s, extra, me) => `<tr${me ? ' class="me"' : ''}><td>${n}</td><td>${name}</td><td>${s.dps}</td><td>${mmss(s.dur)}</td><td>${s.score}</td><td>${per(s, 'bt')}</td><td>${per(s, 'ww')}</td><td>${per(s, 'dump')}</td><td>${per(s, 'op')}</td><td>${per(s, 'ham')}</td><td>${s.stance.perMin}</td><td>${left(s)}</td><td>${extra}</td></tr>`;
  $('board').innerHTML = `<h2>Best fury parses on ${esc(b.name)}</h2>` + (list.length ? `<p class="soft" style="margin-top:6px">Updated ${new Date(top.bosses[boss].at || top.updated).toLocaleString()}. Refreshed once a day.</p><div class="scroll"><table><thead><tr><th>Rank</th><th>Player</th><th>DPS</th><th>Time</th><th>Rating</th><th>BT/min</th><th>WW/min</th><th>HS+Cl/min</th><th>Overpower</th><th>Ham/min</th><th>Swaps/min</th><th>DW left</th><th></th></tr></thead><tbody>${list.map(p => row(p.rank, `<a href="${esc(p.s.link)}">${esc(p.player)}</a> <span class="soft">${esc(p.region)}</span>`, p.s, mine ? `<button data-vs="${esc(p.key)}">Compare</button>` : '')).join('')}${mine ? row('You', esc(mine.player), mine, '', true) : ''}</tbody></table></div>`
    : '<div class="empty"><p>The top 10 is not loaded yet. It fills in after the first daily update from Warcraft Logs.</p></div>');
}
function draw() { drawStrip(); drawDetail(); drawBoard(); }

/* Links */
const connected = () => !!auth;
async function openLink(text, want) {
  const l = parseLink(text); if (!l) { say('That is not a report link. Open the report on Warcraft Logs and copy its address.'); return; }
  if (!config.clientId) { say('Links are not switched on for this copy of the page yet. Open your WoWCombatLog.txt instead.'); return; }
  if (!connected()) { sessionStorage.setItem('furylog.next', JSON.stringify([text, want])); say('Connect your Warcraft Logs account once to open links. It only reads logs.'); $('pick').innerHTML = '<button id="connect">Connect Warcraft Logs</button>'; $('connect').onclick = () => connect(config.clientId, here); return; }
  say('Reading the report…'); $('pick').innerHTML = '';
  const w = new Wcl(auth.token, 'user'), rep = await w.report(l.code);
  if (!rep.fights.length) { say('No Hyjal Summit or Barrow Deeps bosses in that report.'); return; }
  const pick = rep.warriors.find(a => a.id === l.source) || rep.warriors.find(a => a.name === want);
  const run = async a => {
    $('pick').innerHTML = ''; const inIt = rep.fights.filter(f => f.friendlyPlayers?.includes(a.id));
    // Every kill, the linked fight, and the longest wipe on a boss that never died.
    const use = inIt.filter(f => f.kill || String(f.id) === l.fight);
    for (const id of new Set(inIt.map(f => f.encounterID))) if (!use.some(f => f.encounterID === id)) use.push(inIt.filter(f => f.encounterID === id).sort((x, y) => (y.endTime - y.startTime) - (x.endTime - x.startTime))[0]);
    const out = []; let i = 0;
    for (const f of use) { say(`Reading ${f.name}, ${++i} of ${use.length}…`); out.push(score(await w.fight(l.code, f, a), apl)); }
    const real = out.filter(s => s.parts.bt?.you > 0);
    if (!real.length) { say(`${a.name} did not play fury in this report.`); return; }
    addSet(a.name, rep.title || l.code, real, { code: l.code }); say(`Rated ${real.length} fights for ${a.name}.`);
    history.replaceState(null, '', `${location.pathname}?report=${l.code}&player=${encodeURIComponent(a.name)}`);
    $('pick').innerHTML = '<button id="share">Copy a link to this</button>'; $('share').onclick = () => navigator.clipboard.writeText(location.href).then(() => say('Link copied.'), () => say(location.href));
  };
  if (pick) return run(pick);
  if (rep.warriors.length === 1) return run(rep.warriors[0]);
  if (!rep.warriors.length) { say('No warriors in that report.'); return; }
  say('Which warrior?'); $('pick').innerHTML = rep.warriors.map(a => `<button data-w="${a.id}">${esc(a.name)}</button>`).join('');
  $('pick').querySelectorAll('button').forEach(x => x.onclick = () => guard(() => run(rep.warriors.find(a => a.id === Number(x.dataset.w)))));
}
async function guard(fn) {
  $('go').disabled = true;
  try { await fn(); } catch (e) { if (e.code === 401) { auth = null; sessionStorage.removeItem('furylog.auth'); } say(e.message || 'Something went wrong.'); }
  $('go').disabled = false;
}
/* Files */
async function openFile(file) {
  const by = new Map(); $('pick').innerHTML = '';
  const rd = await readLog(file, f => {
    const day = new Date(f.when).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }), k = `${f.player}|${day}`;
    if (!by.has(k)) by.set(k, { player: f.player, day, fights: [] }); by.get(k).fights.push(score(f, apl));
  }, p => say(`Reading ${file.name}: ${Math.round(100 * p)}%`));
  const all = [...by.values()].filter(x => x.fights.length);
  if (!all.length) { say(rd.lines ? 'No fury warrior boss fights from Hyjal Summit or Barrow Deeps in that file.' : 'That file is empty.'); return; }
  const add = x => { addSet(x.player, x.day, x.fights); say(`Rated ${x.fights.length} attempts for ${x.player}.${rd.advancedSeen ? '' : ' Turn on Advanced Combat Logging in game to see rage too.'}`); };
  if (all.length === 1) return add(all[0]);
  say('Which player? You can open more than one and compare them.');
  $('pick').innerHTML = all.map((x, i) => `<button data-i="${i}">${esc(x.player)}, ${esc(x.day)}</button>`).join('');
  $('pick').querySelectorAll('button').forEach(x => x.onclick = () => add(all[x.dataset.i]));
}

$('form').addEventListener('submit', e => { e.preventDefault(); guard(() => openLink($('link').value)); });
$('file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) guard(() => openFile(f)); });
const zone = document.querySelector('.top');
for (const t of ['dragover', 'dragleave', 'drop']) addEventListener(t, e => { e.preventDefault(); zone.classList.toggle('over', t === 'dragover'); if (t === 'drop' && e.dataTransfer.files[0]) guard(() => openFile(e.dataTransfer.files[0])); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-boss],[data-set],[data-drop],[data-vs]'); if (!t) return; const d = t.dataset;
  if (d.boss) { boss = Number(d.boss); versus = 'top'; store.set('boss', boss); draw(); $('detail').scrollIntoView({ block: 'start' }); return; }
  if (d.set) { cur = d.set; versus = 'top'; store.set('cur', cur); }
  if (d.drop) { sets = sets.filter(s => s.id !== d.drop); store.set('sets', sets); }
  if (d.vs) { versus = 'p:' + d.vs; $('detail').scrollIntoView({ block: 'start' }); }
  draw();
});
document.addEventListener('change', e => { if (e.target.id === 'versus') { versus = e.target.value; drawDetail(); $('versus').focus(); } });

$('fine').textContent = `APL ${apl.version}, simmed in ${apl.engine} on ${apl.built}. DPS gains are rough. Log data belongs to Warcraft Logs and its players. Log files are read in your browser and never uploaded.`;
draw();
await guard(async () => {
  const a = config.clientId ? await finishConnect(config.clientId, here) : null;
  if (a) { auth = a; sessionStorage.setItem('furylog.auth', JSON.stringify(a)); }
  const q = new URLSearchParams(location.search), next = JSON.parse(sessionStorage.getItem('furylog.next') || 'null');
  if (auth && next) { sessionStorage.removeItem('furylog.next'); $('link').value = next[0]; await openLink(...next); }
  else if (parseLink(q.get('report') || '')) { $('link').value = `https://forever.warcraftlogs.com/reports/${q.get('report')}`; await openLink(q.get('report'), q.get('player')); }
});
