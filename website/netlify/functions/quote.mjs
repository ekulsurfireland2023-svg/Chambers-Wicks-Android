// Chambers Wicks — live stock & ETF prices (e.g. IGV, AAPL, SPY). The app asks /api/quote?s=IGV,AAPL
// Tries Yahoo Finance first (includes pre/after-hours), then Nasdaq. Runs on Netlify so the phone never gets blocked.
import { json, CORS } from "../lib/cw.mjs";
const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "application/json,text/plain,*/*", "accept-language": "en-US,en;q=0.9" };
const get = async (u, ms = 6000) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: UA, signal: ac.signal }); if (!r.ok) throw new Error(r.status); return await r.json() } finally { clearTimeout(t) } };
async function yahoo(s) {
  for (const h of ["query1", "query2"]) { try {
    const j = await get(`https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1d&interval=1m&includePrePost=true`);
    const r = j.chart.result[0], m = r.meta, q = r.indicators.quote[0], cl = q.close || [];
    let last = +m.regularMarketPrice, ts = m.regularMarketTime; for (let i = cl.length - 1; i >= 0; i--) if (cl[i] != null) { if (r.timestamp[i] > ts) { last = +cl[i]; ts = r.timestamp[i] } break }
    const pc = +(m.chartPreviousClose || m.previousClose), reg = +m.regularMarketPrice;
    return { last, reg, chg: pc ? (reg - pc) / pc : 0, ext: last !== reg && reg ? (last - reg) / reg : 0, high: +m.regularMarketDayHigh || reg, low: +m.regularMarketDayLow || reg, vol: +m.regularMarketVolume || 0, cur: m.currency || "USD", ts, src: "yahoo", name: m.longName || m.shortName || "" };
  } catch (e) { } }
  return null;
}
async function nasdaq(s) {
  for (const ac of ["etf", "stocks"]) { try {
    const j = await get(`https://api.nasdaq.com/api/quote/${encodeURIComponent(s)}/info?assetclass=${ac}`); const d = j && j.data; if (!d || !d.primaryData) continue;
    const n = v => +String(v || "").replace(/[$,%+]/g, ""), p = d.primaryData, last = n(p.lastSalePrice); if (!last) continue;
    return { last, reg: last, chg: n(p.percentageChange) / 100, ext: 0, high: last, low: last, vol: n(p.volume), cur: "USD", ts: Date.now() / 1000, src: "nasdaq", name: d.companyName || "" };
  } catch (e) { } }
  return null;
}
// batch: Yahoo "spark" answers up to 20 symbols in ONE request (indices ^RUT, futures GC=F, FX EURUSD=X, DXY DX-Y.NYB, shares, ETFs)
async function spark(list) {
  const out = {};
  for (let i = 0; i < list.length; i += 20) { const part = list.slice(i, i + 20);
    for (const h of ["query1", "query2"]) { try {
      const j = await get(`https://${h}.finance.yahoo.com/v7/finance/spark?symbols=${part.map(encodeURIComponent).join(",")}&range=1d&interval=5m&includePrePost=true`);
      for (const r of (j.spark && j.spark.result) || []) { const x = Array.isArray(r.response) ? r.response[0] : r.response; if (!x || !x.meta) continue; const m = x.meta, cl = (x.indicators && x.indicators.quote && x.indicators.quote[0] && x.indicators.quote[0].close) || [];
        let last = +m.regularMarketPrice; for (let k = cl.length - 1; k >= 0; k--) if (cl[k] != null) { if (x.timestamp && x.timestamp[k] > (m.regularMarketTime || 0)) last = +cl[k]; break }
        const reg = +m.regularMarketPrice, pc = +(m.chartPreviousClose || m.previousClose);
        if (reg) out[r.symbol.toUpperCase()] = { last, reg, chg: pc ? (reg - pc) / pc : 0, ext: last !== reg && reg ? (last - reg) / reg : 0, high: +m.regularMarketDayHigh || reg, low: +m.regularMarketDayLow || reg, vol: +m.regularMarketVolume || 0, cur: m.currency || "USD", ts: m.regularMarketTime, src: "yahoo", name: m.longName || m.shortName || "" } }
      break } catch (e) { } } }
  return out;
}
export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const list = [...new Set(String(new URL(req.url).searchParams.get("s") || "").toUpperCase().split(",").map(x => x.trim().replace(/^\$/, "")).filter(x => /^[A-Z0-9.^=\-]{1,15}$/.test(x)))].slice(0, 60);
  const out = await spark(list);
  const miss = list.filter(s => !out[s]).slice(0, 8); await Promise.all(miss.map(async s => { out[s] = (await yahoo(s)) || (await nasdaq(s)) }));
  return new Response(JSON.stringify({ ok: true, at: Date.now(), q: out }), { headers: { ...CORS, "content-type": "application/json", "cache-control": "public, max-age=5" } });
};
export const config = { path: "/api/quote" };
