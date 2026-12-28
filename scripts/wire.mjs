// WoWSims takes requests in protobuf's binary form. This writes them from the plain request core/sim.js builds.
import protobuf from 'protobufjs';
import { createRequire } from 'node:module'; import { dirname, join } from 'node:path';
const google = join(dirname(createRequire(import.meta.url).resolve('protobufjs')), '');
// The JSON name of a field drops every underscore. protobufjs keeps those before a digit.
const jsonName = n => n.replace(/_([a-zA-Z0-9])/g, (_, c) => c.toUpperCase());

export async function wire(dir) {
  const root = new protobuf.Root(); root.resolvePath = (_, t) => t.startsWith('google/') ? join(google, t) : join(dir, t.split('/').pop());
  await root.load('api.proto', { keepCase: true });
  const Req = root.lookupType('proto.RaidSimRequest'), Res = root.lookupType('proto.RaidSimResult');
  // To the schema's own names. Throws on a name the engine no longer knows, so a change there cannot skew sims unseen.
  const fit = (type, o, path = '') => {
    const by = new Map(type.fieldsArray.map(f => [jsonName(f.name), f])), out = {};
    for (const [k, v] of Object.entries(o)) {
      const f = by.get(k); if (!f) throw new Error(`WoWSims no longer takes ${path}${k}`);
      const t = f.resolve().resolvedType, one = x => t instanceof protobuf.Type ? fit(t, x, `${path}${k}.`) : x;
      out[f.name] = v == null ? v : f.map ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, one(b)])) : f.repeated ? v.map(one) : one(v);
    }
    return out;
  };
  return { encode: q => Req.encode(Req.fromObject(fit(Req, q))).finish(), result: bytes => { const r = Res.toObject(Res.decode(bytes), { defaults: true, enums: String, longs: String }); return { dps: r.raid_metrics?.dps?.avg, error: r.error?.message }; }, back: b => Req.toObject(Req.decode(b), { enums: String, longs: String }) };
}
