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

/* Pictures come from Wowhead and Warcraft Logs. If one fails to load, its letters stay visible. */
const ICON = { bt: ['spell_nature_bloodlust', 'BT'], ww: ['ability_whirlwind', 'WW'], dump: ['ability_rogue_ambush', 'HS'], ex: ['inv_sword_48', 'EX'], op: ['ability_meleedamage', 'OP'], ham: ['ability_shockwave', 'HA'], ss: ['inv_spear_01', 'SS'], rs: ['ability_warrior_bloodfrenzy', 'RS'],
  dw: ['spell_shadow_deathpact', 'DW'], reck: ['ability_criticalstrike', 'RE'], rage: ['inv_potion_125', 'MR'], battle: ['ability_warrior_offensivestance', 'BS'], zerk: ['ability_racial_avatar', 'ZS'], dead: ['ability_rogue_feigndeath', '!'], range: ['ability_rogue_sprint', 'GO'], fury: ['ability_warrior_innerrage', 'F'] };
const pic = (src, a, cls = '') => `<span class="ic ${cls}" aria-hidden="true">${a}<img src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
const icon = (k, cls) => pic(`https://wow.zamimg.com/images/wow/icons/large/${ICON[k][0]}.jpg`, ICON[k][1], cls);
const art = (id, kind) => `https://assets.rpglogs.com/img/warcraft/bosses/${Number(id)}-${kind}.jpg`;
document.addEventListener('error', e => { if (e.target.matches?.('.ic img')) e.target.remove(); }, true);
const tier = n => n == null ? 'none' : n >= 85 ? 'good' : n >= 70 ? 'mid' : 'low';
const partTier = p => p.ratio >= .9 ? 'good' : p.ratio >= .7 ? 'mid' : 'low';
const n1 = x => x == null ? '–' : x >= 10 ? Math.round(x) : Math.round(x * 10) / 10;

function drawStrip() {
  const s = set();
  $('sets').innerHTML = sets.map(x => `<div class="set"><button data-set="${esc(x.id)}" aria-pressed="${x === s}">${esc(x.player)}<br>${esc(x.source)}</button><button class="x" data-drop="${esc(x.id)}" aria-label="Remove ${esc(x.player)}, ${esc(x.source)}">Remove</button></div>`).join('');
  const keep = [...document.querySelectorAll('.bosses')].map(e => e.scrollLeft);
  $('strip').innerHTML = [...new Set(BOSSES.map(b => b.raid))].map(r => `<h3>${esc(r)}</h3><div class="bosses">${BOSSES.filter(b => b.raid === r).map(b => {
    const f = best(s, b.id), sub = f ? `${f.dps} DPS${f.kill ? '' : ', wipe'}` : ''; return `<button class="boss" data-boss="${b.id}" aria-pressed="${b.id === boss}">${pic(art(b.id, 'icon'), esc(b.name[0]))}<span class="n">${esc(b.name)}${sub ? `<small>${sub}</small>` : ''}</span>${f ? `<span class="pill ${tier(f.score)}">${f.score ?? '–'}</span>` : ''}</button>`; }).join('')}</div>`).join('');
  document.querySelectorAll('.bosses').forEach((e, i) => { e.scrollLeft = keep[i] || 0; });
}
const verdict = n => n == null ? 'Too short to rate' : n >= 92 ? 'Close to the APL' : n >= 85 ? 'Strong play' : n >= 70 ? 'Solid, with room to gain' : n >= 55 ? 'A lot of damage is left in the rotation' : 'Far below the APL';

function other() { // what the third column stands for
  const list = ten(boss), f = best(set(), boss);
  if (versus.startsWith('p:')) { const p = list.find(x => x.key === versus.slice(2)); if (p) return { name: p.player, s: p.s }; }
  if (versus.startsWith('s:')) { const x = sets.find(y => y.id === versus.slice(2)), b = best(x, boss); if (b && b !== f) return { name: x.player, s: b }; }
  const m = middle(list.map(x => x.s)); return m ? { name: 'Top 10', s: m } : null;
}
const ORDER = ['bt', 'ww', 'dump', 'ex', 'op', 'ham', 'ss', 'rs'];
const UNIT = { op: 'share of dodges used', ex: 'per minute in Execute' };
const hero = (b, inner, cls = '') => `<div class="card hero ${cls}"><div class="bg" style="background-image:url(${art(b.id, 'tile')})"></div><div class="hin">${inner}</div></div>`;
const head = (cols) => `<div class="ab h"><i></i><i></i><i class="bar" style="background:none"></i>${cols.map(c => `<span>${esc(c)}</span>`).join('')}</div>`;

function cooldowns(f) {
  const lane = (k, n, ts, len) => `<div class="lane">${icon(k, 's')}<span class="ln">${n}</span><div class="track" role="img" aria-label="${n}: ${ts.length ? ts.map(mmss).join(', ') : 'not used'}">${f.execAt != null ? `<span class="z" style="width:${100 * (1 - f.execAt / f.dur)}%"></span>` : ''}${ts.map(t => `<span class="c" style="left:${100 * t / f.dur}%;width:${100 * Math.min(len, f.dur - t) / f.dur}%">${mmss(t)}</span>`).join('')}</div></div>`;
  return `<div class="card"><h3>Cooldowns</h3>${lane('dw', 'Death Wish', f.cds.dw, 30)}${lane('reck', 'Recklessness', f.cds.reck, 15)}${lane('rage', 'Mighty Rage', f.cds.rage, 20)}<div class="axis"><span>0:00</span><span>${mmss(f.dur)}</span></div><p class="soft" style="margin-top:8px">Red is your Execute phase.${f.cds.dw.length ? ` Last Death Wish had ${f.dur - f.cds.dw.at(-1)}s of fight left.` : ''}</p></div>`;
}
function stances(f) {
  const s = f.stance, row = (n, t) => `<div class="st"><b>${n}</b><span>${t}</span></div>`;
  return `<div class="card"><h3>${icon('battle', 's')}Stance swaps</h3>${row(s.perMin, 'swaps a minute')}${row(s.visits, 'trips to Battle Stance')}${row(s.full, 'trips with 2 or more abilities used')}${row(s.empty, 'trips with nothing used')}</div>`;
}
function drawDetail() {
  const b = BOSS_BY_ID.get(boss), f = best(set(), boss), o = other(), list = ten(boss);
  if (!f) {
    const md = k => { const v = list.map(x => x.s[k]).sort((x, y) => x - y); return v[v.length >> 1]; }, tg = md('targets') || 1, secs = md('dur') || 150, r = aplAt(apl, 'yours', secs, tg);
    $('detail').innerHTML = hero(b, `${pic(art(b.id, 'icon'), esc(b.name[0]), 'l')}<div><h2>${esc(b.name)}</h2><p style="color:var(--ink)">${set() ? 'No attempt on this boss in this log.' : 'Paste a link or open your log file to rate your kill.'}</p></div>`) +
      `<div class="card" style="margin-top:20px"><div class="ch"><h3>What good looks like</h3><span class="soft">Presses per minute, ${mmss(secs)} fight, ${tg === 1 ? 'one target' : `${tg} targets on average`}</span></div>${head(['', o ? 'Top 10' : '', 'APL v5'])}${ORDER.filter(k => k !== 'ex' && k !== 'op' && r[k] > 0.4).map(k => { const t = o?.s.parts[k]?.you; return `<div class="ab good">${icon(k)}<strong>${LABEL[k]}</strong><div class="bar"><i style="width:${100 * r[k] / r.dump}%"></i></div><span></span><span class="v">${o ? n1(t) : ''}</span><span class="v y">${n1(r[k])}</span></div>`; }).join('')}</div>`;
    return;
  }
  const tips = advice(f).slice(0, 3), stat = (v, t) => `<div><b>${v}</b><span>${t}</span></div>`;
  const opts = [['top', list.length ? 'Middle of the top 10' : 'Top 10 (not loaded yet)'], ...list.map(p => ['p:' + p.key, `${p.rank}. ${p.player}, ${p.s.dps} DPS`]), ...sets.filter(s => s !== set() && best(s, boss)).map(s => ['s:' + s.id, `${s.player}, ${s.source}`])];
  const isTop = o?.name === 'Top 10';
  $('detail').innerHTML = hero(b, `<div class="ring" style="--v:${Number(f.score) || 0}" role="img" aria-label="Rating ${f.score} of 100"><b>${f.score ?? '–'}</b><span>of 100</span></div><div><h2>${esc(b.name)}</h2><p>${verdict(f.score)}</p>${f.link ? `<a href="${esc(f.link)}">See it on Warcraft Logs</a>` : ''}</div>
    <div class="stats">${stat(f.dps, 'your DPS')}${o ? stat(o.s.dps, `${esc(o.name)} DPS`) + stat(o.s.score, `${esc(o.name)} rating`) : ''}${stat(mmss(f.dur), f.kill ? 'kill time' : 'wipe')}${stat(f.uptime + '%', 'time on target')}${stat(f.targets, f.targets === 1 ? 'target' : 'targets on average')}</div>`, tier(f.score)) + `
  <div class="card" style="margin-top:20px"><h2>Fix first</h2>${tips.length ? `<ul class="fix">${tips.map(t => `<li>${icon(t.k)}<b>${esc(t.t)}${t.dps > 1 && t.dps < 900 ? `<em>about +${t.dps} DPS</em>` : ''}</b><p>${esc(t.d)}</p></li>`).join('')}</ul>` : '<p class="soft" style="margin-top:10px">Nothing stands out. The rest is gear, buffs and kill speed.</p>'}</div>
  <div class="card" style="margin-top:20px"><div class="ch"><h2>Abilities</h2><label for="versus">Compare with <select id="versus">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === versus ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
    ${head(['You', o ? (isTop ? 'Top 10' : 'Them') : '', 'APL v5'])}${ORDER.filter(k => f.parts[k]).map(k => { const p = f.parts[k], t = o?.s.parts?.[k]?.you, u = k === 'op' ? '%' : '', hi = Math.max(p.you, p.apl) * 1.02; return `<div class="ab ${partTier(p)}">${icon(k)}<strong>${LABEL[k]}<small>${UNIT[k] || 'per minute'}</small></strong><div class="bar"><i style="width:${100 * p.you / hi}%"></i><u style="left:${100 * p.apl / hi}%"></u></div><span class="v y">${n1(p.you)}${u}</span><span class="v">${o ? n1(t) + (t != null ? u : '') : ''}</span><span class="v">${n1(p.apl)}${u}</span></div>`; }).join('')}</div>
  <div class="two" style="margin-top:20px">${cooldowns(f)}${stances(f)}</div>`;
}
function drawBoard() {
  const list = ten(boss), mine = best(set(), boss), b = BOSS_BY_ID.get(boss), per = (s, k) => s.parts[k] ? n1(s.parts[k].you) + (k === 'op' ? '%' : '') : '–', left = s => s.cds.dw.length ? s.dur - s.cds.dw.at(-1) + 's' : 'none';
  const cols = ['bt', 'ww', 'dump', 'ex', 'op', 'ham'];
  const row = (n, name, s, extra, me) => `<tr${me ? ' class="me"' : ''}><td>${n}</td><td>${name}</td><td><span class="pill ${tier(s.score)}">${s.score ?? '–'}</span></td><td>${s.dps}</td><td>${mmss(s.dur)}</td>${cols.map(k => `<td>${per(s, k)}</td>`).join('')}<td>${left(s)}</td><td>${extra}</td></tr>`;
  $('board').innerHTML = `<div class="card"><h2>Top 10 on ${esc(b.name)}</h2>` + (list.length ? `<p class="soft" style="margin-top:6px">Abilities are per minute, Overpower is the share of dodges used. Updated ${esc(new Date(top.bosses[boss].at || top.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))}, refreshed daily.</p><div class="scroll"><table><thead><tr><th></th><th>Player</th><th>Rating</th><th>DPS</th><th>Time</th>${cols.map(k => `<th title="${LABEL[k]}">${icon(k, 's')}<span class="sr">${LABEL[k]}</span></th>`).join('')}<th title="Seconds left at the last Death Wish">${icon('dw', 's')}left</th><th></th></tr></thead><tbody>${mine ? row('You', esc(mine.player), mine, '', true) : ''}${list.map(p => row(p.rank, `<a href="${esc(p.s.link)}">${esc(p.player)}</a> <span class="soft">${esc(p.region)}</span>`, p.s, mine ? `<button data-vs="${esc(p.key)}">Compare</button>` : '')).join('')}</tbody></table></div>`
    : '<p class="soft" style="margin-top:10px">This boss fills in after the next update from Warcraft Logs.</p>') + '</div>';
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
  const add = x => { addSet(x.player, x.day, x.fights); say(`Rated ${x.fights.length} attempts for ${x.player}.`); };
  if (all.length === 1) return add(all[0]);
  say('Which player? You can open more than one and compare them.');
  $('pick').innerHTML = all.map((x, i) => `<button data-i="${i}">${esc(x.player)}, ${esc(x.day)}</button>`).join('');
  $('pick').querySelectorAll('button').forEach(x => x.onclick = () => add(all[x.dataset.i]));
}

$('form').addEventListener('submit', e => { e.preventDefault(); guard(() => openLink($('link').value)); });
$('file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) guard(() => openFile(f)); });
const zone = $('top');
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
document.querySelectorAll('[data-ic]').forEach(e => { e.outerHTML = icon('fury'); });
draw();
await guard(async () => {
  const a = config.clientId ? await finishConnect(config.clientId, here) : null;
  if (a) { auth = a; sessionStorage.setItem('furylog.auth', JSON.stringify(a)); }
  const q = new URLSearchParams(location.search), next = JSON.parse(sessionStorage.getItem('furylog.next') || 'null');
  if (auth && next) { sessionStorage.removeItem('furylog.next'); $('link').value = next[0]; await openLink(...next); }
  else if (parseLink(q.get('report') || '')) { $('link').value = `https://forever.warcraftlogs.com/reports/${q.get('report')}`; await openLink(q.get('report'), q.get('player')); }
});
