// Chambers Wicks — market data relay for shares, ETFs, indices, forex, futures and commodities.
//   /api/yf/v8/finance/chart/IGV?...   → candles (Yahoo; daily/weekly/monthly fall back to Stooq if Yahoo says no)
//   /api/yf/v1/finance/search?q=...     → symbol search (Yahoo + TradingView's symbol list, mapped to Yahoo tickers)
// Runs on Netlify with proper browser headers so Yahoo doesn't block the phone.
import { CORS } from "../lib/cw.mjs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const H = { "user-agent": UA, accept: "application/json,text/plain,*/*", "accept-language": "en-US,en;q=0.9" };
const out = (body, status = 200, ct = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { ...CORS, "content-type": ct, "cache-control": "public, max-age=10" } });
async function fx(u, opt = {}, ms = 8000) { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); try { return await fetch(u, { ...opt, signal: ac.signal }) } finally { clearTimeout(t) } }
async function yahoo(path, qs) {
  for (const h of ["query1", "query2"]) { try { const r = await fx(`https://${h}.finance.yahoo.com/${path}${qs}`, { headers: H }); if (r.ok) { const t = await r.text(); if (t.startsWith("{")) return t } } catch (e) { } }
  return null;
}
// ---- Stooq (free daily data, no key) ----
const STQ = { "^GSPC": "^spx", "^DJI": "^dji", "^IXIC": "^ndq", "^NDX": "^ndx", "^RUT": "^rut", "^VIX": "^vix", "^FTSE": "^ukx", "^GDAXI": "^dax", "^FCHI": "^cac", "^N225": "^nkx", "^HSI": "^hsi", "^STOXX50E": "^stx", "DX-Y.NYB": "dx.f", "GC=F": "gc.f", "SI=F": "si.f", "CL=F": "cl.f", "BZ=F": "cb.f", "NG=F": "ng.f", "HG=F": "hg.f", "ES=F": "es.f", "NQ=F": "nq.f", "YM=F": "ym.f", "ZB=F": "zb.f", "^TNX": "10usy.b" };
const SFX = { ".L": ".uk", ".DE": ".de", ".F": ".de", ".T": ".jp", ".HK": ".hk", ".PA": ".fr", ".AS": ".nl", ".MC": ".es", ".MI": ".it", ".SW": ".ch", ".TO": ".ca", ".AX": ".au" };
function stooqSym(y) { if (STQ[y]) return STQ[y]; let m = y.match(/^([A-Z]{6})=X$/); if (m) return m[1].toLowerCase(); m = y.match(/^(.+?)(\.[A-Z]{1,3})$/); if (m) return SFX[m[2]] ? m[1].toLowerCase() + SFX[m[2]] : null; if (/^[A-Z.\-]{1,6}$/.test(y)) return y.toLowerCase().replace(/-/g, ".") + ".us"; return null }
async function stooqChart(y, interval, p1, p2) {
  const s = stooqSym(y), i = { "1d": "d", "1wk": "w", "1mo": "m" }[interval]; if (!s || !i) return null;
  try { const r = await fx(`https://stooq.com/q/d/l/?s=${encodeURIComponent(s)}&i=${i}`, { headers: H }); if (!r.ok) return null; const csv = await r.text(); if (!/^Date,/i.test(csv)) return null;
    const ts = [], o = [], h = [], l = [], c = [], v = [];
    for (const ln of csv.trim().split("\n").slice(1)) { const f = ln.split(","); const t = Date.parse(f[0] + "T14:30:00Z") / 1000; if (!isFinite(t) || (p1 && t < p1) || (p2 && t > p2)) continue; ts.push(t); o.push(+f[1]); h.push(+f[2]); l.push(+f[3]); c.push(+f[4]); v.push(+f[5] || 0) }
    if (!ts.length) return null; const last = c[c.length - 1], prev = c[c.length - 2] || last;
    return JSON.stringify({ chart: { result: [{ meta: { symbol: y, currency: "USD", regularMarketPrice: last, chartPreviousClose: prev, previousClose: prev, regularMarketDayHigh: h[h.length - 1], regularMarketDayLow: l[l.length - 1], regularMarketVolume: v[v.length - 1], dataSource: "stooq" }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } });
  } catch (e) { return null }
}
// ---- TradingView symbol search → Yahoo tickers ----
const EXS = { LSE: ".L", XETR: ".DE", FWB: ".F", TSX: ".TO", TSXV: ".V", ASX: ".AX", HKEX: ".HK", TSE: ".T", NSE: ".NS", BSE: ".BO", SIX: ".SW", MIL: ".MI", BME: ".MC", OMXSTO: ".ST", OMXCOP: ".CO", OMXHEX: ".HE", OSL: ".OL", KRX: ".KS", TWSE: ".TW", SSE: ".SS", SZSE: ".SZ", SGX: ".SI", JSE: ".JO", BMFBOVESPA: ".SA", BMV: ".MX", EURONEXT: null };
const EUN = { FR: ".PA", NL: ".AS", BE: ".BR", PT: ".LS", IE: ".IR" };
const IDX = { SPX: "^GSPC", NDX: "^NDX", IXIC: "^IXIC", DJI: "^DJI", RUT: "^RUT", VIX: "^VIX", DXY: "DX-Y.NYB", UKX: "^FTSE", DAX: "^GDAXI", DEU40: "^GDAXI", CAC40: "^FCHI", PX1: "^FCHI", NI225: "^N225", HSI: "^HSI", SX5E: "^STOXX50E", TNX: "^TNX", US10Y: "^TNX", ISEQ: "^ISEQ", IBEX35: "^IBEX", FTMIB: "FTSEMIB.MI", AXJO: "^AXJO", XJO: "^AXJO", NIFTY: "^NSEI", SENSEX: "^BSESN", KOSPI: "^KS11", TX60: "^GSPTSE", SOX: "^SOX" };
function tvToYahoo(x) {
  const sym = String(x.symbol || "").replace(/<\/?em>/g, ""), ex = String(x.exchange || "").toUpperCase(), ty = String(x.type || "");
  if (ty === "crypto" || ty === "spread" || ty === "economic") return null;
  if (ty === "index") return IDX[sym] || null;
  if (ty === "forex") return /^[A-Z]{6}$/.test(sym) ? sym + "=X" : null;
  if (ty === "futures") { const root = sym.replace(/\d*!$/, "").replace(/[FGHJKMNQUVXZ]\d{4}$/, ""); return root && root.length <= 3 ? root + "=F" : null }
  if (["NASDAQ", "NYSE", "AMEX", "NYSE ARCA", "ARCA", "CBOE", "BATS", "OTC", "NYSEARCA"].includes(ex)) return sym.replace(/\./g, "-");
  if (ex === "EURONEXT") { const s = EUN[String(x.country || "").toUpperCase()]; return s ? sym + s : null }
  const s = EXS[ex]; return s ? sym.replace(/\./g, "-") + s : null;
}
async function tvSearch(q) {
  try { const r = await fx(`https://symbol-search.tradingview.com/symbol_search/v3/?text=${encodeURIComponent(q)}&hl=0&exchange=&lang=en&search_type=undefined&domain=production&sort_by_country=US`, { headers: { ...H, origin: "https://www.tradingview.com", referer: "https://www.tradingview.com/" } }, 6000);
    if (!r.ok) return []; const j = await r.json(); const L = Array.isArray(j) ? j : (j.symbols || []);
    return L.map(x => { const y = tvToYahoo(x); return y ? { symbol: y, longname: String(x.description || "").replace(/<\/?em>/g, ""), shortname: String(x.description || "").replace(/<\/?em>/g, ""), exchDisp: x.exchange, exchange: x.exchange, quoteType: { stock: "EQUITY", fund: "ETF", dr: "EQUITY", index: "INDEX", forex: "CURRENCY", futures: "FUTURE", bond: "BOND" }[x.type] || String(x.type || "").toUpperCase(), typeDisp: x.type, src: "tv" } : null }).filter(Boolean);
  } catch (e) { return [] }
}
export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const u = new URL(req.url), path = u.pathname.replace(/^\/api\/yf\/?/, ""), qs = u.search;
  if (/^tv\/search/.test(path)) { // every market TradingView lists (crypto spot + perps on every exchange, shares, funds, indices, futures, FX)
    const q = u.searchParams.get("q") || "";
    try { const r = await fx(`https://symbol-search.tradingview.com/symbol_search/v3/?text=${encodeURIComponent(q)}&hl=0&exchange=${encodeURIComponent((u.searchParams.get("ex") || "").toUpperCase().replace(/[^A-Z0-9]/g, ""))}&lang=en&search_type=undefined&domain=production&sort_by_country=US`, { headers: { ...H, origin: "https://www.tradingview.com", referer: "https://www.tradingview.com/" } }, 7000);
      const j = await r.json(); const L = (Array.isArray(j) ? j : (j.symbols || [])).map(x => ({ s: String(x.symbol || "").replace(/<\/?em>/g, ""), d: String(x.description || "").replace(/<\/?em>/g, ""), t: x.type, e: x.source_id || x.exchange, ex: x.exchange, c: x.country, ts: x.typespecs || [], y: tvToYahoo(x) }));
      return out({ ok: true, r: L });
    } catch (e) { return out({ ok: false, r: [] }) }
  }
  if (/^v1\/finance\/search/.test(path)) {
    const q = u.searchParams.get("q") || ""; const [yt, tv] = await Promise.all([yahoo(path, qs), tvSearch(q)]);
    let quotes = []; try { quotes = (JSON.parse(yt || "{}").quotes || []) } catch (e) { }
    const seen = new Set(quotes.map(x => x.symbol)); for (const x of tv) if (!seen.has(x.symbol)) { seen.add(x.symbol); quotes.push(x) }
    return out({ quotes: quotes.slice(0, 40), count: quotes.length });
  }
  if (/^v8\/finance\/chart\//.test(path)) {
    const t = await yahoo(path, qs); if (t) { try { const j = JSON.parse(t); if (j.chart && j.chart.result && j.chart.result[0] && (j.chart.result[0].timestamp || []).length) return out(t) } catch (e) { } }
    const y = decodeURIComponent(path.split("/").pop()), iv = u.searchParams.get("interval") || (u.searchParams.get("range") ? "1d" : ""), p1 = +u.searchParams.get("period1") || 0, p2 = +u.searchParams.get("period2") || 0;
    const s = await stooqChart(y, iv === "60m" || iv === "1m" || iv === "5m" || iv === "15m" || iv === "30m" ? null : (iv || "1d"), p1, p2); if (s) return out(s);
    return t ? out(t) : out({ chart: { result: null, error: { code: "Not Found", description: "No data for " + y } } }, 404);
  }
  const t = await yahoo(path, qs); return t ? out(t) : out({ error: "unavailable" }, 502);
};
export const config = { path: ["/api/yf", "/api/yf/*"] };
