// Chambers Wicks robot extras: morning briefing, quiet hours, open-interest spikes, funding extremes,
// score changes, trade-plan tracking, weekly report, Bitcoin yearly high / low breaks.
import { push, fmt, headlines, newsFor } from "./cw.mjs";
const FAPI = "https://fapi.binance.com";
const J = async (u, ms = 7000) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { signal: ac.signal }); if (!r.ok) return null; return await r.json() } catch (e) { return null } finally { clearTimeout(t) } };
export function localNow(tz = "Europe/Dublin") { const d = new Date(); const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }).formatToParts(d).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, h: +p.hour % 24, m: +p.minute, wd: p.weekday } }
export function inQuiet(u, L) { const q = u.quiet; if (!q || !q.on) return false; const a = +q.from, b = +q.to, h = L.h; return a > b ? (h >= a || h < b) : (h >= a && h < b) }
const all = async (st, u, msg) => { for (const sb of u.subs || []) { const s = await push(st, sb, msg); if (s === 404 || s === 410) sb.dead = 1 } };
const coin = s => String(s).replace(/^[A-Z]+:/, "").replace(/\.P(:.*)?$/, "").replace(/(USDT|USDC|USD)$/, "");
let PREM = null, T24 = null;
export async function extrasRun(st, u, now, get, minute) {
  if (!(u.subs || []).length) return false; const X = u.extras || {}, on = k => X[k] !== false, L = localNow(u.tz); let ch = false; u.x = u.x || {};
  const wl = (u.wl || []).map(x => x[1]).filter(Boolean).slice(0, 30);
  // ---- Bitcoin yearly high / low break (every 5 min)
  if (on("btcYear") && minute % 5 === 0) { try { const d = await get("BTC", "1d", 366); if (d && d.length > 200) { const prev = d.slice(0, -1), hi = Math.max(...prev.map(b => b.h)), lo = Math.min(...prev.map(b => b.l)), last = d[d.length - 1], c = last.c;
      const k = u.x.btcY || {}; if (last.h > hi && k.hi !== L.day) { k.hi = L.day; ch = true; await all(st, u, { title: `▲ Bitcoin broke its 1-year HIGH`, body: `BTC hit ${fmt(last.h)} — above the 12-month high of ${fmt(hi)}. Now ${fmt(c)}. Breakouts like this often bring momentum; watch for a retest of ${fmt(hi)} as support.`, tag: "btcy-hi-" + L.day, url: "/?sym=BTCUSDT&tf=1D", urgent: 1 }) }
      if (last.l < lo && k.lo !== L.day) { k.lo = L.day; ch = true; await all(st, u, { title: `▼ Bitcoin broke its 1-year LOW`, body: `BTC fell to ${fmt(last.l)} — below the 12-month low of ${fmt(lo)}. Now ${fmt(c)}. Expect volatility; a quick reclaim of ${fmt(lo)} would be a bullish fakeout, holding below is weak.`, tag: "btcy-lo-" + L.day, url: "/?sym=BTCUSDT&tf=1D", urgent: 1 }) }
      u.x.btcY = k } } catch (e) { } }
  // ---- Bitcoin big move (every 5 min): ±2% in 15 min or ±3% in an hour → why (news) — tap for the full story from the web and X
  if (on("btcMove") && minute % 5 === 0) { try { const k = await get("BTC", "5m", 200); if (k && k.length > 14) { const last = k[k.length - 1].c, p15 = (last / k[k.length - 3].o - 1) * 100, p60 = (last / k[k.length - 13].o - 1) * 100;
      const sp = Math.abs(p15) >= 2 ? { p: p15, w: "15 min" } : Math.abs(p60) >= 3 ? { p: p60, w: "1 hour" } : null;
      const pv = u.x.btcM; if (sp && !(pv && now - pv.t < 7200 && !(Math.sign(pv.p) === Math.sign(sp.p) && Math.abs(sp.p) >= Math.abs(pv.p) + 2))) { u.x.btcM = { t: now, p: sp.p }; ch = true; const up = sp.p > 0;
        let H = []; try { const all_ = await headlines(); H = newsFor(all_, "BTC", "Bitcoin"); if (!H.length) H = all_.filter(x => Date.now() - x.t < 6 * 3600e3).slice(0, 2) } catch (e) { }
        const why = H.length ? `Likely reason — ${H[0].src}: “${H[0].title}”${H[1] ? ` · Also: “${H[1].title}”` : ""}.` : "No headline yet on the big news sites.";
        await all(st, u, { title: `${up ? "▲" : "▼"} Bitcoin ${up ? "spiked" : "dropped"} ${up ? "+" : ""}${sp.p.toFixed(1)}% in ${sp.w} · now ${fmt(last)}`, body: `${why} Tap for the full story — the app checks the news and posts on X for why.`, tag: "btcm-" + Math.floor(now / 3600), url: "/?sym=BTCUSDT&why=1", urgent: 1 }) } } } catch (e) { } }
  // ---- volume + price spikes (every 5 min): last 5m candle volume ≥ 4× normal AND price moved ≥ 1.5%, or volume ≥ 8× on its own
  if (on("vol") && minute % 5 === 0) { u.x.vs = u.x.vs || {}; const coins = (u.scalpWl && u.scalpWl.length ? u.scalpWl : wl).slice(0, 30);
    await Promise.all(coins.map(async b => { const k = await get(b, "5m", 200); if (!k || k.length < 30) return; const c = k[k.length - 2], prev = k.slice(-23, -2), av = prev.reduce((a, x) => a + x.v, 0) / prev.length; if (!av) return;
      const vx = c.v / av, pm = (c.c / c.o - 1) * 100; if (!((vx >= 4 && Math.abs(pm) >= 1.5) || vx >= 8)) return; if (u.x.vs[b] && now - u.x.vs[b] < 3600) return; u.x.vs[b] = now; ch = true;
      const usd = c.v * c.c, up = pm >= 0;
      await all(st, u, { title: `${up ? "▲" : "▼"} ${b} volume spike ${vx.toFixed(1)}× · price ${up ? "+" : ""}${pm.toFixed(1)}% in 5 min`, body: `$${usd >= 1e6 ? (usd / 1e6).toFixed(1) + "M" : (usd / 1e3).toFixed(0) + "K"} traded in one 5-minute candle (normal ~${(av * c.c / 1e3).toFixed(0)}K). Now ${fmt(c.c)}. ${up ? "Big buyers stepping in" : "Big selling hitting the market"} — watch for follow-through or a fade.`, tag: "vol-" + b, url: `/?sym=${b}USDT&tf=5m` }) })) }
  // ---- open-interest spikes (every 5 min): OI ±10% in an hour
  if (on("oi") && minute % 5 === 0) { u.x.oi = u.x.oi || {}; await Promise.all(wl.slice(0, 20).map(async b => { const h = await J(`${FAPI}/futures/data/openInterestHist?symbol=${b}USDT&period=5m&limit=13`); if (!h || h.length < 13) return;
      const o0 = +h[0].sumOpenInterestValue, o1 = +h[12].sumOpenInterestValue, ch1 = (o1 / o0 - 1) * 100; if (Math.abs(ch1) < 10 || (u.x.oi[b] && now - u.x.oi[b] < 4 * 3600)) return; u.x.oi[b] = now; ch = true;
      const k = await get(b, "5m", 13); const pc = k && k.length > 12 ? (k[12].c / k[0].o - 1) * 100 : 0; const read = ch1 > 0 ? (pc >= 0 ? "new longs piling in with price — trend fuel, but squeeze risk if it stalls" : "shorts piling in as price drops — a squeeze up is possible if price turns") : (pc >= 0 ? "shorts closing (short squeeze)" : "longs closing / liquidated (flush)");
      await all(st, u, { title: `◆ ${b} open interest ${ch1 > 0 ? "+" : ""}${ch1.toFixed(1)}% in 1h`, body: `Price ${pc >= 0 ? "+" : ""}${pc.toFixed(1)}% · OI now $${(o1 / 1e6).toFixed(1)}M. Read: ${read}.`, tag: "oi-" + b, url: `/?sym=${b}USDT&tf=15m` }) })) }
  // ---- funding extremes (every 30 min): |rate| ≥ 0.05% per 8h
  if (on("funding") && minute % 30 === 0) { u.x.fd = u.x.fd || {}; if (!PREM) PREM = J(`${FAPI}/fapi/v1/premiumIndex`); const P = await PREM; if (Array.isArray(P)) { const m = new Map(P.map(x => [x.symbol, +x.lastFundingRate]));
      for (const b of wl) { const r = m.get(b + "USDT"); if (r == null || Math.abs(r) < 0.0005 || (u.x.fd[b] && now - u.x.fd[b] < 8 * 3600)) continue; u.x.fd[b] = now; ch = true;
        await all(st, u, { title: `◆ ${b} funding ${r > 0 ? "very high" : "very negative"} (${(r * 100).toFixed(3)}%)`, body: r > 0 ? "Longs are paying a lot — the trade is crowded long. Risk of a long squeeze / flush down." : "Shorts are paying a lot — crowded short. Risk of a short squeeze up.", tag: "fd-" + b, url: `/?sym=${b}USDT&tf=1h` }) } } }
  // ---- score changes (app sends scores): crossing 75 up / 30 down
  if (on("score") && u.scores) { u.x.sc = u.x.sc || {}; for (const [sym, v] of Object.entries(u.scores)) { const p = u.x.sc[sym]; u.x.sc[sym] = v; if (p == null) continue;
      if (p < 75 && v >= 75) { ch = true; await all(st, u, { title: `▲ ${coin(sym)} score jumped to ${v}`, body: `Up from ${p} — strong across timeframes now. Worth a look for a long setup.`, tag: "sc-" + sym, url: `/?sym=${encodeURIComponent(sym)}` }) }
      else if (p > 30 && v <= 30) { ch = true; await all(st, u, { title: `▼ ${coin(sym)} score dropped to ${v}`, body: `Down from ${p} — trend has weakened a lot. Careful with longs.`, tag: "sc-" + sym, url: `/?sym=${encodeURIComponent(sym)}` }) } } ch = true }
  // ---- trade plans (every minute): entry, stop, target
  if (Array.isArray(u.plans) && u.plans.length) { u.planLog = u.planLog || [];
    for (const pl of u.plans) { if (pl.state === "closed") continue; const k = await get(pl.base, "1m", 3); if (!k || !k.length) continue; const hi = Math.max(...k.map(b => b.h)), lo = Math.min(...k.map(b => b.l)), c = k[k.length - 1].c, L_ = pl.side !== "short";
      if (pl.state !== "open") { if ((L_ ? lo <= pl.entry : hi >= pl.entry)) { pl.state = "open"; pl.openAt = now; ch = true; await all(st, u, { title: `◉ ${pl.base} ${L_ ? "long" : "short"} entry hit at ${fmt(pl.entry)}`, body: `Your plan is live. Stop ${fmt(pl.stop)} · target ${fmt(pl.tp)}.`, tag: "pl-" + pl.id, url: `/?sym=${pl.base}USDT`, urgent: 1 }) } continue }
      const hitS = L_ ? lo <= pl.stop : hi >= pl.stop, hitT = L_ ? hi >= pl.tp : lo <= pl.tp; if (!hitS && !hitT) continue; const ex = hitS ? pl.stop : pl.tp, pnl = (L_ ? ex / pl.entry - 1 : pl.entry / ex - 1) * 100;
      pl.state = "closed"; pl.result = hitS ? "stop" : "target"; pl.pnl = +pnl.toFixed(2); ch = true; u.planLog.push({ base: pl.base, side: pl.side, pnl: pl.pnl, r: pl.result, t: now }); u.planLog = u.planLog.slice(-200);
      await all(st, u, { title: `${hitT ? "✓ TARGET" : "✕ STOP"} hit · ${pl.base} ${L_ ? "long" : "short"} ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}%`, body: `Exit ${fmt(ex)} (entry ${fmt(pl.entry)}).`, tag: "pl-" + pl.id, url: `/?sym=${pl.base}USDT`, urgent: 1 }) } }
  // ---- morning briefing (08:00 local) + alerts held overnight
  if (on("brief") && L.h === (+(u.briefH ?? 8)) && u.x.brief !== L.day) { u.x.brief = L.day; ch = true; try {
      if (!T24) T24 = J(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify([...new Set(["BTCUSDT", ...wl.map(b => b + "USDT")])].slice(0, 60)))}`); const T = (await T24) || [], g = s => T.find(x => x.symbol === s);
      const btc = g("BTCUSDT"), mv = wl.map(b => ({ b, p: g(b + "USDT") ? +g(b + "USDT").priceChangePercent : null })).filter(x => x.p != null).sort((a, b) => Math.abs(b.p) - Math.abs(a.p)).slice(0, 3);
      const top = Object.entries(u.scores || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, v]) => `${coin(s)} ${v}`); const held = (u.held || []).length;
      const body = `BTC ${btc ? fmt(+btc.lastPrice) + " (" + (+btc.priceChangePercent).toFixed(1) + "%)" : ""} · Movers: ${mv.map(x => `${x.b} ${x.p > 0 ? "+" : ""}${x.p.toFixed(1)}%`).join(", ")}${top.length ? " · Top scores: " + top.join(", ") : ""}${held ? ` · ${held} alert${held > 1 ? "s" : ""} while you slept (tap)` : ""}`;
      globalThis.__cwQ && (globalThis.__cwQ.on = false); await all(st, u, { title: `☀ Morning briefing · ${L.wd} ${L.day.slice(8)}/${L.day.slice(5, 7)}`, body, tag: "brief-" + L.day, url: "/?sg=1", urgent: 1 }); u.held = [] } catch (e) { } }
  // ---- weekly report (Sunday 18:00 local)
  if (on("weekly") && L.wd === "Sun" && L.h === 18 && u.x.week !== L.day) { u.x.week = L.day; ch = true; try {
      const wk = (u.planLog || []).filter(x => now - x.t < 7 * 86400), wins = wk.filter(x => x.pnl > 0).length, tot = wk.reduce((a, x) => a + x.pnl, 0);
      const perf = (await Promise.all(wl.slice(0, 25).map(async b => { const d = await get(b, "1d", 8); return d && d.length > 7 ? { b, p: (d[7].c / d[0].c - 1) * 100 } : null }))).filter(Boolean).sort((a, b) => b.p - a.p);
      const sig = u.x.sigWeek || 0; u.x.sigWeek = 0;
      await all(st, u, { title: `▤ Weekly report`, body: `Best: ${perf.slice(0, 2).map(x => `${x.b} ${x.p > 0 ? "+" : ""}${x.p.toFixed(1)}%`).join(", ")} · Worst: ${perf.slice(-2).map(x => `${x.b} ${x.p.toFixed(1)}%`).join(", ")} · Trade plans: ${wk.length ? `${wins}/${wk.length} wins, ${tot >= 0 ? "+" : ""}${tot.toFixed(1)}% total` : "none closed"} · ${sig} signal alerts this week`, tag: "week-" + L.day, url: "/", urgent: 1 }) } catch (e) { } }
  return ch;
}
export function resetRun() { PREM = null; T24 = null }

// ---- ★ GOLD SCALP finder: 3m / 5m / 10m / 15m, every coin on the watchlist, best one only
import { divergences, cwConf, cwLevels } from "./cw.mjs";
const SCT = [["3m", "3m", 3], ["5m", "5m", 5], ["10m", "5m", 10], ["15m", "15m", 15]];
function agg10(k) { const out = []; for (const b of k) { const s = Math.floor(b.t / 600) * 600, l = out[out.length - 1]; if (l && l.t === s) { l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.v += b.v } else out.push({ t: s, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }) } return out }
export async function scalpRun(st, u, now, get, minute) {
  const X = u.extras || {}; if (X.scalp === false || !(u.subs || []).length) return false;
  const coins = (u.scalpWl && u.scalpWl.length ? u.scalpWl : (u.wl || []).map(x => x[1])).slice(0, 30); if (!coins.length) return false;
  const tfs = SCT.filter(([, , m]) => minute % m === 0); if (!tfs.length) return false;
  u.x = u.x || {}; u.x.scl = u.x.scl || {}; const lv = {}; let best = null;
  for (const b of coins) for (const [tf, bin, m] of tfs) {
    let k = await get(b, bin, 200); if (!k || k.length < 100) continue; if (tf === "10m") k = agg10(k); if (k.length < 90) continue;
    const ds = divergences(k, 2); if (!ds.length) continue; const cl = k.slice(0, -1), H = cl.map(x => x.h), L = cl.map(x => x.l), C = cl.map(x => x.c);
    if (!lv[b]) { const [h1, h4, dd, ww] = await Promise.all([get(b, "1h", 200), get(b, "4h", 300), get(b, "1d", 300), get(b, "1w", 300)]); try { lv[b] = cwLevels({ H1: h1 || [], H4: h4 || [], D: dd || [], W: ww || [] }) } catch (e) { lv[b] = [] } }
    for (const d of ds) { const cf = cwConf(H, L, C, d.q, d.bull, null, lv[b], m * 60); if (cf.n < 3 || !(cf.gp || cf.sr)) continue;
      const key = b + tf + (d.bull ? "b" : "s"); if (u.x.scl[key] && now - u.x.scl[key] < 1800) continue;
      const rank = cf.score * 10 + cf.n * 3 + (tf === "5m" || tf === "10m" ? 2 : 0); if (!best || rank > best.rank) best = { b, tf, m, d, cf, k: cl, rank, key } } }
  if (!best) return false; if (u.x.sclLast && now - u.x.sclLast < 600 && best.cf.score < (u.x.sclLastScore || 0) + 2) return false;
  const { b, tf, d, cf, k } = best, last = k[k.length - 1].c, rec = k.slice(-6), atr = rec.reduce((a, x) => a + (x.h - x.l), 0) / rec.length;
  const stop = d.bull ? Math.min(...rec.map(x => x.l)) - atr * .25 : Math.max(...rec.map(x => x.h)) + atr * .25, R = Math.abs(last - stop), sg = d.bull ? 1 : -1;
  const lvlT = (lv[b] || []).map(x => x.p).filter(p => sg * (p - last) > R * 1.2).sort((a, c) => sg * (a - c))[0];
  const tp1 = last + sg * R * 1.5, tp2 = lvlT || last + sg * R * 2.5;
  const why = [`${d.bull ? "bullish" : "bearish"} Cipher B divergence`]; if (cf.gp) why.push(`golden pocket ${fmt(cf.gp.lo)}–${fmt(cf.gp.hi)}`); if (cf.sr) why.push(`${d.bull ? "support" : "resistance"} ${fmt(cf.sr.p)}`); for (const x of (cf.lv || []).slice(0, 3)) why.push(`${x.name} ${fmt(x.p)}`);
  u.x.scl[best.key] = now; u.x.sclLast = now; u.x.sclLastScore = cf.score; for (const kk in u.x.scl) if (now - u.x.scl[kk] > 7200) delete u.x.scl[kk];
  for (const sb of u.subs) { const s = await push(st, sb, { title: `★ GOLD SCALP · ${b} ${d.bull ? "LONG" : "SHORT"} · ${tf} · ${cf.score}/10`, body: `${why.join(" + ")}. Entry ~${fmt(last)} · stop ${fmt(stop)} · TP1 ${fmt(tp1)} · TP2 ${fmt(tp2)}. Quick in-and-out — best of your whole watchlist right now.`, tag: "scalp-" + b, url: `/?sym=${b}USDT&tf=${tf}&div=1&b=${d.bull ? 1 : 0}`, urgent: cf.score >= 9 ? 1 : 0 }); if (s === 404 || s === 410) sb.dead = 1 }
  return true;
}
