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
      const k = u.x.btcY || {}; if (last.h > hi && k.hi !== L.day) { k.hi = L.day; ch = true; await all(st, u, { title: `▲ Bitcoin broke its 1-year HIGH`, body: `BTC hit ${fmt(last.h)} — above the 12-month high of ${fmt(hi)}. Now ${fmt(c)}. Breakouts like this often bring momentum; watch for a retest of ${fmt(hi)} as support.`, tag: "btcy-hi-" + L.day, url: "/?sym=BTC&tf=1D", urgent: 1 }) }
      if (last.l < lo && k.lo !== L.day) { k.lo = L.day; ch = true; await all(st, u, { title: `▼ Bitcoin broke its 1-year LOW`, body: `BTC fell to ${fmt(last.l)} — below the 12-month low of ${fmt(lo)}. Now ${fmt(c)}. Expect volatility; a quick reclaim of ${fmt(lo)} would be a bullish fakeout, holding below is weak.`, tag: "btcy-lo-" + L.day, url: "/?sym=BTC&tf=1D", urgent: 1 }) }
      u.x.btcY = k } } catch (e) { } }
  // ---- Bitcoin big move (every 5 min): ±2% in 15 min or ±3% in an hour → why (news) — tap for the full story from the web and X
  if (on("btcMove") && minute % 5 === 0) { try { const k = await get("BTC", "5m", 200); if (k && k.length > 14) { const last = k[k.length - 1].c, p15 = (last / k[k.length - 3].o - 1) * 100, p60 = (last / k[k.length - 13].o - 1) * 100;
      const sp = Math.abs(p15) >= 2 ? { p: p15, w: "15 min" } : Math.abs(p60) >= 3 ? { p: p60, w: "1 hour" } : null;
      const pv = u.x.btcM; if (sp && !(pv && now - pv.t < 7200 && !(Math.sign(pv.p) === Math.sign(sp.p) && Math.abs(sp.p) >= Math.abs(pv.p) + 2))) { u.x.btcM = { t: now, p: sp.p }; ch = true; const up = sp.p > 0;
        let H = []; try { const all_ = await headlines(); H = newsFor(all_, "BTC", "Bitcoin"); if (!H.length) H = all_.filter(x => Date.now() - x.t < 6 * 3600e3).slice(0, 2) } catch (e) { }
        const why = H.length ? `Likely reason — ${H[0].src}: “${H[0].title}”${H[1] ? ` · Also: “${H[1].title}”` : ""}.` : "No headline yet on the big news sites.";
        await all(st, u, { title: `${up ? "▲" : "▼"} Bitcoin ${up ? "spiked" : "dropped"} ${up ? "+" : ""}${sp.p.toFixed(1)}% in ${sp.w} · now ${fmt(last)}`, body: `${why} Tap for the full story — the app checks the news and posts on X for why.`, tag: "btcm-" + Math.floor(now / 3600), url: "/?sym=BTC&why=1", urgent: 1 }) } } } catch (e) { } }
  // ---- volume + price spikes (every 5 min): last 5m candle volume ≥ 4× normal AND price moved ≥ 1.5%, or volume ≥ 8× on its own
  if (on("vol") && minute % 5 === 0) { u.x.vs = u.x.vs || {}; const coins = (u.scalpWl && u.scalpWl.length ? u.scalpWl : wl).slice(0, 30);
    await Promise.all(coins.map(async b => { const k = await get(b, "5m", 200); if (!k || k.length < 30) return; const c = k[k.length - 2], prev = k.slice(-23, -2), av = prev.reduce((a, x) => a + x.v, 0) / prev.length; if (!av) return;
      const vx = c.v / av, pm = (c.c / c.o - 1) * 100; if (!((vx >= 4 && Math.abs(pm) >= 1.5) || vx >= 8)) return; if (u.x.vs[b] && now - u.x.vs[b] < 3600) return; u.x.vs[b] = now; ch = true;
      const usd = c.v * c.c, up = pm >= 0;
      await all(st, u, { title: `${up ? "▲" : "▼"} ${b} volume spike ${vx.toFixed(1)}× · price ${up ? "+" : ""}${pm.toFixed(1)}% in 5 min`, body: `$${usd >= 1e6 ? (usd / 1e6).toFixed(1) + "M" : (usd / 1e3).toFixed(0) + "K"} traded in one 5-minute candle (normal ~${(av * c.c / 1e3).toFixed(0)}K). Now ${fmt(c.c)}. ${up ? "Big buyers stepping in" : "Big selling hitting the market"} — watch for follow-through or a fade.`, tag: "vol-" + b, url: `/?sym=${b}&tf=5m` }) })) }
  // ---- open-interest spikes (every 5 min): OI ±10% in an hour
  if (on("oi") && minute % 5 === 0) { u.x.oi = u.x.oi || {}; await Promise.all(wl.slice(0, 20).map(async b => { const h = await J(`${FAPI}/futures/data/openInterestHist?symbol=${b}USDT&period=5m&limit=13`); if (!h || h.length < 13) return;
      const o0 = +h[0].sumOpenInterestValue, o1 = +h[12].sumOpenInterestValue, ch1 = (o1 / o0 - 1) * 100; if (Math.abs(ch1) < 10 || (u.x.oi[b] && now - u.x.oi[b] < 4 * 3600)) return; u.x.oi[b] = now; ch = true;
      const k = await get(b, "5m", 13); const pc = k && k.length > 12 ? (k[12].c / k[0].o - 1) * 100 : 0; const read = ch1 > 0 ? (pc >= 0 ? "new longs piling in with price — trend fuel, but squeeze risk if it stalls" : "shorts piling in as price drops — a squeeze up is possible if price turns") : (pc >= 0 ? "shorts closing (short squeeze)" : "longs closing / liquidated (flush)");
      await all(st, u, { title: `◆ ${b} open interest ${ch1 > 0 ? "+" : ""}${ch1.toFixed(1)}% in 1h`, body: `Price ${pc >= 0 ? "+" : ""}${pc.toFixed(1)}% · OI now $${(o1 / 1e6).toFixed(1)}M. Read: ${read}.`, tag: "oi-" + b, url: `/?sym=${b}&tf=15m` }) })) }
  // ---- funding extremes (every 30 min): |rate| ≥ 0.05% per 8h
  if (on("funding") && minute % 30 === 0) { u.x.fd = u.x.fd || {}; if (!PREM) PREM = J(`${FAPI}/fapi/v1/premiumIndex`); const P = await PREM; if (Array.isArray(P)) { const m = new Map(P.map(x => [x.symbol, +x.lastFundingRate]));
      for (const b of wl) { const r = m.get(b + "USDT"); if (r == null || Math.abs(r) < 0.0005 || (u.x.fd[b] && now - u.x.fd[b] < 8 * 3600)) continue; u.x.fd[b] = now; ch = true;
        await all(st, u, { title: `◆ ${b} funding ${r > 0 ? "very high" : "very negative"} (${(r * 100).toFixed(3)}%)`, body: r > 0 ? "Longs are paying a lot — the trade is crowded long. Risk of a long squeeze / flush down." : "Shorts are paying a lot — crowded short. Risk of a short squeeze up.", tag: "fd-" + b, url: `/?sym=${b}&tf=1h` }) } } }
  // ---- score changes (app sends scores): crossing 75 up / 30 down
  if (on("score") && u.scores) { u.x.sc = u.x.sc || {}; for (const [sym, v] of Object.entries(u.scores)) { const p = u.x.sc[sym]; u.x.sc[sym] = v; if (p == null) continue;
      if (p < 75 && v >= 75) { ch = true; await all(st, u, { title: `▲ ${coin(sym)} score jumped to ${v}`, body: `Up from ${p} — strong across timeframes now. Worth a look for a long setup.`, tag: "sc-" + sym, url: `/?sym=${encodeURIComponent(sym)}` }) }
      else if (p > 30 && v <= 30) { ch = true; await all(st, u, { title: `▼ ${coin(sym)} score dropped to ${v}`, body: `Down from ${p} — trend has weakened a lot. Careful with longs.`, tag: "sc-" + sym, url: `/?sym=${encodeURIComponent(sym)}` }) } } ch = true }
  // ---- trade plans (every minute): entry, stop, target
  if (Array.isArray(u.plans) && u.plans.length) { u.planLog = u.planLog || [];
    for (const pl of u.plans) { if (pl.state === "closed") continue; const k = await get(pl.base, "1m", 3); if (!k || !k.length) continue; const hi = Math.max(...k.map(b => b.h)), lo = Math.min(...k.map(b => b.l)), c = k[k.length - 1].c, L_ = pl.side !== "short";
      if (pl.state !== "open") { if ((L_ ? lo <= pl.entry : hi >= pl.entry)) { pl.state = "open"; pl.openAt = now; ch = true; await all(st, u, { title: `◉ ${pl.base} ${L_ ? "long" : "short"} entry hit at ${fmt(pl.entry)}`, body: `Your plan is live. Stop ${fmt(pl.stop)} · target ${fmt(pl.tp)}.`, tag: "pl-" + pl.id, url: `/?sym=${pl.base}`, urgent: 1 }) } continue }
      const hitS = L_ ? lo <= pl.stop : hi >= pl.stop, hitT = L_ ? hi >= pl.tp : lo <= pl.tp; if (!hitS && !hitT) continue; const ex = hitS ? pl.stop : pl.tp, pnl = (L_ ? ex / pl.entry - 1 : pl.entry / ex - 1) * 100;
      pl.state = "closed"; pl.result = hitS ? "stop" : "target"; pl.pnl = +pnl.toFixed(2); ch = true; u.planLog.push({ base: pl.base, side: pl.side, pnl: pl.pnl, r: pl.result, t: now }); u.planLog = u.planLog.slice(-200);
      await all(st, u, { title: `${hitT ? "✓ TARGET" : "✕ STOP"} hit · ${pl.base} ${L_ ? "long" : "short"} ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}%`, body: `Exit ${fmt(ex)} (entry ${fmt(pl.entry)}).`, tag: "pl-" + pl.id, url: `/?sym=${pl.base}`, urgent: 1 }) } }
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
      await all(st, u, { title: `▤ Weekly report`, body: `Best: ${perf.slice(0, 2).map(x => `${x.b} ${x.p > 0 ? "+" : ""}${x.p.toFixed(1)}%`).join(", ")} · Worst: ${perf.slice(-2).map(x => `${x.b} ${x.p.toFixed(1)}%`).join(", ")} · Trade plans: ${wk.length ? `${wins}/${wk.length} wins, ${tot >= 0 ? "+" : ""}${tot.toFixed(1)}% total` : "none closed"} · ${sig} signal alerts this week${(() => { const c = (u.card || []).filter(x => x.res && x.res !== "expired" && now - x.t < 7 * 86400); if (!c.length) return ""; const by = {}; for (const x of c) { const k = x.kind + " " + x.tf; by[k] = by[k] || [0, 0]; by[k][1]++; if (x.res === "win") by[k][0]++ } return " · Signal scorecard: " + Object.entries(by).sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]).map(([k, v]) => `${k} ${Math.round(v[0] / v[1] * 100)}% (${v[1]})`).join(", ") })()}`, tag: "week-" + L.day, url: "/", urgent: 1 }) } catch (e) { } }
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
  cardAdd(u, { kind: "scalp", b, tf, dir: d.bull ? 1 : -1, entry: last, stop, tp: tp1 });
  u.x.scl[best.key] = now; u.x.sclLast = now; u.x.sclLastScore = cf.score; for (const kk in u.x.scl) if (now - u.x.scl[kk] > 7200) delete u.x.scl[kk];
  for (const sb of u.subs) { const s = await push(st, sb, { tf, title: `★ GOLD SCALP · ${b} ${d.bull ? "LONG" : "SHORT"} · ${cf.score}/10`, body: `${why.join(" + ")}. Entry ~${fmt(last)} · stop ${fmt(stop)} · TP1 ${fmt(tp1)} · TP2 ${fmt(tp2)}${sizeTxt(u, last, stop)}. Quick in-and-out — best of your whole watchlist right now.`, tag: "scalp-" + b, url: `/?sym=${b}&tf=${tf}&div=1&b=${d.bull ? 1 : 0}` + setupQ(last, stop, tp1), urgent: cf.score >= 9 ? 1 : 0 }); if (s === 404 || s === 410) sb.dead = 1 }
  return true;
}


// ======== batch 3: sizing helper, breakout-retest, sweep & reclaim, scorecard, event calendar, portfolio guardian, top-trader positioning ========
export function sizeTxt(u, entry, stop) { if (!(u.acct > 0) || !(entry > 0) || !(stop > 0) || entry === stop) return ""; const risk = u.acct * (u.riskPct || 1) / 100, qty = risk / Math.abs(entry - stop), val = qty * entry;
  return ` · Size: ${qty >= 100 ? qty.toFixed(0) : qty >= 1 ? qty.toFixed(2) : qty.toPrecision(3)} coins (≈$${val >= 1000 ? (val / 1000).toFixed(1) + "K" : val.toFixed(0)}, risking $${risk.toFixed(0)} = ${u.riskPct || 1}%)` }
// scorecard: remember every trade-type alert, then grade it (TP1 before stop within 48 candles = win)
export function cardAdd(u, o) { u.card = u.card || []; u.card.push({ ...o, t: Math.floor(Date.now() / 1000), res: null }); u.card = u.card.slice(-400) }
async function cardGrade(u, get, now) { let ch = false; for (const c of (u.card || [])) { if (c.res || now - c.t < 300) continue; const k = await get(c.b, "5m", 200); if (!k) continue; const aft = k.filter(x => x.t > c.t);
    for (const x of aft) { const L = c.dir > 0; if (L ? x.l <= c.stop : x.h >= c.stop) { c.res = "loss"; break } if (L ? x.h >= c.tp : x.l <= c.tp) { c.res = "win"; break } }
    if (!c.res && now - c.t > 4 * 86400) c.res = "expired"; if (c.res) ch = true } return ch }
let CAL = null;
export async function batch3(st, u, now, get, minute, L, all, on) {
  let ch = false; u.x = u.x || {}; const coins = (u.scalpWl && u.scalpWl.length ? u.scalpWl : (u.wl || []).map(x => x[1])).slice(0, 25);
  const lvOf = async b => { const [h1, h4, dd, ww] = await Promise.all([get(b, "1h", 200), get(b, "4h", 300), get(b, "1d", 300), get(b, "1w", 300)]); try { const { cwLevels } = await import("./cw.mjs"); return cwLevels({ H1: h1 || [], H4: h4 || [], D: dd || [], W: ww || [] }) } catch (e) { return [] } };
  // 4. breakout + retest (15m, every 15 min)
  if (on("retest") && minute % 15 === 0) { u.x.rt = u.x.rt || {}; for (const b of coins) { const k = await get(b, "15m", 200); if (!k || k.length < 40) continue; const cl = k.slice(0, -1), last = cl[cl.length - 1], lv = await lvOf(b);
      for (const v of lv) { const p = v.p; if (!(p > 0)) continue; const seg = cl.slice(-14, -1), wasBelow = seg.slice(0, 4).every(x => x.c < p), wasAbove = seg.slice(0, 4).every(x => x.c > p);
        const bull = wasBelow && seg.slice(4).some(x => x.c > p * 1.004) && last.l <= p * 1.0015 && last.c > p, bear = wasAbove && seg.slice(4).some(x => x.c < p * .996) && last.h >= p * .9985 && last.c < p; if (!bull && !bear) continue;
        const key = b + v.name; if (u.x.rt[key] && now - u.x.rt[key] < 6 * 3600) continue; u.x.rt[key] = now; ch = true; const stop = bull ? Math.min(last.l, p) * .996 : Math.max(last.h, p) * 1.004, R = Math.abs(last.c - stop), tp = last.c + (bull ? 1 : -1) * R * 2;
        cardAdd(u, { kind: "retest", b, tf: "15m", dir: bull ? 1 : -1, entry: last.c, stop, tp });
        await all(st, u, { title: `${bull ? "▲" : "▼"} ${b} broke ${v.name} ${fmt(p)} and retested it`, body: `${bull ? "Broke above and came back to test it as support — it held" : "Broke below and came back to test it as resistance — it rejected"}. Entry ~${fmt(last.c)} · stop ${fmt(stop)} · target ${fmt(tp)}${sizeTxt(u, last.c, stop)}.`, tag: "rt-" + b, url: `/?sym=${b}&tf=15m` + setupQ(last.c, stop, tp) }); break } } }
  // 5. stop-hunt sweep & reclaim (5m, every 5 min): wick through a key level / 1-day swing by ≥0.5 ATR, close back inside on 2× volume
  if (on("sweep") && minute % 5 === 0) { u.x.sw = u.x.sw || {}; for (const b of coins) { const k = await get(b, "5m", 200); if (!k || k.length < 60) continue; const cl = k.slice(0, -1), c = cl[cl.length - 1], prev = cl.slice(-60, -1);
      const atr = prev.slice(-14).reduce((a, x) => a + (x.h - x.l), 0) / 14, av = prev.slice(-20).reduce((a, x) => a + x.v, 0) / 20, lo = Math.min(...prev.map(x => x.l)), hi = Math.max(...prev.map(x => x.h));
      const bull = c.l < lo - atr * .5 && c.c > lo && c.v > av * 2, bear = c.h > hi + atr * .5 && c.c < hi && c.v > av * 2; if (!bull && !bear) continue; if (u.x.sw[b] && now - u.x.sw[b] < 3 * 3600) continue; u.x.sw[b] = now; ch = true;
      const stop = bull ? c.l * .998 : c.h * 1.002, R = Math.abs(c.c - stop), tp = c.c + (bull ? 1 : -1) * R * 2; cardAdd(u, { kind: "sweep", b, tf: "5m", dir: bull ? 1 : -1, entry: c.c, stop, tp });
      await all(st, u, { title: `${bull ? "▲" : "▼"} ${b} liquidity sweep & reclaim`, body: `Wicked ${bull ? "below the 5-hour low" : "above the 5-hour high"} ${fmt(bull ? lo : hi)} on ${(c.v / av).toFixed(1)}× volume and snapped back — stops taken, classic reversal. Entry ~${fmt(c.c)} · stop ${fmt(stop)} · target ${fmt(tp)}${sizeTxt(u, c.c, stop)}.`, tag: "sw-" + b, url: `/?sym=${b}&tf=5m` + setupQ(c.c, stop, tp) }) } }
  // 5b. higher-timeframe trend change (4h, 12h, daily, weekly, every 15 min): break of the last lower high in a downtrend (or last higher low in an uptrend), then the confirming higher low / lower high
  if (on("trend") && minute % 15 === 7) { u.x.tc = u.x.tc || {}; const TN = { "1h": "1 hour", "4h": "4 hour", "12h": "12 hour", "1d": "Daily", "1w": "Weekly" }, TK = { "1h": "1h", "4h": "4h", "12h": "12h", "1d": "1D", "1w": "1W" };
    for (const b of coins) for (const tf of ["1h", "4h", "12h", "1d", "1w"]) { const k = await get(b, tf, 300); if (!k || k.length < 40) continue; const cl = k.slice(0, -1), n = tf === "1w" ? 2 : 3, last = cl[cl.length - 1], prv = cl[cl.length - 2];
      const H = [], Lo = []; for (let i = n; i < cl.length - n; i++) { let ph = true, pl = true; for (let j = 1; j <= n; j++) { if (!(cl[i].h > cl[i - j].h && cl[i].h >= cl[i + j].h)) ph = false; if (!(cl[i].l < cl[i - j].l && cl[i].l <= cl[i + j].l)) pl = false } if (ph) H.push({ i, p: cl[i].h, t: cl[i].t }); if (pl) Lo.push({ i, p: cl[i].l, t: cl[i].t }) }
      if (H.length < 2 || Lo.length < 2) continue; const h1 = H[H.length - 1], h0 = H[H.length - 2], l1 = Lo[Lo.length - 1], l0 = Lo[Lo.length - 2], sk = b + "|" + tf, st0 = u.x.tc[sk];
      const down = h0.p > h1.p && l0.p > l1.p, up = h0.p < h1.p && l0.p < l1.p;
      const msq = (bull, brk, extra) => { const P = [...H.slice(-3).map(x => ({ ...x, h: 1 })), ...Lo.slice(-3).map(x => ({ ...x, h: 0 }))].sort((a, b) => a.t - b.t); const lab = []; let ph = null, pl = null; for (const x of P) { let L; if (x.h) { L = ph == null ? "H" : x.p > ph ? "HH" : "LH"; ph = x.p } else { L = pl == null ? "L" : x.p > pl ? "HL" : "LL"; pl = x.p } lab.push(`${x.t},${x.p},${L}`) } return `&ms=${encodeURIComponent(lab.join(";"))}&mb=${brk}&mt=${last.t}&md=${bull ? 1 : 0}` + (extra || "") };
      const url = `/?sym=${b}&tf=${TK[tf]}`;
      // stage 1: the break
      if (down && last.c > h1.p * 1.002 && prv.c <= h1.p && !(st0 && st0.t === h1.t)) { u.x.tc[sk] = { d: 1, t: h1.t, lvl: l1.p, bp: h1.p, at: now }; ch = true;
        await all(st, u, { tf: TK[tf], title: `▲ ${b} downtrend broken — trend may be turning up`, body: `Lower highs and lower lows, and now a ${TN[tf]} candle closed above the last lower high ${fmt(h1.p)}. Next: a higher low above ${fmt(l1.p)} confirms the trend change.`, tag: "tc-" + sk, url: url + msq(1, h1.p) }); continue }
      if (up && last.c < l1.p * .998 && prv.c >= l1.p && !(st0 && st0.t === l1.t)) { u.x.tc[sk] = { d: -1, t: l1.t, lvl: h1.p, bp: l1.p, at: now }; ch = true;
        await all(st, u, { tf: TK[tf], title: `▼ ${b} uptrend broken — trend may be turning down`, body: `Higher highs and higher lows, and now a ${TN[tf]} candle closed below the last higher low ${fmt(l1.p)}. Next: a lower high under ${fmt(h1.p)} confirms the trend change.`, tag: "tc-" + sk, url: url + msq(0, l1.p) }); continue }
      // stage 2: the confirmation (a new swing after the break holds above the old low / below the old high)
      if (st0 && !st0.ok && now - st0.at < 60 * 86400) { if (st0.d === 1 && l1.t > st0.t && l1.p > st0.lvl && last.c > l1.p) { st0.ok = 1; ch = true;
          await all(st, u, { tf: TK[tf], title: `▲ ${b} higher low confirmed — trend change up`, body: `After breaking the downtrend it pulled back and made a higher low at ${fmt(l1.p)} (above ${fmt(st0.lvl)}). Higher-timeframe structure has turned bullish.`, tag: "tc2-" + sk, url: url + msq(1, st0.bp || l1.p) }) }
        else if (st0.d === -1 && H[H.length - 1].t > st0.t && h1.p < st0.lvl && last.c < h1.p) { st0.ok = 1; ch = true;
          await all(st, u, { tf: TK[tf], title: `▼ ${b} lower high confirmed — trend change down`, body: `After breaking the uptrend it bounced and made a lower high at ${fmt(h1.p)} (below ${fmt(st0.lvl)}). Higher-timeframe structure has turned bearish.`, tag: "tc2-" + sk, url: url + msq(0, st0.bp || h1.p) }) } } } }
  // 6. grade the scorecard every 15 min
  if (minute % 15 === 0) { try { if (await cardGrade(u, get, now)) ch = true } catch (e) { } }
  // 7. event calendar: high-impact USD events, 60 and 10 minutes before
  if (on("events") && minute % 5 === 0) { try { if (!CAL) CAL = J("https://nfs.faireconomy.media/ff_calendar_thisweek.json", 8000); const E = (await CAL) || []; u.x.ev = u.x.ev || {};
      for (const e of E) { if (e.impact !== "High" || e.country !== "USD") continue; const t = Date.parse(e.date) / 1000; if (!t) continue; const mins = (t - now) / 60;
        for (const w of [60, 10]) { if (mins <= w && mins > w - 5) { const key = e.title + t + w; if (u.x.ev[key]) continue; u.x.ev[key] = now; ch = true;
            await all(st, u, { title: `⚠ ${e.title} in ${w} min (USD, high impact)`, body: `Expect sudden volatility in Bitcoin and crypto around ${new Date(t * 1000).toLocaleTimeString("en-GB", { timeZone: u.tz || "Europe/Dublin", hour: "2-digit", minute: "2-digit" })}.${e.forecast ? ` Forecast ${e.forecast}, previous ${e.previous}.` : ""} Consider tightening stops or waiting.`, tag: "ev-" + t, url: "/", urgent: 1 }) } } }
      for (const k in u.x.ev) if (now - u.x.ev[k] > 8 * 86400) delete u.x.ev[k] } catch (e) { } }
  // 8. portfolio guardian (every 15 min): holding breaks below last week's low / total value drops pfDrop% in 24h
  if (on("guard") && minute % 15 === 0 && (u.pf || []).length) { u.x.gd = u.x.gd || {}; let tot = 0, tot24 = 0;
    for (const [b, q] of u.pf) { const d = await get(b, "1d", 10), w = await get(b, "1w", 3); if (!d || d.length < 2) continue; const c = d[d.length - 1].c, c24 = d[d.length - 2].c; tot += q * c; tot24 += q * c24;
      if (w && w.length >= 2) { const pwl = w[w.length - 2].l; if (c < pwl) { const key = b + "pwl" + Math.floor(now / 604800); if (!u.x.gd[key]) { u.x.gd[key] = now; ch = true; await all(st, u, { title: `▼ You hold ${b}: it broke last week's low ${fmt(pwl)}`, body: `Now ${fmt(c)}. Losing the weekly low is a warning sign — check whether to protect this position.`, tag: "gd-" + b, url: `/?sym=${b}&tf=1D` }) } } } }
    if (tot24 > 0) { const dp = (tot / tot24 - 1) * 100; if (dp <= -(u.pfDrop || 8)) { const key = "tot" + L.day; if (!u.x.gd[key]) { u.x.gd[key] = now; ch = true; await all(st, u, { title: `▼ Portfolio down ${dp.toFixed(1)}% in 24h`, body: `Your holdings are worth about $${(tot / 1000).toFixed(1)}K now. Check which coins are dragging it down.`, tag: "gd-tot", url: "/", urgent: 1 }) } } } }
  // 9. whale positioning: Binance top traders' long/short ratio shifts ≥15% in 4h
  if (on("whale") && minute % 30 === 0) { u.x.wh = u.x.wh || {}; for (const b of coins.slice(0, 15)) { const h = await J(`https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${b}USDT&period=1h&limit=5`); if (!h || h.length < 5) continue;
      const r0 = +h[0].longShortRatio, r1 = +h[4].longShortRatio, dc = (r1 / r0 - 1) * 100; if (Math.abs(dc) < 15 || (u.x.wh[b] && now - u.x.wh[b] < 8 * 3600)) continue; u.x.wh[b] = now; ch = true;
      await all(st, u, { title: `◆ Whales ${dc > 0 ? "loading longs" : "flipping short"} on ${b}`, body: `Binance top traders' long/short ratio ${dc > 0 ? "up" : "down"} ${Math.abs(dc).toFixed(0)}% in 4h (${r0.toFixed(2)} → ${r1.toFixed(2)}). Big players are ${dc > 0 ? "positioning for upside" : "betting on downside"}.`, tag: "wh-" + b, url: `/?sym=${b}&tf=1h` }) } }
  return ch;
}
export function resetRun3() { CAL = null }
// ======== batch 4: multi-timeframe alignment + daily range planner; setup lines on alert links
const ema = (a, n) => { const k = 2 / (n + 1); let e = a[0]; for (const v of a) e = v * k + e * (1 - k); return e };
export const setupQ = (e, s, t) => `&e=${+(+e).toPrecision(8)}&s=${+(+s).toPrecision(8)}&t=${+(+t).toPrecision(8)}`;
export async function batch4(st, u, now, get, minute, L, all, on) {
  let ch = false; u.x = u.x || {}; const coins = (u.scalpWl && u.scalpWl.length ? u.scalpWl : (u.wl || []).map(x => x[1])).slice(0, 25);
  if (on("mtf") && minute % 15 === 0) { u.x.mtf = u.x.mtf || {}; for (const b of coins) { const T = [];
      for (const [tf, n] of [["15m", 200], ["1h", 200], ["4h", 300], ["1d", 300]]) { const k = await get(b, tf, n); if (!k || k.length < 60) { T.push(0); continue } const c = k.map(x => x.c), e20 = ema(c, 20), e50 = ema(c, 50), last = c[c.length - 1]; T.push(last > e20 && e20 > e50 ? 1 : last < e20 && e20 < e50 ? -1 : 0) }
      const all1 = T.every(x => x === 1) ? 1 : T.every(x => x === -1) ? -1 : 0, prev = u.x.mtf[b] || { s: 0, t: 0 }; if (!all1) { if (prev.s) u.x.mtf[b] = { s: 0, t: now }; continue }
      if (prev.s === all1 && now - prev.t < 24 * 3600) continue; u.x.mtf[b] = { s: all1, t: now }; ch = true;
      await all(st, u, { title: `All timeframes · ${all1 > 0 ? "▲" : "▼"} ${b}: 15m, 1h, 4h and daily all ${all1 > 0 ? "BULLISH" : "BEARISH"}`, body: `Every timeframe is lined up ${all1 > 0 ? "up" : "down"} (price ${all1 > 0 ? "above" : "below"} the 20 & 50 EMAs on all four). Trends run hardest when this happens — look for ${all1 > 0 ? "dips to buy" : "bounces to sell"}.`, tag: "mtf-" + b, url: `/?sym=${b}&tf=1h` }) } }
  if (on("range") && L.h === (+(u.briefH ?? 8)) && L.m >= 2 && u.x.range !== L.day) { u.x.range = L.day; ch = true; const top = Object.entries(u.scores || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s]) => String(s).replace(/^[A-Z]+:/, "").replace(/\.P(:.*)?$/, "").replace(/(USDT|USDC|USD)$/, ""));
    const list = [...new Set(["BTC", ...top])].slice(0, 4), lines = [];
    for (const b of list) { const d = await get(b, "1d", 20); if (!d || d.length < 16) continue; const y = d[d.length - 2], P = (y.h + y.l + y.c) / 3, R1 = 2 * P - y.l, S1 = 2 * P - y.h, atr = d.slice(-15, -1).reduce((a, x) => a + (x.h - x.l), 0) / 14, c = d[d.length - 1].c;
      lines.push(`${b} ${fmt(c)}: range ~${fmt(c - atr / 2)}–${fmt(c + atr / 2)} · buy zone ${fmt(S1)} · sell zone ${fmt(R1)} · pivot ${fmt(P)}`) }
    if (lines.length) await all(st, u, { title: `◎ Today's range plan`, body: lines.join("\n"), tag: "range-" + L.day, url: "/", urgent: 1 }) }
  return ch }
