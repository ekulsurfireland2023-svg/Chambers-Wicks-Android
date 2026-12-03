// Chambers Wicks — the alert robot's front door. The app tells it your alerts + watchlist, and which devices to buzz.
import { getStore } from "@netlify/blobs";
import { json, CORS, push, vapidKeys } from "../lib/cw.mjs";
export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const st = getStore("cw-alerts"), url = new URL(req.url), p = url.pathname.replace(/^\/api\/alerts/, "") || "/";
  const addUser = async key => { const idx = (await st.get("users", { type: "json" })) || []; if (!idx.includes(key)) { idx.push(key); await st.setJSON("users", idx.slice(-30)) } };
  if (p === "/" || p === "/ping") return json({ ok: true, service: "Chambers Wicks alert robot", time: new Date().toISOString() });
  if (p === "/vapid") return json({ ok: true, key: (await vapidKeys(st)).pub });
  if (p === "/sync" && req.method === "POST") {
    const b = await req.json().catch(() => null); if (!b || !b.key || String(b.key).length < 16) return json({ ok: false, error: "bad request" }, 400);
    const alerts = (b.alerts || []).slice(0, 60).map(a => ({ id: a.id, base: a.base, type: a.type === "close" ? "close" : "price", cond: a.cond, value: +a.value, tf: a.tf, vol: !!a.vol, freq: a.freq, msg: String(a.msg || "").slice(0, 160), desc: String(a.desc || "").slice(0, 160), title: String(a.title || "").slice(0, 80), what: String(a.what || "").slice(0, 200), sym: String(a.sym || "").slice(0, 30), ctf: a.ctf, on: a.on ? 1 : 0 }));
    const old = (await st.get("u:" + b.key, { type: "json" })) || {};
    const keep = new Map((old.alerts || []).map(a => [a.id, a.last])); for (const a of alerts) if (keep.get(a.id)) a.last = keep.get(a.id);
    const wl = Array.isArray(b.wl) ? b.wl.slice(0, 40).filter(x => Array.isArray(x) && /^[A-Z0-9]{2,15}$/.test(String(x[1] || "").toUpperCase())).map(x => [String(x[0]).slice(0, 30), String(x[1]).toUpperCase()]) : (old.wl || []);
    const news = Array.isArray(b.news) ? b.news.slice(0, 40).filter(x => Array.isArray(x) && /^[A-Z0-9]{2,15}$/.test(String(x[1] || "").toUpperCase())).map(x => [String(x[0]).slice(0, 30), String(x[1]).toUpperCase(), String(x[2] || "").slice(0, 40)]) : (old.news || []);
    const TFK = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "12h", "1D", "1W"];
    const divTfs = Array.isArray(b.divTfs) ? b.divTfs.filter(t => TFK.includes(t)) : (old.divTfs || null);
    const num = v => +v, okn = v => isFinite(v) && v > 0, zones = {};
    if (b.zones && typeof b.zones === "object") for (const [sym, z] of Object.entries(b.zones).slice(0, 40)) {
      const lv = (z.lv || []).map(num).filter(okn).slice(0, 30), gp = (z.gp || []).filter(g => Array.isArray(g) && okn(+g[0]) && okn(+g[1])).map(g => [+g[0], +g[1]]).slice(0, 30);
      if (lv.length || gp.length) zones[String(sym).slice(0, 30)] = { lv, gp } }
    await st.setJSON("u:" + b.key, Object.assign(old, { subs: old.subs || [], alerts, wl, divs: b.divs !== false, divTfs, confOnly: !!b.confOnly, news,
      scores: b.scores && typeof b.scores === "object" ? Object.fromEntries(Object.entries(b.scores).slice(0, 60).map(([k, v]) => [String(k).slice(0, 30), Math.max(0, Math.min(99, +v || 0))])) : (old.scores || null),
      plans: Array.isArray(b.plans) ? b.plans.slice(0, 30).map(p => { const o = (old.plans || []).find(x => x.id === p.id) || {}; return { id: String(p.id).slice(0, 20), base: String(p.base || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15), side: p.side === "short" ? "short" : "long", entry: +p.entry, stop: +p.stop, tp: +p.tp, state: o.state || p.state || "wait", openAt: o.openAt, result: o.result, pnl: o.pnl } }).filter(p => p.base && p.entry > 0 && p.stop > 0 && p.tp > 0) : (old.plans || []),
      scalpWl: Array.isArray(b.scalpWl) ? b.scalpWl.map(x => String(x).toUpperCase().replace(/[^A-Z0-9]/g, "")).filter(Boolean).slice(0, 30) : (old.scalpWl || []),
      acct: +b.acct > 0 ? +b.acct : (old.acct || 0), riskPct: +b.riskPct > 0 ? Math.min(10, +b.riskPct) : (old.riskPct || 1),
      pf: Array.isArray(b.pf) ? b.pf.slice(0, 60).map(x => [String(x[0]).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15), +x[1] || 0]).filter(x => x[0] && x[1] > 0) : (old.pf || []), pfDrop: +b.pfDrop > 0 ? +b.pfDrop : (old.pfDrop || 8),
      card: old.card,
      quiet: b.quiet ? { on: !!b.quiet.on, from: +b.quiet.from || 23, to: +b.quiet.to || 7 } : (old.quiet || null),
      extras: b.extras && typeof b.extras === "object" ? b.extras : (old.extras || null), briefH: b.briefH != null ? +b.briefH : (old.briefH ?? 8), tz: b.tz || old.tz || "Europe/Dublin",
      held: old.held, planLog: old.planLog, x: old.x, spk: old.spk,
      zones: b.zones ? zones : (old.zones || {}), at: Date.now() }));
    await addUser(b.key); return json({ ok: true, count: alerts.filter(a => a.on).length, watching: wl.length });
  }
  if (p === "/sub" && req.method === "POST") {
    const b = await req.json().catch(() => null); if (!b || !b.key || !b.sub || !b.sub.endpoint || !b.sub.keys) return json({ ok: false, error: "bad request" }, 400);
    const u = (await st.get("u:" + b.key, { type: "json" })) || { alerts: [], subs: [] };
    u.subs = (u.subs || []).filter(x => x.endpoint !== b.sub.endpoint && x.endpoint !== b.old); u.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys, name: String(b.name || "device").slice(0, 40), at: Date.now() }); u.subs = u.subs.slice(-6);
    await st.setJSON("u:" + b.key, u); await addUser(b.key); return json({ ok: true, devices: u.subs.length });
  }
  if (p === "/state") {
    const key = url.searchParams.get("key"); if (!key) return json({ ok: false }, 400);
    const f = (await st.get("f:" + key, { type: "json" })) || []; if (f.length) await st.delete("f:" + key); return json({ ok: true, fired: f });
  }
  if (p === "/score") { const key = url.searchParams.get("key"); if (!key) return json({ ok: false }, 400); const u = (await st.get("u:" + key, { type: "json" })) || {};
    return json({ ok: true, card: (u.card || []).slice(-300), plans: u.plans || [], planLog: (u.planLog || []).slice(-100) }) }
  if (p === "/test" && req.method === "POST") {
    const b = await req.json().catch(() => ({})); const u = b.key ? await st.get("u:" + b.key, { type: "json" }) : null;
    if (!u || !(u.subs || []).length) return json({ ok: false, error: "No devices connected yet" });
    const res = []; for (const sb of u.subs) res.push(await push(st, sb, { title: "✓ 24/7 alerts are working", body: "Your alert robot can reach this device — alerts and divergences will arrive even when the app is closed.", tag: "cw-test", url: "/" }));
    return json({ ok: res.some(x => x >= 200 && x < 300), devices: u.subs.length, results: res });
  }
  return json({ ok: false, error: "not found" }, 404);
};
export const config = { path: ["/api/alerts", "/api/alerts/*"] };
