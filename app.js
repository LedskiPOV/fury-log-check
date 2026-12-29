import { BOSSES, BOSS_BY_ID } from './core/bosses.js';
import { score, rate, advice, aplAt, middle, median, mmss, LABEL, swapCost } from './core/score.js';
import { APL_LOST } from './core/swaps.js';
import { HABITS } from './core/trends.js';
import { readLog } from './core/combatlog.js';
import { Wcl, parseLink, parseCharacter, parseGuild, playerKey, connect, finishConnect } from './core/wcl.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('furylog.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('furylog.' + k, JSON.stringify(v)); } catch {} } };
const say = t => { $('status').textContent = t; };
const load = async (f, d) => { try { const r = await fetch(f, { cache: 'no-cache' }); return r.ok ? await r.json() : d; } catch { return d; } };
const here = location.origin + location.pathname;

const [apl, top, trends, config] = await Promise.all([load('data/apl.json'), load('data/top.json', { bosses: {} }), load('data/trends.json', { bosses: {} }), load('config.json', {})]);
// Every rating is worked out here, with what the boss allows, so old and new numbers always follow the same rules.
const limitOf = id => trends.bosses?.[id]?.limit || 1, fair = s => rate(s, apl, limitOf(s.boss));
for (const b of Object.values(top.bosses || {})) for (const p of b.top) fair(p.s);
// A set is one player in one log: { id, player, source, fights: [scored] }.
let sets = store.get('sets', []).filter(s => s.fights?.length);
for (const s of sets) s.fights.forEach(fair);
let cur = store.get('cur', null), boss = store.get('boss', BOSSES[0].id), versus = store.get('versus', 'top');
// Pinned players: { key, name, server, region, at, best: { boss: {dps, code, fight} }, err }. Their rated kills are kept by report.
let pins = store.get('pins', []), rated = store.get('rated', {}), busy = new Set(), failed = new Set();
let auth = null; try { auth = JSON.parse(sessionStorage.getItem('furylog.auth')); } catch {}
if (auth && auth.until < Date.now()) auth = null;

const set = () => sets.find(s => s.id === cur) || sets[0] || null;
// The best attempt on a boss: a kill before a wipe, then the higher DPS.
const best = (s, id) => (s?.fights || []).filter(f => f.boss === id).sort((a, b) => b.kill - a.kill || b.dps - a.dps)[0] || null;
const pinOf = p => ({ name: p.name, server: p.server, region: String(p.region || 'us').toLowerCase(), key: playerKey(p) });
const rateKey = (p, id) => { const b = p.best?.[id]; return b ? `${b.code}.${b.fight}.${p.name}` : null; };
const pinScore = (p, id) => { const s = rated[rateKey(p, id)]; return s ? fair(s) : null; };
const isPinned = p => pins.some(x => x.key === playerKey(p));
const setVersus = v => { versus = v; store.set('versus', v); };
// A pinned player or an open log stays chosen from boss to boss. One of a boss's top 10 does not.
const keepVersus = () => { if (versus.startsWith('p:')) setVersus('top'); };
let view = 'boss';
const ten = id => top.bosses?.[id]?.top || [];

function addSet(player, source, fights, extra = {}) {
  if (!fights.length) return;
  fights.forEach(fair);
  const id = `${player}|${source}`;
  sets = [{ id, player, source, fights, ...extra }, ...sets.filter(s => s.id !== id)].slice(0, 12);
  view = 'boss'; cur = id; if (!best(set(), boss)) boss = fights[0].boss;
  if (!versus.startsWith('f:')) setVersus('top'); store.set('sets', sets); store.set('cur', cur); draw();
}

/* Pictures come from Wowhead and Warcraft Logs. If one fails to load, its letters stay visible. */
const ICON = { bt: ['spell_nature_bloodlust', 'BT'], ww: ['ability_whirlwind', 'WW'], dump: ['ability_rogue_ambush', 'HS'], ex: ['inv_sword_48', 'EX'], op: ['ability_meleedamage', 'OP'], ham: ['ability_shockwave', 'HA'], ss: ['inv_spear_01', 'SS'], rs: ['ability_warrior_bloodfrenzy', 'RS'],
  dw: ['spell_shadow_deathpact', 'DW'], reck: ['ability_criticalstrike', 'RE'], rage: ['inv_potion_125', 'MR'], battle: ['ability_warrior_offensivestance', 'BS'], zerk: ['ability_racial_avatar', 'ZS'], dead: ['ability_rogue_feigndeath', '!'], range: ['ability_rogue_sprint', 'GO'], fury: ['ability_warrior_innerrage', 'F'], eye: ['ability_eyeoftheowl', '?'], idle: ['spell_nature_sleep', 'Z'] };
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
  $('views').innerHTML = `<button class="boss" data-view="trends" aria-pressed="${view === 'trends'}">${icon('eye')}<span class="n">Who beats v5<small>Top players and their tricks</small></span></button>`;
  const keep = [...document.querySelectorAll('.bosses')].map(e => e.scrollLeft);
  $('strip').innerHTML = [...new Set(BOSSES.map(b => b.raid))].map(r => `<h3>${esc(r)}</h3><div class="bosses">${BOSSES.filter(b => b.raid === r).map(b => {
    const f = best(s, b.id), sub = f ? `${f.dps} DPS${f.kill ? '' : ', wipe'}` : ''; return `<button class="boss" data-boss="${b.id}" aria-pressed="${view === 'boss' && b.id === boss}">${pic(art(b.id, 'icon'), esc(b.name[0]))}<span class="n">${esc(b.name)}${sub ? `<small>${sub}</small>` : ''}</span>${f ? `<span class="pill ${tier(f.score)}">${f.score ?? '–'}</span>` : ''}</button>`; }).join('')}</div>`).join('');
  document.querySelectorAll('.bosses').forEach((e, i) => { e.scrollLeft = keep[i] || 0; });
}
const verdict = n => n == null ? 'Too short to rate' : n >= 92 ? 'Close to the APL' : n >= 85 ? 'Strong play' : n >= 70 ? 'Solid, with room to gain' : n >= 55 ? 'A lot of damage is left in the rotation' : 'Far below the APL';

function other() { // what the third column stands for
  const list = ten(boss), f = best(set(), boss);
  if (versus.startsWith('p:')) { const p = list.find(x => x.key === versus.slice(2)); if (p) return { name: p.player, s: p.s }; }
  if (versus.startsWith('s:')) { const x = sets.find(y => y.id === versus.slice(2)), b = best(x, boss); if (b && b !== f) return { name: x.player, s: b }; }
  if (versus.startsWith('f:')) { const p = pins.find(x => x.key === versus.slice(2)), y = p && pinScore(p, boss); if (y) return { name: p.name, s: y }; }
  const m = middle(list.map(x => x.s)); return m ? { name: 'Top 10', s: m } : null;
}
const ORDER = ['bt', 'ww', 'dump', 'ex', 'op', 'ham', 'ss', 'rs'];
const UNIT = { op: 'share of worthwhile dodges used', ex: 'per minute in Execute' };
const hero = (b, inner, cls = '') => `<div class="card hero ${cls}"><div class="bg" style="background-image:url(${art(b.id, 'tile')})"></div><div class="hin">${inner}</div></div>`;
const head = (cols) => `<div class="ab h"><i></i><i></i><i class="bar" style="background:none"></i>${cols.map(c => `<span>${esc(c)}</span>`).join('')}</div>`;

function cooldowns(f) {
  const lane = (k, n, ts, len) => `<div class="lane">${icon(k, 's')}<span class="ln">${n}</span><div class="track" role="img" aria-label="${n}: ${ts.length ? ts.map(mmss).join(', ') : 'not used'}">${f.execAt != null ? `<span class="z" style="width:${100 * (1 - f.execAt / f.dur)}%"></span>` : ''}${ts.map(t => `<span class="c" style="left:${100 * t / f.dur}%;width:${100 * Math.min(len, f.dur - t) / f.dur}%">${mmss(t)}</span>`).join('')}</div></div>`;
  return `<div class="card"><h3>Cooldowns</h3>${lane('dw', 'Death Wish', f.cds.dw, 30)}${lane('reck', 'Recklessness', f.cds.reck, 15)}${lane('rage', 'Mighty Rage', f.cds.rage, 20)}<div class="axis"><span>0:00</span><span>${mmss(f.dur)}</span></div><p class="soft" style="margin-top:8px">Red is your Execute phase.${f.cds.dw.length ? ` Last Death Wish had ${f.dur - f.cds.dw.at(-1)}s of fight left.` : ''}</p></div>`;
}
// Where the top 10 stop pressing buttons, and where you did.
function idleCard(f) {
  const d = trends.bosses?.[boss]; if (!d?.share?.length) return '';
  const end = Math.max(f?.dur || 0, d.share.length * d.step), cell = (x, i) => x ? `<span class="c idle" style="left:${100 * i * d.step / end}%;width:${100 * d.step / end}%;opacity:${Math.max(.15, x)}"></span>` : '';
  const mine = f?.quiet, lost = mine ? mine.reduce((a, [x, y]) => a + y - x, 0) : 0, shared = mine ? mine.reduce((a, [x, y]) => { for (let t = x; t < y; t++) a += (d.share[Math.floor(t / d.step)] || 0) >= .4 ? 1 : 0; return a; }, 0) : 0;
  const text = d.windows.length ? `Most top players also stop at ${d.windows.map(([a, b]) => `${mmss(a)}–${mmss(b)}`).join(', ')}.` : 'There is no point where most top players stop, so this boss has little forced downtime.';
  return `<div class="card" style="margin-top:20px"><h3>${icon('idle', 's')}Downtime</h3><div class="lane two2"><span>Top 10</span><div class="track" role="img" aria-label="${esc(text)}">${d.share.map(cell).join('')}</div></div>${mine ? `<div class="lane two2"><span>You</span><div class="track" role="img" aria-label="Your gaps: ${mine.length}">${mine.map(([a, b]) => `<span class="c idle" style="left:${100 * a / end}%;width:${100 * (b - a) / end}%"></span>`).join('')}</div></div>` : ''}<div class="axis ax2"><span>0:00</span><span>${mmss(end)}</span></div><p class="soft" style="margin-top:8px">${text}${mine ? ` You had ${lost}s with no ability pressed, ${shared}s of it where the top 10 stop too.` : ''} Gaps are 4 seconds or longer.</p></div>`;
}
const signed = x => `${x > 0 ? '+' : ''}${Math.round(100 * x)}%`;
// What sets one kill apart from that boss's top 10, in steps of how much those players differ among themselves.
function apart(o) {
  const list = ten(o.boss).map(p => p.s).filter(s => s.habit); if (list.length < 5) return [];
  return Object.entries(HABITS).map(([k, [label, get]]) => {
    const v = get(o.s), all = list.map(get).filter(x => x != null); if (v == null || all.length < 5) return null;
    const m = median(all), sd = Math.sqrt(all.reduce((a, x) => a + (x - m) ** 2, 0) / all.length) || 0; return sd ? { label, v, m, z: (v - m) / sd } : null;
  }).filter(x => x && Math.abs(x.z) >= 1.3).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 5);
}
function drawTrends() {
  const t = trends, play = (t.habits || []).filter(h => h.kind === 'play'), solid = play.filter(h => h.solid).slice(0, 8), luck = (t.habits || []).filter(h => h.kind !== 'play' && h.solid);
  const dir = h => `${h.r > 0 ? 'More' : 'Less'}`, sure = h => Math.abs(h.r) >= .4 ? 'strong link' : Math.abs(h.r) >= .28 ? 'clear link' : 'weak link';
  $('trends').innerHTML = `<div class="card"><h2>${icon('eye')}Who beats v5</h2><p style="margin-top:10px">Each top player’s kill is compared with APL v5 simmed in their own gear, for the same length and number of targets. Then it is compared with the other top players on that boss, since short kills and damage buffs lift everyone. Recklessness and the number of targets are allowed for.</p><p class="soft" style="margin-top:8px">${t.simmed ? `${t.simmed} kills simmed so far. The job works down to the top 100 on every boss.` : 'The first sims are still running. This fills in after the next update.'}</p></div>` + (!t.simmed ? '' : `
  <div class="card" style="margin-top:20px"><h3>What they do differently</h3>${solid.length ? `<p class="soft" style="margin-top:6px">Habits that go with beating the sim. A link is a lead to test in WoWSims, not proof.</p><ul class="hab">${solid.map(h => `<li class="${h.r > 0 ? 'good' : 'low'}"><b>${dir(h)}</b><span>${esc(h.label)}<small>${sure(h)}, ${h.n} kills</small></span><em>${h.diff > 0 ? '+' : ''}${h.diff}</em></li>`).join('')}</ul><p class="soft" style="margin-top:10px">The number is the gap between the best and worst quarter.</p>` : '<p class="soft" style="margin-top:10px">No habit stands out from chance yet. More kills will settle it.</p>'}${luck.length ? `<p class="soft" style="margin-top:10px">Outside the player’s control but also linked: ${luck.map(h => `${h.r > 0 ? 'higher' : 'lower'} ${esc(h.label.toLowerCase())}`).join(', ')}.</p>` : ''}</div>
  ${t.steady?.length ? `<div class="card" style="margin-top:20px"><h3>Above the rest again and again</h3><p class="soft" style="margin-top:6px">Players with three or more ranked kills, all in the data so far. With this many players, the best few look good by luck alone, so only “stands out” is worth copying.</p><div class="scroll"><table><thead><tr><th></th><th>Player</th><th>Kills</th><th>Above the middle</th><th>On average</th><th></th></tr></thead><tbody>${t.steady.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.player)} <span class="soft">${esc(p.region)}</span></td><td>${p.kills}</td><td>${p.above} of ${p.kills}</td><td><b>${signed(p.over)}</b></td><td>${p.sure >= 4 ? '<b>stands out</b>' : '<span class="soft">could be luck</span>'}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  <div class="card" style="margin-top:20px"><h3>Best single kills</h3><ul class="ov">${t.over.slice(0, 12).map(o => { const d = apart(o); return `<li>${pic(art(o.boss, 'icon'), '?')}<div><b><a href="${esc(o.link)}">${esc(o.player)}</a></b><small>${esc(BOSS_BY_ID.get(o.boss)?.name)}, rank ${o.rank}${o.weapons?.[0] ? `, ${esc(o.weapons.filter(Boolean).join(' and '))}` : ''}</small>${d.length ? `<ul>${d.map(x => `<li>${esc(x.label)}: <b>${n1(x.v)}</b>, others ${n1(x.m)}</li>`).join('')}</ul>` : ''}</div><div class="num"><b>${signed(o.over)}</b><small>over this boss’s middle</small><small>${o.dps} DPS, sim ${o.sim}</small></div></li>`; }).join('')}</ul></div>`);
}
// Swaps, the rage they threw away and what that is worth, next to the top 10 on this boss.
function stances(f) {
  const s = f.stance, c = swapCost(f), op = f.parts.op, row = (n, t, cls = '') => `<div class="st ${cls}"><b>${n}</b><span>${t}</span></div>`;
  const them = median(ten(boss).map(p => p.s.stance.lostMin)), tone = c && (c.over >= 12 ? 'bad' : c.over >= 3 ? 'mid' : 'good');
  return `<div class="card"><h3>${icon('battle', 's')}Stance swaps</h3>${c ? row(s.lost, `rage lost to swaps, about <strong>${Math.round(c.dps)} DPS</strong>`, tone) + `<p class="soft vs">${n1(s.lostMin)} a minute. ${them != null ? `Top 10: ${n1(them)}. ` : ''}v5: ${APL_LOST}.</p>` : ''}
    ${row(s.visits, `trips to Battle Stance${s.empty ? `, ${s.empty} with nothing used` : ''}`)}${op?.good != null ? row(`${op.hit}/${op.good}`, `Overpowers worth the swap that you took${op.windows > op.good ? `. ${op.windows - op.good} more came at too much rage` : ''}`) + (op.bait ? row(op.bait, `Overpower${op.bait > 1 ? 's' : ''} taken above ${s.limit} rage, which cost more than ${op.bait > 1 ? 'they' : 'it'} gave`, 'mid') : '') : ''}
    ${s.worst?.length ? `<p class="soft vs">Worst swaps: ${s.worst.map(([t, from, lost]) => `${mmss(t)} (${from} rage, ${lost} lost)`).join(', ')}.</p>` : ''}
    ${c ? '<p class="soft vs">You keep 25 rage in a swap. The loss is read from the last event before it, so it can be a few rage off.</p>' : '<p class="soft vs">This log has no rage in it, so the rage lost to swaps cannot be read.</p>'}</div>`;
}
function drawDetail() {
  const b = BOSS_BY_ID.get(boss), f = best(set(), boss), o = other(), list = ten(boss);
  if (!f) {
    const md = k => { const v = list.map(x => x.s[k]).sort((x, y) => x - y); return v[v.length >> 1]; }, tg = md('targets') || 1, secs = md('dur') || 150, r = aplAt(apl, 'yours', secs, tg);
    $('detail').innerHTML = hero(b, `${pic(art(b.id, 'icon'), esc(b.name[0]), 'l')}<div><h2>${esc(b.name)}</h2><p style="color:var(--ink)">${set() ? 'No attempt on this boss in this log.' : 'Paste a link or open your log file to rate your kill.'}</p></div>`) +
      `<div class="card" style="margin-top:20px"><div class="ch"><h3>What good looks like</h3><span class="soft">Presses per minute, ${mmss(secs)} fight, ${tg === 1 ? 'one target' : `${tg} targets on average`}</span></div>${head(['', o ? 'Top 10' : '', 'APL v5'])}${ORDER.filter(k => k !== 'ex' && k !== 'op' && r[k] > 0.4).map(k => { const t = o?.s.parts[k]?.you; return `<div class="ab good">${icon(k)}<strong>${LABEL[k]}</strong><div class="bar"><i style="width:${100 * r[k] / r.dump}%"></i></div><span></span><span class="v">${o ? n1(t) : ''}</span><span class="v y">${n1(r[k])}</span></div>`; }).join('')}</div>${idleCard(null)}`;
    return;
  }
  const tips = advice(f).slice(0, 3), stat = (v, t) => `<div><b>${v}</b><span>${t}</span></div>`;
  const opt = ([v, t]) => `<option value="${esc(v)}"${v === versus ? ' selected' : ''}>${esc(t)}</option>`, group = (n, l) => l.length ? `<optgroup label="${n}">${l.map(opt).join('')}</optgroup>` : '';
  const choose = opt(['top', list.length ? 'Middle of the top 10' : 'Top 10 (not loaded yet)']) + group('Pinned', pins.map(p => ['f:' + p.key, p.best?.[boss] ? `${p.name}, ${p.best[boss].dps} DPS` : `${p.name}, no kill here`])) + group('Open logs', sets.filter(s => s !== set() && best(s, boss)).map(s => ['s:' + s.id, `${s.player}, ${s.source}`])) + group('Top 10', list.map(p => ['p:' + p.key, `${p.rank}. ${p.player}, ${p.s.dps} DPS`]));
  const isTop = o?.name === 'Top 10';
  $('detail').innerHTML = hero(b, `<div class="ring" style="--v:${Number(f.score) || 0}" role="img" aria-label="Rating ${f.score} of 100"><b>${f.score ?? '–'}</b><span>of 100</span></div><div><h2>${esc(b.name)}</h2><p>${verdict(f.score)}</p>${f.link ? `<a href="${esc(f.link)}">See it on Warcraft Logs</a>` : ''}${limitOf(boss) < .97 ? `<p class="note">This boss slows everyone down. Even its best players reach ${Math.round(100 * limitOf(boss))}% of v5’s pace, so the rating allows for that.</p>` : ''}</div>
    <div class="stats">${stat(f.dps, 'your DPS')}${o ? stat(o.s.dps, `${esc(o.name)} DPS`) + stat(o.s.score, `${esc(o.name)} rating`) : ''}${stat(mmss(f.dur), f.kill ? 'kill time' : 'wipe')}${stat(f.uptime + '%', 'time on target')}${stat(f.targets, f.targets === 1 ? 'target' : 'targets on average')}</div>`, tier(f.score)) + `
  <div class="card" style="margin-top:20px"><h2>Fix first</h2>${tips.length ? `<ul class="fix">${tips.map(t => `<li>${icon(t.k)}<b>${esc(t.t)}${t.dps > 1 && t.dps < 900 ? `<em>about +${t.dps} DPS</em>` : ''}</b><p>${esc(t.d)}</p></li>`).join('')}</ul>` : '<p class="soft" style="margin-top:10px">Nothing stands out. The rest is gear, buffs and kill speed.</p>'}</div>
  <div class="card" style="margin-top:20px"><div class="ch"><h2>Abilities</h2><label for="versus">Compare with <select id="versus">${choose}</select></label></div>
    ${head(['You', o ? (isTop ? 'Top 10' : o.name.split(' ')[0].slice(0, 9)) : '', 'APL v5'])}${ORDER.filter(k => f.parts[k]).map(k => { const p = f.parts[k], t = o?.s.parts?.[k]?.you, u = k === 'op' ? '%' : '', hi = Math.max(p.you, p.apl) * 1.02; return `<div class="ab ${partTier(p)}">${icon(k)}<strong>${LABEL[k]}<small>${UNIT[k] || 'per minute'}</small></strong><div class="bar"><i style="width:${100 * p.you / hi}%"></i><u style="left:${100 * p.apl / hi}%"></u></div><span class="v y">${n1(p.you)}${u}</span><span class="v">${o ? n1(t) + (t != null ? u : '') : ''}</span><span class="v">${n1(p.apl)}${u}</span></div>`; }).join('')}</div>
  <div class="two" style="margin-top:20px">${cooldowns(f)}${stances(f)}</div>${idleCard(f)}`;
}
const COLS = ['bt', 'ww', 'dump', 'ex', 'op', 'ham'];
const per = (s, k) => s.parts[k] ? n1(s.parts[k].you) + (k === 'op' ? '%' : '') : '–', dwLeft = s => s.cds.dw.length ? s.dur - s.cds.dw.at(-1) + 's' : 'none';
const thead = first => `<thead><tr><th>${first}</th><th>Player</th><th>Rating</th><th>DPS</th><th title="DPS against APL v5 simmed in the same gear">vs v5</th><th>Time</th>${COLS.map(k => `<th title="${LABEL[k]}">${icon(k, 's')}<span class="sr">${LABEL[k]}</span></th>`).join('')}<th title="Seconds left at the last Death Wish">${icon('dw', 's')}left</th><th></th></tr></thead>`;
const line = (n, name, s, extra, me, sim) => `<tr${me ? ' class="me"' : ''}><td>${n}</td><td>${name}</td><td><span class="pill ${tier(s.score)}">${s.score ?? '–'}</span></td><td>${s.dps}</td><td>${sim ? signed(s.dps / sim - 1) : '–'}</td><td>${mmss(s.dur)}</td>${COLS.map(k => `<td>${per(s, k)}</td>`).join('')}<td>${dwLeft(s)}</td><td>${extra}</td></tr>`;

function drawGroup() {
  const mine = best(set(), boss), g = set()?.guild, rows = [];
  if (mine) rows.push({ dps: mine.dps, h: n => line(n, esc(mine.player), mine, '', true) });
  for (const p of pins) {
    const s = pinScore(p, boss), b = p.best?.[boss], off = `<button data-unpin="${esc(p.key)}" aria-label="Unpin ${esc(p.name)}">Unpin</button>`;
    if (s) rows.push({ dps: s.dps, h: n => line(n, `<a href="${esc(s.link)}">${esc(p.name)}</a>`, s, `${mine ? `<button data-fav="${esc(p.key)}" aria-pressed="${versus === 'f:' + p.key}">${versus === 'f:' + p.key ? 'Comparing' : 'Compare'}</button> ` : ''}${off}`) });
    else rows.push({ dps: b ? b.dps : -1, h: n => `<tr><td>${b ? n : ''}</td><td>${esc(p.name)}</td><td></td><td>${b ? b.dps : ''}</td><td colspan="9" class="soft why">${esc(p.err || (!p.at ? (auth ? 'Loading…' : 'Connect Warcraft Logs to load') : !b ? 'No fury kill on this boss' : failed.has(rateKey(p, boss)) ? 'This log could not be read' : auth ? 'Rating this kill…' : 'Connect Warcraft Logs to rate this kill'))}</td><td>${off}</td></tr>` });
  }
  rows.sort((a, b) => b.dps - a.dps);
  $('group').innerHTML = `<div class="card"><h2>Your group on ${esc(BOSS_BY_ID.get(boss).name)}</h2><p class="soft" style="margin-top:6px">${pins.length ? 'Best kill of everyone you pinned. They show up on every boss.' : 'Pin guildies or rivals and their best kill shows up here on every boss.'}</p>
    ${pins.length ? `<div class="scroll"><table>${thead('')}<tbody>${rows.map((r, i) => r.h(i + 1)).join('')}</tbody></table></div>` : ''}
    <div class="add"><input id="addlink" type="text" inputmode="url" autocomplete="off" aria-label="Character or guild link" placeholder="Paste a character or guild link"><button id="addgo" class="main">Add</button>${g ? `<button id="addguild">Add warriors from ${esc(g.name)}</button>` : ''}${pins.length ? '<button id="copygroup">Copy a link to this group</button>' : ''}</div><div id="roster"></div></div>`;
}
let people = null; // a guild's warriors, waiting to be pinned
function drawRoster() {
  const r = $('roster'); if (!r) return;
  r.innerHTML = people ? `<h3>${esc(people.name)}</h3><div class="people">${people.list.map((p, i) => `<button data-person="${i}" aria-pressed="${isPinned(p)}">${esc(p.name)}<small>${isPinned(p) ? 'pinned' : `${p.raids} ${p.raids === 1 ? 'raid' : 'raids'}`}</small></button>`).join('')}</div><button id="pinall">Pin all</button> <button id="closeroster">Done</button>` : '';
}

function drawBoard() {
  const list = ten(boss), mine = best(set(), boss), b = BOSS_BY_ID.get(boss);
  $('board').innerHTML = `<div class="card"><h2>Top 10 on ${esc(b.name)}</h2>` + (list.length ? `<p class="soft" style="margin-top:6px">Abilities are per minute, Overpower is the share of dodges worth a swap that were used. “vs v5” is their DPS against v5 simmed in their own gear. Updated ${esc(new Date(top.bosses[boss].at || top.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))}, refreshed daily.</p><div class="scroll"><table>${thead('')}<tbody>${mine ? line('You', esc(mine.player), mine, '', true) : ''}${list.map((p, i) => line(p.rank, `<a href="${esc(p.s.link)}">${esc(p.player)}</a> <span class="soft">${esc(p.region)}</span>`, p.s, `${mine ? `<button data-vs="${esc(p.key)}">Compare</button> ` : ''}<button data-pin="${i}">${isPinned({ ...p, name: p.player }) ? 'Unpin' : 'Pin'}</button>`, false, p.sim?.dps)).join('')}</tbody></table></div>`
    : '<p class="soft" style="margin-top:10px">This boss fills in after the next update from Warcraft Logs.</p>') + '</div>';
}
function draw() { const t = $('addlink')?.value, tr = view === 'trends'; drawStrip(); for (const i of ['detail', 'group', 'board']) $(i).hidden = tr; $('trends').hidden = !tr; if (tr) drawTrends(); drawDetail(); drawGroup(); drawRoster(); drawBoard(); if (t) $('addlink').value = t; loadPins(); }

/* Pinned players */
const DAY = 864e5;
function pin(list) {
  const add = list.map(pinOf).filter(p => !pins.some(x => x.key === p.key)), room = 20 - pins.length;
  if (add.length > room) say(`You can pin up to 20 players. Pinned the first ${room}.`);
  pins = [...pins, ...add.slice(0, room)]; store.set('pins', pins); draw();
}
function unpin(key) { pins = pins.filter(p => p.key !== key); if (versus === 'f:' + key) setVersus('top'); store.set('pins', pins); draw(); }
// Reads what the open boss needs and no more: each player's bests once a day, then their kill on this boss.
async function loadPins() {
  if (!auth || busy.has('pins')) return; busy.add('pins');
  try {
    const w = new Wcl(auth.token, 'user');
    for (;;) {
      const p = pins.find(x => !(x.at > Date.now() - DAY));
      if (p) {
        try { const r = await w.profile(p); Object.assign(p, { best: r.best, err: null, name: r.name }); } catch (e) { if (e.code) throw e; p.err = e.message; }
        p.at = Date.now(); store.set('pins', pins); drawGroup(); drawRoster(); continue;
      }
      const q = pins.find(x => x.best?.[boss] && !pinScore(x, boss) && !failed.has(rateKey(x, boss))); if (!q) break;
      const id = boss, k = rateKey(q, id), b = q.best[id];
      try {
        const rep = await w.report(b.code), f = rep.fights.find(x => x.id === b.fight), a = rep.warriors.find(x => x.name === q.name);
        if (!f || !a) throw new Error('missing');
        rated[k] = { ...score(await w.fight(b.code, f, a), apl), dps: b.dps };
        const keys = Object.keys(rated); if (keys.length > 400) for (const old of keys.slice(0, 50)) delete rated[old];
        store.set('rated', rated);
      } catch (e) { if (e.code) throw e; failed.add(k); }
      if (id === boss) { const t = $('addlink')?.value, had = document.activeElement?.id; drawDetail(); drawGroup(); drawRoster(); if (t) $('addlink').value = t; if (had && $(had)) $(had).focus(); }
    }
  } catch (e) { if (e.code === 401) { auth = null; sessionStorage.removeItem('furylog.auth'); } say(e.message); }
  busy.delete('pins');
}
async function openGuild(g) { say('Reading the guild’s latest raids…'); people = await new Wcl(auth.token, 'user').guildWarriors(g); say(people.list.length ? `${people.list.length} warriors raided with ${people.name} lately. Pick who to pin.` : 'No warriors in that guild’s latest reports.'); if (!people.list.length) people = null; drawRoster(); $('group').scrollIntoView({ block: 'start' }); }
async function addPlayer(text) {
  const c = parseCharacter(text), g = parseGuild(text);
  if (!c && !g) return openLink(text);
  if (!ready(text)) { if (c) pin([c]); return; }
  if (c) { pin([c]); say(`Pinned ${c.name}.`); } else await openGuild(g);
}

/* Links */
function ready(text, want) {
  if (!config.clientId) { say('Links are not switched on for this copy of the page yet. Open your WoWCombatLog.txt instead.'); return false; }
  if (auth && auth.until > Date.now()) return true;
  sessionStorage.setItem('furylog.next', JSON.stringify([text, want])); say('Connect your Warcraft Logs account once to read logs from links. It only reads.');
  $('pick').innerHTML = '<button id="connect">Connect Warcraft Logs</button>'; $('connect').onclick = () => connect(config.clientId, here); $('top').scrollIntoView(); return false;
}
async function openLink(text, want) {
  const l = parseLink(text); if (!l) { if (parseCharacter(text) || parseGuild(text)) return addPlayer(text); say('That is not a Warcraft Logs link. Paste the address of a report, a character or a guild.'); return; }
  if (!ready(text, want)) return;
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
    addSet(a.name, rep.title || l.code, real, { code: l.code, guild: rep.guild }); say(`Rated ${real.length} fights for ${a.name}.`);
    history.replaceState(null, '', `${location.pathname}?report=${l.code}&player=${encodeURIComponent(a.name)}`);
    const mates = rep.warriors.filter(x => x.id !== a.id && rep.fights.some(f => f.friendlyPlayers?.includes(x.id))).map(x => ({ name: x.name, server: x.server, region: rep.region || 'us' }));
    $('pick').innerHTML = `<button id="share">Copy a link to this</button>${mates.map((m, i) => `<button data-mate="${i}">Pin ${esc(m.name)}</button>`).join('')}`;
    $('pick').querySelectorAll('[data-mate]').forEach(x => x.onclick = () => { pin([mates[x.dataset.mate]]); x.remove(); });
    $('share').onclick = () => navigator.clipboard.writeText(location.href).then(() => say('Link copied.'), () => say(location.href));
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

document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'addlink') $('addgo').click(); });
$('form').addEventListener('submit', e => { e.preventDefault(); guard(() => openLink($('link').value)); });
$('file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) guard(() => openFile(f)); });
const zone = $('top');
for (const t of ['dragover', 'dragleave', 'drop']) addEventListener(t, e => { e.preventDefault(); zone.classList.toggle('over', t === 'dragover'); if (t === 'drop' && e.dataTransfer.files[0]) guard(() => openFile(e.dataTransfer.files[0])); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-view],[data-boss],[data-set],[data-drop],[data-vs],[data-fav],[data-unpin],[data-pin],[data-person],#addgo,#addguild,#copygroup,#pinall,#closeroster'); if (!t) return; const d = t.dataset;
  if (t.id === 'addgo') { const v = $('addlink').value.trim(); if (v) { $('addlink').value = ''; guard(() => addPlayer(v)); } return; }
  if (t.id === 'addguild') { const g = set().guild; if (ready(`https://forever.warcraftlogs.com/guild/id/${g.id}`)) guard(() => openGuild(g)); return; }
  if (t.id === 'copygroup') { const u = `${here}?group=${pins.map(p => encodeURIComponent(p.key)).join(',')}`; navigator.clipboard.writeText(u).then(() => say('Link copied. Whoever opens it gets the same pinned players.'), () => say(u)); return; }
  if (t.id === 'pinall') { pin(people.list); return; }
  if (t.id === 'closeroster') { people = null; drawRoster(); return; }
  if (d.person) { const p = people.list[d.person]; isPinned(p) ? unpin(playerKey(p)) : pin([p]); return; }
  if (d.unpin) { unpin(d.unpin); return; }
  if (d.pin) { const x = ten(boss)[d.pin], p = { name: x.player, server: x.server, region: x.region }; if (isPinned(p)) unpin(playerKey(p)); else { pin([p]); ready(`https://forever.warcraftlogs.com/character/${p.region.toLowerCase()}/${encodeURIComponent(p.server)}/${encodeURIComponent(p.name)}`) && say(`Pinned ${p.name}.`); } return; }
  if (d.fav) { setVersus(versus === 'f:' + d.fav ? 'top' : 'f:' + d.fav); draw(); $('detail').scrollIntoView({ block: 'start' }); return; }
  if (d.view) { view = d.view; draw(); $('trends').scrollIntoView({ block: 'start' }); return; }
  if (d.boss) { view = 'boss'; boss = Number(d.boss); keepVersus(); store.set('boss', boss); draw(); $('detail').scrollIntoView({ block: 'start' }); return; }
  if (d.set) { view = 'boss'; cur = d.set; keepVersus(); store.set('cur', cur); }
  if (d.drop) { sets = sets.filter(s => s.id !== d.drop); store.set('sets', sets); }
  if (d.vs) { setVersus('p:' + d.vs); $('detail').scrollIntoView({ block: 'start' }); }
  draw();
});
document.addEventListener('change', e => { if (e.target.id === 'versus') { setVersus(e.target.value); drawDetail(); drawGroup(); drawRoster(); $('versus').focus(); } });

$('fine').textContent = `APL ${apl.version}, simmed in ${apl.engine} on ${apl.built}. DPS gains are rough. Log data belongs to Warcraft Logs and its players. Log files are read in your browser and never uploaded.`;
document.querySelectorAll('[data-ic]').forEach(e => { e.outerHTML = icon('fury'); });
const shared = new URLSearchParams(location.search).get('group');
if (shared) { pin(shared.split(',').map(k => k.split('/')).filter(x => x.length === 3 && x[2]).slice(0, 20).map(([region, server, name]) => ({ region, server, name: name.replace(/(^|\s)\S/g, c => c.toUpperCase()) }))); history.replaceState(null, '', location.pathname); }
draw();
await guard(async () => {
  const a = config.clientId ? await finishConnect(config.clientId, here) : null;
  if (a) { auth = a; sessionStorage.setItem('furylog.auth', JSON.stringify(a)); say('Connected.'); loadPins(); }
  const q = new URLSearchParams(location.search), next = JSON.parse(sessionStorage.getItem('furylog.next') || 'null');
  if (auth && next) { sessionStorage.removeItem('furylog.next'); $('link').value = next[0]; await openLink(...next); }
  else if (shared && pins.length && !auth) ready(`https://forever.warcraftlogs.com/character/${pins[0].key}`);
  else if (parseLink(q.get('report') || '')) { $('link').value = `https://forever.warcraftlogs.com/reports/${q.get('report')}`; await openLink(q.get('report'), q.get('player')); }
});
