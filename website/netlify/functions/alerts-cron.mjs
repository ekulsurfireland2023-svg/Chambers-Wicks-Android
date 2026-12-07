// Chambers Wicks — the alert robot's clock. Runs every minute on Netlify, even when your phone is off:
//  • price and candle-close alerts (every minute)
//  • Cipher B divergences on every watchlist coin — 1m and 3m every minute; every other timeframe the minute its candle closes, plus a safety check every 5 minutes
import { getStore } from "@netlify/blobs";
import { extrasRun, scalpRun, resetRun, inQuiet, localNow, batch3, resetRun3, batch4 } from "../lib/extras.mjs";
import { TF, BIN, fmt, push, klines, divergences, DIV_TF, TFNAME, cwConf, cwLevels, formingDivs, spikeCheck, headlines, newsFor } from "../lib/cw.mjs";

async function priceAlerts(st, u, now, get) {
  const fired = [];
  for (const a of u.alerts || []) {
    if (!a.on) continue; const sym = String(a.base || "").toUpperCase(); if (!sym) continue;
    let hit = false, price = null;
    if (a.type === "close") {
      const s = TF[a.tf]; if (!s) continue; const k = await get(sym, BIN[a.tf] || a.tf, 30); if (!k || k.length < 3) continue;
      const cb = k[k.length - 2], closedAt = cb.t + s; if (now - closedAt > 75 || now < closedAt) continue;
      hit = a.cond === "down" ? cb.c < a.value : cb.c > a.value;
      if (hit && a.vol) { const prev = k.slice(-22, -2), avg = prev.reduce((x, y) => x + y.v, 0) / prev.length; hit = cb.v > 1.5 * avg }
      price = cb.c;
    } else {
      const k = await get(sym, "1m", 3); if (!k || k.length < 3) continue; const pc = k[0].c, c = k[1], L = a.value; price = c.c;
      hit = a.cond === "up" ? pc < L && c.h >= L : a.cond === "down" ? pc > L && c.l <= L : a.cond === "gt" ? c.c > L && pc <= L : a.cond === "lt" ? c.c < L && pc >= L : (pc < L && c.h >= L) || (pc > L && c.l <= L);
    }
    if (!hit || (a.last && now - a.last < 55)) continue;
    a.last = now; if (a.freq !== "every") a.on = 0;
    const what = a.what || a.msg || a.desc || "Alert triggered", ts = Math.floor(now);
    const nurl = "/?sym=" + encodeURIComponent(a.sym || sym) + "&tf=" + encodeURIComponent(a.ctf || a.tf || "") + "&an=" + encodeURIComponent(what) + "&ap=" + encodeURIComponent(price) + "&at=" + ts + "&ai=" + encodeURIComponent(a.id || "");
    for (const sb of u.subs || []) { const s = await push(st, sb, { tf: a.type === "close" ? a.tf : "", title: (a.type === "close" ? "" : "Price · ") + (a.title || (sym + "USDT")), body: what, tag: "cw-" + a.id + "-" + ts, url: nurl, ts: ts * 1000 }); if (s === 404 || s === 410) sb.dead = 1 }
    fired.push({ id: a.id, t: ts, m: (a.msg || a.desc || `${sym} alert`) + ` · now ${fmt(price)}`, p: price });
  }
  return fired;
}


// Formations: bull & bear flags on 1h, 4h and daily for every watchlist coin (every 15 minutes) — same rules as the app
function fmFind(B) { const n = B.length; if (n < 60) return null; const H = B.map(b => b.h), L = B.map(b => b.l), C = B.map(b => b.c), V = B.map(b => b.v || 0);
  const tr = []; for (let i = 1; i < n; i++) tr.push(Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1]))); const atr = tr.slice(-30).reduce((a, b) => a + b, 0) / 30; if (!(atr > 0)) return null;
  const reg = a => { const m = a.length, mx = (m - 1) / 2, my = a.reduce((x, y) => x + y, 0) / m; let nu = 0, de = 0; for (let i = 0; i < m; i++) { nu += (i - mx) * (a[i] - my); de += (i - mx) ** 2 } const k = de ? nu / de : 0; return { k, b: my - k * mx } };
  let best = null;
  for (const bull of [true, false]) for (let fl = 5; fl <= 22; fl++) { const f0 = n - fl; if (f0 < 15) continue;
    for (let pl = 3; pl <= 12; pl++) { const p0 = f0 - pl; if (p0 < 5) continue; const base = bull ? Math.min(...L.slice(p0, p0 + 2)) : Math.max(...H.slice(p0, p0 + 2)), tip = bull ? Math.max(...H.slice(f0 - 2, f0 + 1)) : Math.min(...L.slice(f0 - 2, f0 + 1)), pole = bull ? tip - base : base - tip;
      if (!(pole > 3.2 * atr) || pole / base < .025) continue; const fh = H.slice(f0, n), flo_ = L.slice(f0, n), fhi = Math.max(...fh), flo = Math.min(...flo_); const retr = bull ? (tip - flo) / pole : (fhi - tip) / pole; if (retr > .55 || retr < .08) continue; if (bull ? fhi > tip * 1.004 : flo < tip * .996) continue;
      const up = reg(fh), lo = reg(flo_), slope = (up.k + lo.k) / 2; if (bull ? slope > atr * .15 : slope < -atr * .15) continue; const width = Math.abs((up.b + up.k * (fl - 1)) - (lo.b + lo.k * (fl - 1))); if (width > pole * .6) continue;
      const vp = V.slice(p0, f0).reduce((a, b) => a + b, 0) / pl, vf = V.slice(f0, n).reduce((a, b) => a + b, 0) / fl, ema = C.slice(-50).reduce((a, b) => a + b, 0) / Math.min(50, n);
      let sc = 3; sc += Math.min(2, (pole / atr - 3) / 3); sc += retr < .38 ? 1.5 : retr < .5 ? .8 : 0; sc += vf < vp * .7 ? 1.5 : vf < vp ? .7 : 0; sc += width < pole * .35 ? 1 : 0; sc += (bull ? C[n - 1] > ema : C[n - 1] < ema) ? 1 : 0;
      const upNow = up.b + up.k * fl, loNow = lo.b + lo.k * fl, last = C[n - 1], broke = bull ? last > upNow : last < loNow; if (broke) sc += 1; if (bull ? last < loNow * .995 : last > upNow * 1.005) continue;
      sc = Math.max(1, Math.min(10, Math.round(sc))); const brk = tip, tgt = bull ? flo + pole : fhi - pole, broke2 = bull ? last > tip : last < tip; const o = { bull, sc, broke: broke2, brk, tgt, pole, t1: B[f0].t }; if (!best || o.sc > best.sc || (o.sc === best.sc && o.pole > best.pole)) best = o } }
  return best }
async function fmAlerts(st, u, now, get, minute) {
  if (minute % 15 !== 0 || !(u.wl || []).length || !(u.subs || []).length) return false; u.fmSeen = u.fmSeen || {}; let changed = false;
  for (const [sym, base] of u.wl.slice(0, 25)) for (const [tf, bin] of [["1h", "1h"], ["4h", "4h"], ["1D", "1d"]]) {
    try { const k = await get(base, bin, 200); if (!k || k.length < 60) continue; const f = fmFind(k); if (!f || f.sc < 7) continue; const key = sym + "|" + tf + "|" + f.t1; if (u.fmSeen[key]) continue; u.fmSeen[key] = now; changed = true;
      const coin = String(sym).replace(/^[A-Z]+:/, "").replace(/(USDT|USDC|USD)(\.P)?$/, ""), pc = ((f.tgt / f.brk - 1) * 100).toFixed(1);
      for (const sb of u.subs) { const s = await push(st, sb, { tf, title: `⚑ ${coin} ${f.bull ? "bull" : "bear"} flag ${f.broke ? "breaking out" : "forming"} · ${f.sc}/10`, body: `Target ${fmt(f.tgt)} (${f.bull ? "+" : ""}${pc}%). Tap to see it on the chart.`, tag: "fm-" + sym + "-" + tf, url: "/?sym=" + encodeURIComponent(sym) + "&tf=" + encodeURIComponent(tf), ts: now * 1000 }); if (s === 404 || s === 410) sb.dead = 1 }
      u.subs = u.subs.filter(x => !x.dead) } catch (e) { } }
  for (const k in u.fmSeen) if (now - u.fmSeen[k] > 7 * 86400) delete u.fmSeen[k];
  return changed }
async function divAlerts(st, u, now, get, minute) {
  if (u.divs === false || !(u.wl || []).length || !(u.subs || []).length) return false;
  u.seen = u.seen || {}; const first = !u.divInit; let changed = false; const lvCache = {};
  const want = Array.isArray(u.divTfs) && u.divTfs.length ? new Set(u.divTfs) : null;
  for (const [sym, base] of u.wl) for (const [tf, bin, lim, every] of DIV_TF) {
    const tfm = { "5m": 5, "15m": 15, "30m": 30, "1h": 60, "2h": 120, "4h": 240, "12h": 720, "1D": 1440 }[tf]; const justClosed = tfm && (minute % tfm === 0 || minute % tfm === 1);
    if ((minute % every && !justClosed) || (want && !want.has(tf))) continue;
    const k = await get(base, bin, lim); if (!k || k.length < 90) continue;
    const cl = k.slice(0, -1), H = cl.map(b => b.h), L = cl.map(b => b.l), Cc = cl.map(b => b.c), zones = (u.zones || {})[sym] || null;
    // ◷ a divergence building right now at a strong confluence zone (not confirmed yet)
    try { const coinF = String(sym).replace(/^[A-Z]+:/, "").replace(/(USDT|USDC|USD)(\.P)?$/, "");
      if (!lvCache[base]) { const [h1, h4, dd, ww] = await Promise.all([get(base, "1h", 200), get(base, "4h", 300), get(base, "1d", 300), get(base, "1w", 300)]); try { lvCache[base] = cwLevels({ H1: h1 || [], H4: h4 || [], D: dd || [], W: ww || [] }) } catch (e) { lvCache[base] = [] } }
      for (const f of formingDivs(k, zones, lvCache[base])) { const key = sym + "|" + tf + "|f" + (f.bull ? "b" : "s") + "|" + f.tp; if (u.seen[key]) continue; u.seen[key] = Math.floor(now); changed = true; if (first) continue;
        const why = []; if (f.conf.gp) why.push("golden pocket"); if (f.conf.sr) why.push(f.bull ? "support" : "resistance"); for (const x of f.conf.lv || []) why.push(x.name);
        for (const sb of u.subs) { const s = await push(st, sb, { tf, title: `◷ ${coinF} ${f.bull ? "bullish" : "bearish"} divergence forming · ${f.conf.score}/10`, body: `Not confirmed yet — building at ${why.join(", ")}. Worth a look.`, tag: "cbdf-" + sym + "-" + tf, url: "/?sym=" + encodeURIComponent(sym) + "&tf=" + encodeURIComponent(tf) + "&div=1&b=" + (f.bull ? 1 : 0), ts: now * 1000 }); if (s === 404 || s === 410) sb.dead = 1 } } } catch (e) { }
    for (const d of divergences(k, 2)) {
      const key = sym + "|" + tf + "|" + (d.bull ? "b" : "s") + "|" + d.tq; if (u.seen[key]) continue; u.seen[key] = Math.floor(now); changed = true; if (first) continue;
      if (!lvCache[base]) { const [h1, h4, dd, ww] = await Promise.all([get(base, "1h", 200), get(base, "4h", 300), get(base, "1d", 300), get(base, "1w", 300)]); try { lvCache[base] = cwLevels({ H1: h1 || [], H4: h4 || [], D: dd || [], W: ww || [] }) } catch (e) { lvCache[base] = [] } }
      const cf = cwConf(H, L, Cc, d.q, d.bull, zones, lvCache[base], cl.length > 1 ? cl[cl.length - 1].t - cl[cl.length - 2].t : 3600); if (u.confOnly && cf.n < 2) continue;
      const word = (d.hid ? "Hidden " : "") + (d.bull ? (d.hid ? "bullish" : "Bullish") : (d.hid ? "bearish" : "Bearish")), coin = String(sym).replace(/^[A-Z]+:/, "").replace(/(USDT|USDC|USD)(\.P)?$/, "");
      let title = `${d.bull ? "▲" : "▼"} ${coin} ${word} divergence · ${TFNAME[tf]}`, body = `Cipher B shows ${word.toLowerCase()} divergence on the ${TFNAME[tf]} chart. Tap to open it.`;
      if (cf.n >= 2) { const why = [`Cipher B ${word.toLowerCase()} divergence`]; if (cf.gp) why.push(`golden pocket ${fmt(cf.gp.lo)}–${fmt(cf.gp.hi)}${cf.gp.src === "yours" ? " (your fib)" : ""}`); if (cf.sr) why.push(`${d.bull ? "support" : "resistance"} ${fmt(cf.sr.p)}${cf.sr.src === "yours" ? " (your line)" : cf.sr.touches ? ` (${cf.sr.touches} touches)` : ""}`);
        for (const x of cf.lv || []) why.push(`${x.name} ${fmt(x.p)}`);
        title = `★ ${cf.score}/10 · ${coin} ${word} confluence · ${TFNAME[tf]}`; body = why.join(" + ") + ". Tap to open it." }
      for (const sb of u.subs) { const s = await push(st, sb, { title, body, tf, tag: "cbd-" + sym + "-" + tf, url: "/?sym=" + encodeURIComponent(sym) + "&tf=" + encodeURIComponent(tf) + "&div=1&b=" + (d.bull ? 1 : 0), ts: now * 1000 }); if (s === 404 || s === 410) sb.dead = 1 }
    }
  }
  const cut = now - 14 * 86400; for (const k in u.seen) if (u.seen[k] < cut) { delete u.seen[k]; changed = true }
  if (first) { u.divInit = 1; changed = true }
  return changed;
}

// ▲ big moves on watchlist coins (news switched on) → push with the matching headline, every 5 minutes
let HL = null;
async function spikeAlerts(st, u, now, get, minute) {
  if (minute % 5 || !(u.news || []).length || !(u.subs || []).length) return false;
  u.spk = u.spk || {}; let changed = false;
  for (const [sym, base, name] of u.news) {
    const sp = spikeCheck(await get(base, "5m", 200)); if (!sp) continue;
    const prev = u.spk[sym]; if (prev && now - prev.t < 7200 && !(Math.sign(prev.pct) === Math.sign(sp.pct) && Math.abs(sp.pct) >= Math.abs(prev.pct) + 4)) continue;
    u.spk[sym] = { t: Math.floor(now), pct: +sp.pct.toFixed(2) }; changed = true;
    if (!HL) HL = headlines(); const hits = newsFor(await HL, base, name);
    const up = sp.pct > 0, coin = String(sym).replace(/^[A-Z]+:/, "").replace(/(USDT|USDC|USD)(\.P)?$/, "");
    const title = `${up ? "▲" : "▼"} ${coin} ${up ? "+" : ""}${sp.pct.toFixed(1)}% in ${sp.win} · now ${fmt(sp.px)}`;
    const body = hits.length ? `Possible reason — ${hits[0].src}: “${hits[0].title}”. Tap for the full story + X.` : `No headline yet on the big news sites. Tap and the app will check the news and X for why.`;
    for (const sb of u.subs) { const s = await push(st, sb, { title, body, tag: "spk-" + sym, url: "/?sym=" + encodeURIComponent(sym) + "&why=1", ts: now * 1000 }); if (s === 404 || s === 410) sb.dead = 1 }
  }
  for (const k in u.spk) if (now - u.spk[k].t > 86400) { delete u.spk[k]; changed = true }
  return changed;
}

export default async () => {
  HL = null; resetRun(); resetRun3();
  const st = getStore("cw-alerts"), now = Date.now() / 1000, minute = Math.floor(now / 60), t0 = Date.now();
  const idx = (await st.get("users", { type: "json" })) || [], cache = new Map();
  const get = (sym, iv, lim) => { const k = sym + iv + lim; if (!cache.has(k)) cache.set(k, klines(sym, iv, lim)); return cache.get(k) };
  const doDivs = true;
  { // warm the price cache for every watchlist coin in parallel so the run stays well inside the time limit
    const want = new Set(); for (const key of idx) { const u = await st.get("u:" + key, { type: "json" }); if (u && u.divs !== false && (u.subs || []).length) for (const [, b] of u.wl || []) want.add(b); for (const b of (u.scalpWl || []).slice(0, 30)) want.add(b) }
    const jobs = []; for (const b of want) for (const [, bin, lim, every] of DIV_TF) if (minute % every === 0) jobs.push([b, bin, lim]);
    let i = 0; await Promise.all(Array.from({ length: 12 }, async () => { while (i < jobs.length && Date.now() - t0 < 20000) { const j = jobs[i++]; await get(...j) } }));
  }
  // YouTube: tell everyone the moment Crypto Banter or Blockchain Backer go live (checked every 2 minutes)
  if (minute % 2 === 0) try {
    const YT = [["UCN9Nj4tjXbVTLYWN0EKly_Q", "Crypto Banter"], ["UCia6oYbLKo8fLOguATpACmA", "Blockchain Backer"], ["UCRvqjQPSeaWn-uEx-w0XOIg", "Benjamin Cowen"]];
    const H = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", cookie: "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20210328-17-p0.en+FX+999" };
    const tx = async u => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000); try { const r = await fetch(u, { headers: H, signal: ac.signal }); return r.ok ? await r.text() : "" } catch (e) { return "" } finally { clearTimeout(t) } };
    const seen = (await st.get("ytlive", { type: "json" })) || {}; let ch = false;
    await Promise.all(YT.map(async ([id, name]) => {
      const h = await tx(`https://www.youtube.com/channel/${id}/live`); let vid = null;
      if (/"isLiveNow":true/.test(h)) { const m = h.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || h.match(/"videoDetails":\{"videoId":"([\w-]{11})"/); vid = m ? m[1] : null }
      if (!vid || seen[id] === vid) return; seen[id] = vid; ch = true;
      for (const key of idx) { const u = await st.get("u:" + key, { type: "json" }); if (!u || !(u.subs || []).length) continue; let dirty = false;
        for (const sb of u.subs) { const s = await push(st, sb, { title: `● ${name} is LIVE`, body: "A live stream is playing now — tap to watch in Market Pulse", tag: "ytlive-" + id, url: "/?pulse=1", ts: Date.now() }); if (s === 404 || s === 410) { sb.dead = 1; dirty = true } }
        if (dirty) { u.subs = u.subs.filter(x => !x.dead); await st.setJSON("u:" + key, u) } }
    }));
    if (ch) await st.setJSON("ytlive", seen);
  } catch (e) { }
  for (const key of idx) {
    if (Date.now() - t0 > 24000) break;
    try {
      const u = await st.get("u:" + key, { type: "json" }); if (!u) continue;
      const Q = globalThis.__cwQ = { on: inQuiet(u, localNow(u.tz)), held: u.held || [], seen: new Set((u.held || []).map(x => x.title)), log: [] };
      const fired = await priceAlerts(st, u, now, get); let changed = fired.length > 0;
      if (doDivs && await divAlerts(st, u, now, get, minute)) changed = true;
      try { if (await spikeAlerts(st, u, now, get, minute)) changed = true } catch (e) { }
      try { if (await fmAlerts(st, u, now, get, minute)) changed = true } catch (e) { }
      try { if (await extrasRun(st, u, now, get, minute)) changed = true } catch (e) { }
      try { if (await scalpRun(st, u, now, get, minute)) changed = true } catch (e) { }
      try { const X = u.extras || {}, on = k => X[k] !== false, allp = async (st_, u_, msg) => { for (const sb of u_.subs || []) { const s = await push(st_, sb, msg); if (s === 404 || s === 410) sb.dead = 1 } };
        if ((u.subs || []).length && await batch3(st, u, now, get, minute, localNow(u.tz), allp, on)) changed = true; if ((u.subs || []).length && await batch4(st, u, now, get, minute, localNow(u.tz), allp, on)) changed = true } catch (e) { }
      if (Q.held.length !== (u.held || []).length) { u.held = Q.held.slice(-60); changed = true }
      if (Q.log.length) { u.x = u.x || {}; u.x.sigWeek = (u.x.sigWeek || 0) + Q.log.filter(t => /^cbd/.test(t)).length; changed = true }
      globalThis.__cwQ = null;
      if (changed) {
        u.subs = (u.subs || []).filter(x => !x.dead); await st.setJSON("u:" + key, u);
        if (fired.length) { const f = (await st.get("f:" + key, { type: "json" })) || []; await st.setJSON("f:" + key, f.concat(fired).slice(-100)) }
      }
    } catch (e) { }
  }
};
export const config = { schedule: "* * * * *" };
