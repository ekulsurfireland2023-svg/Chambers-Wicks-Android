// Chambers Wicks — shared code for the alert robot (runs on your Netlify site)
// Prices come from Binance's public market-data mirror (no account or key needed).
export const DATA = "https://data-api.binance.vision/api/v3";
export const TF = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800, "12h": 43200, "1D": 86400, "1W": 604800 };
export const BIN = { "1D": "1d", "1W": "1w" };
export const fmt = p => { const a = Math.abs(p), d = a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8; return (+p).toFixed(d) };
export const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS" };
export const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });

// ---------- Web Push (RFC 8291 encryption + VAPID) ----------
const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64 = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), c => c.charCodeAt(0)) };
const cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };
async function hmac(key, data) { const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", k, data)) }
export async function vapidKeys(st) {
  let v = await st.get("vapid", { type: "json" }); if (v) return v;
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  v = { pub: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey) };
  await st.setJSON("vapid", v); return v;
}
async function vapidAuth(st, endpoint) {
  const v = await vapidKeys(st), aud = new URL(endpoint).origin;
  const h = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))), p = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:alerts@chamberswicks.app" })));
  const key = await crypto.subtle.importKey("jwk", v.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(h + "." + p));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${v.pub}`;
}
async function encryptPush(sub, payload) {
  const ua = ub64(sub.keys.p256dh), auth = ub64(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(auth, ecdh);
  const ikm = await hmac(prkKey, cat(enc.encode("WebPush: info\0"), ua, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm.slice(0, 32));
  const cek = (await hmac(prk, cat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
export async function push(st, sub, msg) {
  try {
    const body = await encryptPush(sub, JSON.stringify(msg));
    const r = await fetch(sub.endpoint, { method: "POST", headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high", Authorization: await vapidAuth(st, sub.endpoint) }, body });
    return r.status;
  } catch (e) { return 0 }
}


export async function klines(sym, interval, limit) {
  try { const r = await fetch(`${DATA}/klines?symbol=${sym}USDT&interval=${interval}&limit=${limit}`); if (!r.ok) return null;
    return (await r.json()).map(k => ({ t: k[0] / 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })) } catch (e) { return null }
}

// ---------- Cipher B (VuManChu WaveTrend) divergences — same rules as the app ----------
const ema = (a, n) => { const o = Array(a.length).fill(null), k = 2 / (n + 1); let p = null, s = 0, c = 0;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null || !isFinite(v)) continue; if (p == null) { s += v; c++; if (c === n) { p = s / n; o[i] = p } continue } p = v * k + p * (1 - k); o[i] = p } return o };
const sma = (a, n) => { const o = Array(a.length).fill(null); for (let i = n - 1; i < a.length; i++) { let s = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (a[j] == null) { ok = false; break } s += a[j] } if (ok) o[i] = s / n } return o };
const isN = v => v != null && isFinite(v);
export function cipherWT(bars) { const src = bars.map(b => (b.h + b.l + b.c) / 3), esa = ema(src, 9), de = ema(src.map((v, i) => esa[i] == null ? null : Math.abs(v - esa[i])), 9);
  const ci = src.map((v, i) => esa[i] == null || de[i] == null ? null : de[i] === 0 ? 0 : (v - esa[i]) / (0.015 * de[i])), wt1 = ema(ci, 12); return { wt1, wt2: sma(wt1, 3) } }
export function divergences(barsIn, maxAge = 2) { const d = barsIn.slice(0, -1), n = d.length; if (n < 80) return [];
  const wt2 = cipherWT(d).wt2, frT = [], frB = [];
  for (let i = 4; i < n; i++) { const m = wt2[i - 2]; if (!isN(m) || !isN(wt2[i - 4])) continue;
    if (wt2[i - 4] < m && wt2[i - 3] < m && m > wt2[i - 1] && m > wt2[i]) frT.push(i - 2); else if (wt2[i - 4] > m && wt2[i - 3] > m && m < wt2[i - 1] && m < wt2[i]) frB.push(i - 2) }
  const out = [], add = (p, q, bull) => { if (!out.some(o => o.q === q && o.bull === bull)) out.push({ bull, p, q, tq: d[q].t, age: n - 1 - (q + 2) }) };
  const scan = (list, top, lim) => { const L = list.filter(i => top ? wt2[i] >= lim : wt2[i] <= lim); for (let j = 1; j < L.length; j++) { const p = L[j - 1], q = L[j]; if (q < n - 40) continue;
      if (top ? d[q].h > d[p].h && wt2[q] < wt2[p] : d[q].l < d[p].l && wt2[q] > wt2[p]) add(p, q, !top) } };
  scan(frT, true, 45); scan(frB, false, -65); scan(frT, true, 15); scan(frB, false, -40);
  return out.filter(o => o.age <= maxAge) }
export const DIV_TF = [["1m", "1m", 200, 1], ["3m", "3m", 200, 1], ["5m", "5m", 200, 5], ["15m", "15m", 200, 5], ["30m", "30m", 200, 5], ["1h", "1h", 200, 5], ["2h", "2h", 200, 5], ["4h", "4h", 300, 5], ["12h", "12h", 300, 5], ["1D", "1d", 300, 5], ["1W", "1w", 300, 5]];
// [timeframe, Binance interval, candles, how often to check in minutes]
export const TFNAME = { "1m": "1 min", "3m": "3 min", "5m": "5 min", "15m": "15 min", "30m": "30 min", "1h": "1 hour", "2h": "2 hour", "4h": "4 hour", "12h": "12 hour", "1D": "Daily", "1W": "Weekly" };

// ---------- Confluence: divergence + golden pocket (0.618–0.65) + support/resistance ----------
export function cwConf(H,L,C,q,bull,zones){const n=H.length;let tr=0,k=0;for(let i=Math.max(1,q-13);i<=q;i++){tr+=Math.max(H[i]-L[i],Math.abs(H[i]-C[i-1]),Math.abs(L[i]-C[i-1]));k++}const atr=tr/(k||1);
  const P=bull?L[q]:H[q],tol=Math.max(atr*.3,P*.0015),out={gp:null,sr:null},s0=Math.max(0,q-150);
  if(bull){let hi=s0;for(let i=s0;i<q;i++)if(H[i]>H[hi])hi=i;let lo=s0;for(let i=s0;i<=hi;i++)if(L[i]<L[lo])lo=i;const R=H[hi]-L[lo];if(hi>lo&&R>=3*atr){const a=H[hi]-R*.65,b=H[hi]-R*.618;if(P>=a-tol&&P<=b+tol)out.gp={lo:a,hi:b,src:"auto"}}}
  else{let lo=s0;for(let i=s0;i<q;i++)if(L[i]<L[lo])lo=i;let hi=s0;for(let i=s0;i<=lo;i++)if(H[i]>H[hi])hi=i;const R=H[hi]-L[lo];if(lo>hi&&R>=3*atr){const a=L[lo]+R*.618,b=L[lo]+R*.65;if(P>=a-tol&&P<=b+tol)out.gp={lo:a,hi:b,src:"auto"}}}
  if(zones&&zones.gp)for(const g of zones.gp){const lo=Math.min(g[0],g[1]),hi=Math.max(g[0],g[1]);if(P>=lo-tol&&P<=hi+tol){out.gp={lo,hi,src:"yours"};break}}
  if(zones&&zones.lv)for(const v of zones.lv)if(Math.abs(P-v)<=tol){out.sr={p:v,src:"yours"};break}
  if(!out.sr){const piv=[];for(let i=5;i<q-3&&i<n-5;i++){let ph=true,pl=true;for(let j=1;j<=5;j++){if(!(H[i]>H[i-j]&&H[i]>H[i+j]))ph=false;if(!(L[i]<L[i-j]&&L[i]<L[i+j]))pl=false}if(ph)piv.push(H[i]);if(pl)piv.push(L[i])}
    const near=piv.filter(v=>Math.abs(v-P)<=tol);if(near.length>=2)out.sr={p:near.reduce((a,b)=>a+b,0)/near.length,src:"auto",touches:near.length}}
  out.n=1+(out.gp?1:0)+(out.sr?1:0);return out}
