// Warcraft Logs official API (GraphQL v2). Used by the page (signed-in visitor) and by the daily job (app key).
import { BOSSES, BOSS_BY_ID } from './bosses.js';
export const HOST = 'https://forever.warcraftlogs.com';
const TYPE = { 0: 'miss', 1: 'hit', 2: 'crit', 3: 'hit', 4: 'block', 5: 'crit', 6: 'glance', 7: 'dodge', 8: 'parry', 10: 'immune' };

export function parseLink(s) {
  const m = /reports\/((?:a:)?[A-Za-z0-9]{16})/.exec(s) || /^\s*((?:a:)?[A-Za-z0-9]{16})\s*$/.exec(s);
  if (!m) return null;
  const q = k => new RegExp(`[?&#]${k}=([\\w-]+)`).exec(s)?.[1];
  return { code: m[1], fight: q('fight') || null, source: Number(q('source')) || null };
}
/** Realm name to the form Warcraft Logs uses in addresses. */
export const slug = s => String(s || '').toLowerCase().replace(/['’]/g, '').trim().replace(/\s+/g, '-');
export const playerKey = p => `${slug(p.region)}/${slug(p.server)}/${p.name.toLowerCase()}`;
const plain = s => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
/** A character page address, such as .../character/us/pvp/nova%20nova */
export function parseCharacter(s) {
  const m = /\/character\/([a-z]{2})\/([^/?#]+)\/([^/?#]+)/i.exec(s);
  return m ? { region: m[1].toLowerCase(), server: plain(m[2]), name: plain(m[3]).trim().replace(/(^|\s)\S/g, c => c.toUpperCase()) } : null;
}
/** A guild page address, by number or by region, realm and name. */
export function parseGuild(s) {
  const id = /\/guild\/(?:id|reports-list|calendar)\/(\d+)/i.exec(s); if (id) return { id: Number(id[1]) };
  const m = /\/guild\/([a-z]{2})\/([^/?#]+)\/([^/?#]+)/i.exec(s);
  return m ? { region: m[1].toLowerCase(), server: plain(m[2]), name: plain(m[3]) } : null;
}
export class Wcl {
  constructor(token, scope = 'client', fetcher = (...a) => fetch(...a)) { this.token = token; this.url = `${HOST}/api/v2/${scope}`; this.fetch = fetcher; }
  async q(query, variables = {}) {
    const r = await this.fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` }, body: JSON.stringify({ query, variables }) });
    if (r.status === 401) throw Object.assign(new Error('Your Warcraft Logs sign-in has expired. Connect again.'), { code: 401 });
    if (r.status === 429) throw Object.assign(new Error('Warcraft Logs hourly limit reached. Try again later.'), { code: 429 });
    if (!r.ok) throw new Error(`Warcraft Logs answered ${r.status}.`);
    const j = await r.json();
    if (j.errors?.length) throw new Error(j.errors[0].message);
    return j.data;
  }
  async report(code) {
    const d = await this.q(`query($c:String!){reportData{report(code:$c){title region{slug} guild{id name} fights(killType:Encounters){id encounterID name kill startTime endTime friendlyPlayers} masterData{actors(type:"Player"){id name server subType}}}}}`, { c: code });
    const r = d.reportData.report; if (!r) throw new Error('That report was not found, or it is private.');
    return { code, title: r.title, region: r.region?.slug?.toLowerCase() || null, guild: r.guild || null, fights: r.fights.filter(f => BOSS_BY_ID.has(f.encounterID)), warriors: r.masterData.actors.filter(a => a.subType === 'Warrior') };
  }
  async events(code, fight, source, type) {
    const out = []; let start = fight.startTime;
    while (start != null) {
      const d = await this.q(`query($c:String!,$f:[Int],$s:Int,$a:Float,$b:Float){reportData{report(code:$c){events(fightIDs:$f,sourceID:$s,startTime:$a,endTime:$b,dataType:${type},limit:10000,includeResources:true,useAbilityIDs:true,useActorIDs:true){data nextPageTimestamp}}}}`, { c: code, f: [fight.id], s: source, a: start, b: fight.endTime });
      const e = d.reportData.report.events; out.push(...e.data); start = e.nextPageTimestamp ?? null;
    }
    return out;
  }
  /** One player's fight in the shape core/score.js reads. The first page of everything comes in one request. */
  async fight(code, fight, actor) {
    const s = fight.startTime, dur = fight.endTime - s, sel = 'fightIDs:$f,startTime:$a,endTime:$b,useAbilityIDs:true,useActorIDs:true';
    const d = (await this.q(`query($c:String!,$f:[Int],$s:Int,$a:Float,$b:Float){reportData{report(code:$c){casts:events(${sel},sourceID:$s,dataType:Casts,limit:10000,includeResources:true){data nextPageTimestamp} dmg:events(${sel},sourceID:$s,dataType:DamageDone,limit:10000,includeResources:true){data nextPageTimestamp} deaths:events(${sel},targetID:$s,dataType:Deaths){data} info:events(${sel},sourceID:$s,dataType:CombatantInfo){data}}}}`, { c: code, f: [fight.id], s: actor.id, a: s, b: fight.endTime })).reportData.report;
    const rest = async (p, type) => p.nextPageTimestamp ? [...p.data, ...await this.events(code, { ...fight, startTime: p.nextPageTimestamp }, actor.id, type)] : p.data;
    const c = await rest(d.casts, 'Casts'), h = await rest(d.dmg, 'DamageDone'), died = d.deaths.data.find(x => x.type === 'death' && x.targetID === actor.id);
    const bar = e => e.resourceActor === 1 && e.classResources?.find(x => x.type === 1) || null, part = (r, v) => r && v != null ? (r.max >= 1000 ? v / 10 : v) : null, rage = e => { const r = bar(e); return part(r, r?.amount); };
    const cost = e => { const r = bar(e); return part(r, r?.cost) ?? undefined; };
    return {
      boss: fight.encounterID, name: BOSS_BY_ID.get(fight.encounterID)?.name || fight.name, player: actor.name, kill: !!fight.kill, dur,
      link: `${HOST}/reports/${code}?fight=${fight.id}&type=damage-done&source=${actor.id}`,
      casts: c.filter(e => e.type === 'cast' && e.sourceID === actor.id).map(e => ({ t: e.timestamp - s, id: e.abilityGameID, rage: rage(e), cost: cost(e) })),
      hits: h.filter(e => e.type === 'damage' && e.sourceID === actor.id).map(e => ({ t: e.timestamp - s, id: e.abilityGameID, type: TYPE[e.hitType] || 'hit', amt: e.amount || 0, tgt: `${e.targetID}.${e.targetInstance || 1}`, rage: rage(e) })),
      death: died && died.timestamp - s < dur - 1500 ? died.timestamp - s : null, gear: d.info?.data.find(x => x.gear)?.gear || null,
    };
  }
  /** A player's best ranked fury kill on every boss, in one request. */
  async profile(p) {
    const d = await this.q(`query($n:String!,$s:String!,$r:String!){characterData{character(name:$n,serverSlug:$s,serverRegion:$r){name hidden server{name region{slug}} ${BOSSES.map(b => `b${b.id}:encounterRankings(encounterID:${b.id},metric:dps,className:"Warrior",specName:"Fury")`).join(' ')}}}}`, { n: p.name, s: slug(p.server), r: slug(p.region) });
    const c = d.characterData.character;
    if (!c) throw new Error(`${p.name} was not found on Warcraft Logs.`);
    if (c.hidden) throw new Error(`${p.name} hides their rankings.`);
    const best = {};
    for (const b of BOSSES) {
      const r = (c[`b${b.id}`]?.ranks || []).filter(x => x.report?.code && (!x.spec || x.spec === 'Fury')).sort((x, y) => y.amount - x.amount)[0];
      if (r) best[b.id] = { dps: Math.round(r.amount), code: r.report.code, fight: r.report.fightID };
    }
    return { name: c.name, server: c.server?.name || p.server, region: c.server?.region?.slug?.toLowerCase() || p.region, best };
  }
  /** Warriors in a guild's ten latest reports, those in most raids first. */
  async guildWarriors(g) {
    if (!g.id) {
      const d = await this.q('query($n:String!,$s:String!,$r:String!){guildData{guild(name:$n,serverSlug:$s,serverRegion:$r){id name}}}', { n: g.name, s: slug(g.server), r: slug(g.region) });
      g = d.guildData.guild; if (!g) throw new Error('That guild was not found on Warcraft Logs.');
    }
    const d = await this.q('query($g:Int!){reportData{reports(guildID:$g,limit:10){data{region{slug} guild{name} masterData{actors(type:"Player"){name server subType}}}}}}', { g: g.id });
    const seen = new Map(); let name = g.name;
    for (const r of d.reportData.reports.data) {
      name ||= r.guild?.name;
      for (const a of r.masterData?.actors || []) if (a.subType === 'Warrior') {
        const p = { name: a.name, server: a.server, region: r.region?.slug?.toLowerCase() || 'us' }, k = playerKey(p);
        if (!seen.has(k)) seen.set(k, { ...p, raids: 0 }); seen.get(k).raids++;
      }
    }
    return { name: name || 'your guild', list: [...seen.values()].sort((a, b) => b.raids - a.raids || a.name.localeCompare(b.name)) };
  }
  async top(encounter) {
    const d = await this.q(`query($e:Int!){worldData{encounter(id:$e){name characterRankings(className:"Warrior",specName:"Fury",metric:dps)}}}`, { e: encounter });
    const r = d.worldData.encounter?.characterRankings;
    if (!r || r.error) throw new Error(r?.error || `No rankings for encounter ${encounter}.`);
    return (r.rankings || []).filter(x => x.report?.code && x.report?.fightID);
  }
  async limit() { return (await this.q('{rateLimitData{limitPerHour pointsSpentThisHour pointsResetIn}}')).rateLimitData; }
}

// Sign-in for the page: OAuth with PKCE, so no secret is in the browser.
const b64 = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function connect(clientId, redirect) {
  const v = b64(crypto.getRandomValues(new Uint8Array(64))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('pkce', JSON.stringify({ v, state }));
  const ch = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
  location.href = `${HOST}/oauth/authorize?` + new URLSearchParams({ client_id: clientId, code_challenge: ch, code_challenge_method: 'S256', state, redirect_uri: redirect, response_type: 'code' });
}
export async function finishConnect(clientId, redirect) {
  const q = new URLSearchParams(location.search); if (!q.get('code')) return null;
  const p = JSON.parse(sessionStorage.getItem('pkce') || 'null'); sessionStorage.removeItem('pkce');
  history.replaceState(null, '', location.pathname);
  if (!p || p.state !== q.get('state')) throw new Error('The sign-in did not match this browser tab. Connect again.');
  const r = await fetch(`${HOST}/oauth/token`, { method: 'POST', body: new URLSearchParams({ client_id: clientId, code_verifier: p.v, redirect_uri: redirect, grant_type: 'authorization_code', code: q.get('code') }) });
  if (!r.ok) throw new Error(`Warcraft Logs refused the sign-in (${r.status}).`);
  const j = await r.json(); return { token: j.access_token, until: Date.now() + (j.expires_in || 3600) * 1000 };
}
