// Warcraft Logs official API (GraphQL v2). Used by the page (signed-in visitor) and by the daily job (app key).
import { BOSS_BY_ID } from './bosses.js';
export const HOST = 'https://forever.warcraftlogs.com';
const TYPE = { 0: 'miss', 1: 'hit', 2: 'crit', 3: 'hit', 4: 'block', 5: 'crit', 6: 'glance', 7: 'dodge', 8: 'parry', 10: 'immune' };

export function parseLink(s) {
  const m = /reports\/((?:a:)?[A-Za-z0-9]{16})/.exec(s) || /^\s*((?:a:)?[A-Za-z0-9]{16})\s*$/.exec(s);
  if (!m) return null;
  const q = k => new RegExp(`[?&#]${k}=([\\w-]+)`).exec(s)?.[1];
  return { code: m[1], fight: q('fight') || null, source: Number(q('source')) || null };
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
    const d = await this.q(`query($c:String!){reportData{report(code:$c){title fights(killType:Encounters){id encounterID name kill startTime endTime friendlyPlayers} masterData{actors(type:"Player"){id name server subType}}}}}`, { c: code });
    const r = d.reportData.report; if (!r) throw new Error('That report was not found, or it is private.');
    return { code, title: r.title, fights: r.fights.filter(f => BOSS_BY_ID.has(f.encounterID)), warriors: r.masterData.actors.filter(a => a.subType === 'Warrior') };
  }
  async events(code, fight, source, type) {
    const out = []; let start = fight.startTime;
    while (start != null) {
      const d = await this.q(`query($c:String!,$f:[Int],$s:Int,$a:Float,$b:Float){reportData{report(code:$c){events(fightIDs:$f,sourceID:$s,startTime:$a,endTime:$b,dataType:${type},limit:10000,includeResources:${type === 'Casts'},useAbilityIDs:true,useActorIDs:true){data nextPageTimestamp}}}}`, { c: code, f: [fight.id], s: source, a: start, b: fight.endTime });
      const e = d.reportData.report.events; out.push(...e.data); start = e.nextPageTimestamp ?? null;
    }
    return out;
  }
  /** One player's fight in the shape core/score.js reads. */
  async fight(code, fight, actor) {
    const s = fight.startTime;
    const [c, h, d] = [await this.events(code, fight, actor.id, 'Casts'), await this.events(code, fight, actor.id, 'DamageDone'), await this.deaths(code, fight, actor.id)];
    const rage = e => { const r = e.resourceActor === 1 && e.classResources?.find(x => x.type === 1); return r ? (r.max >= 1000 ? r.amount / 10 : r.amount) : null; };
    const dur = fight.endTime - s;
    return {
      boss: fight.encounterID, name: BOSS_BY_ID.get(fight.encounterID)?.name || fight.name, player: actor.name, kill: !!fight.kill, dur,
      link: `${HOST}/reports/${code}?fight=${fight.id}&type=damage-done&source=${actor.id}`,
      casts: c.filter(e => e.type === 'cast' && e.sourceID === actor.id).map(e => ({ t: e.timestamp - s, id: e.abilityGameID, rage: rage(e) })),
      hits: h.filter(e => e.type === 'damage' && e.sourceID === actor.id).map(e => ({ t: e.timestamp - s, id: e.abilityGameID, type: TYPE[e.hitType] || 'hit', amt: e.amount || 0, tgt: `${e.targetID}.${e.targetInstance || 1}` })),
      death: d != null && d < dur - 1500 ? d : null,
    };
  }
  async deaths(code, fight, id) {
    const d = await this.q(`query($c:String!,$f:[Int],$t:Int,$a:Float,$b:Float){reportData{report(code:$c){events(fightIDs:$f,targetID:$t,startTime:$a,endTime:$b,dataType:Deaths){data}}}}`, { c: code, f: [fight.id], t: id, a: fight.startTime, b: fight.endTime });
    const e = d.reportData.report.events.data.find(x => x.type === 'death' && x.targetID === id);
    return e ? e.timestamp - fight.startTime : null;
  }
  async top(encounter) {
    const d = await this.q(`query($e:Int!){worldData{encounter(id:$e){name characterRankings(className:"Warrior",specName:"Fury",metric:dps)}} rateLimitData{limitPerHour pointsSpentThisHour pointsResetIn}}`, { e: encounter });
    const r = d.worldData.encounter?.characterRankings;
    if (!r || r.error) throw new Error(r?.error || `No rankings for encounter ${encounter}.`);
    return { list: (r.rankings || []).filter(x => x.report?.code && x.report?.fightID), limit: d.rateLimitData };
  }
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
