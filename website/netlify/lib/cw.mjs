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
  if (msg && msg.tf && msg.title && !msg._tf) { const n = TFNAME[msg.tf] || msg.tf; msg._tf = 1; msg.title = n + " · " + msg.title.split(" · " + n).join("").replace(" · " + msg.tf + " ·", " ·"); msg.body = "(" + n + " chart) " + (msg.body || "") }
  { const q = globalThis.__cwQ; if (q && q.on && !msg.urgent && !/★ (9|10)\/10/.test(msg.title || "")) { if (!q.seen.has(msg.tag)) { q.seen.add(msg.tag); q.held.push({ title: msg.title, body: msg.body, url: msg.url, t: Date.now() }) } return 201 } }
  { const q = globalThis.__cwQ; if (q && q.log) q.log.push((msg.tag || "x").split("-")[0]) }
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
export function divClean(H,L,W,p,q,bull){/* a divergence only counts if the straight line between the two lows (or highs) isn't broken by anything in between — on price AND on Cipher B — and both ends are real swing points */
  const P=bull?L:H,n=P.length,snap=k=>{let b=k;for(let i=Math.max(0,k-3);i<=Math.min(n-1,k+3);i++)if(bull?P[i]<P[b]:P[i]>P[b])b=i;return b};
  const a=snap(p),z=Math.min(n-1,Math.max(snap(q),q));if(z-a>=2){const tol=Math.abs(P[a])*.0006;for(let i=a+1;i<z;i++){const lp=P[a]+(P[z]-P[a])*(i-a)/(z-a);if(bull?P[i]<lp-tol:P[i]>lp+tol)return false}}
  if(q-p>=2)for(let i=p+1;i<q;i++){const lw=W[p]+(W[q]-W[p])*(i-p)/(q-p);if(isFinite(W[i])&&(bull?W[i]<lw-2:W[i]>lw+2))return false}
  return true}
export function divergences(barsIn, maxAge = 2) { const d = barsIn.slice(0, -1), n = d.length; if (n < 80) return [];
  const wt2 = cipherWT(d).wt2, frT = [], frB = [];
  for (let i = 4; i < n; i++) { const m = wt2[i - 2]; if (!isN(m) || !isN(wt2[i - 4])) continue;
    if (wt2[i - 4] < m && wt2[i - 3] < m && m > wt2[i - 1] && m > wt2[i]) frT.push(i - 2); else if (wt2[i - 4] > m && wt2[i - 3] > m && m < wt2[i - 1] && m < wt2[i]) frB.push(i - 2) }
  const out = [], add = (p, q, bull, hid) => { if (!out.some(o => o.q === q && o.bull === bull)) out.push({ bull, hid: !!hid, p, q, tq: d[q].t, age: n - 1 - (q + 2) }) };
  const scan = (list, top, lim) => { const bey = i => top ? wt2[i] >= lim : wt2[i] <= lim, L = list.filter((i, k) => bey(i) || (k > 0 && bey(list[k - 1]))); for (let j = 1; j < L.length; j++) { const p = L[j - 1], q = L[j]; if (!bey(p) || q < n - 40) continue;
      const xH = i => Math.max(...d.slice(Math.max(0, i - 4), i + 3).map(b => b.h)), xL = i => Math.min(...d.slice(Math.max(0, i - 4), i + 3).map(b => b.l)); if ((top ? xH(q) > xH(p) && wt2[q] < wt2[p] : xL(q) < xL(p) && wt2[q] > wt2[p]) && divClean(d.map(b=>b.h), d.map(b=>b.l), wt2, p, q, !top)) add(p, q, !top) } };
  scan(frT, true, 45); scan(frB, false, -65); scan(frT, true, 15); scan(frB, false, -40);
  const scanH = (list, top, lim) => { const L = list.filter(i => top ? wt2[i] >= lim : wt2[i] <= lim); for (let j = 1; j < L.length; j++) { const p = L[j - 1], q = L[j]; if (q < n - 40) continue; if ((top ? d[q].h < d[p].h && wt2[q] > wt2[p] + 2 : d[q].l > d[p].l && wt2[q] < wt2[p] - 2) && divClean(d.map(b=>b.h), d.map(b=>b.l), wt2, p, q, !top)) add(p, q, !top, 1) } };
  scanH(frT, true, 15); scanH(frB, false, -40);
  return out.filter(o => o.age <= maxAge) }
export const DIV_TF = [["1m", "1m", 200, 1], ["3m", "3m", 200, 1], ["5m", "5m", 200, 5], ["15m", "15m", 200, 5], ["30m", "30m", 200, 5], ["1h", "1h", 200, 5], ["2h", "2h", 200, 5], ["4h", "4h", 300, 5], ["12h", "12h", 300, 5], ["1D", "1d", 300, 5], ["1W", "1w", 300, 5]];
// [timeframe, Binance interval, candles, how often to check in minutes]
export const TFNAME = { "1m": "1 min", "3m": "3 min", "5m": "5 min", "15m": "15 min", "30m": "30 min", "1h": "1 hour", "2h": "2 hour", "4h": "4 hour", "12h": "12 hour", "1D": "Daily", "1W": "Weekly", "1d": "Daily", "1w": "Weekly" };

// ---------- Confluence: divergence + golden pocket + S/R + EMAs, VWAPs, opens, highs/lows, naked POCs, value areas — rated 1–10 ----------
export function cwConf(H,L,C,q,bull,zones,levels,tfSec){const n=H.length;let tr=0,k=0;for(let i=Math.max(1,q-13);i<=q;i++){tr+=Math.max(H[i]-L[i],Math.abs(H[i]-C[i-1]),Math.abs(L[i]-C[i-1]));k++}const atr=tr/(k||1);
  const P=bull?L[q]:H[q],tol=Math.max(atr*.3,P*.0015),out={gp:null,sr:null},s0=Math.max(0,q-150);
  if(bull){let hi=s0;for(let i=s0;i<q;i++)if(H[i]>H[hi])hi=i;let lo=s0;for(let i=s0;i<=hi;i++)if(L[i]<L[lo])lo=i;const R=H[hi]-L[lo];if(hi>lo&&R>=3*atr){const a=H[hi]-R*.65,b=H[hi]-R*.618;if(P>=a-tol&&P<=b+tol)out.gp={lo:a,hi:b,src:"auto"}}}
  else{let lo=s0;for(let i=s0;i<q;i++)if(L[i]<L[lo])lo=i;let hi=s0;for(let i=s0;i<=lo;i++)if(H[i]>H[hi])hi=i;const R=H[hi]-L[lo];if(lo>hi&&R>=3*atr){const a=L[lo]+R*.618,b=L[lo]+R*.65;if(P>=a-tol&&P<=b+tol)out.gp={lo:a,hi:b,src:"auto"}}}
  if(zones&&zones.gp)for(const g of zones.gp){const lo=Math.min(g[0],g[1]),hi=Math.max(g[0],g[1]);if(P>=lo-tol&&P<=hi+tol){out.gp={lo,hi,src:"yours"};break}}
  if(zones&&zones.lv)for(const v of zones.lv)if(Math.abs(P-v)<=tol){out.sr={p:v,src:"yours"};break}
  if(!out.sr){const piv=[];for(let i=5;i<q-3&&i<n-5;i++){let ph=true,pl=true;for(let j=1;j<=5;j++){if(!(H[i]>H[i-j]&&H[i]>H[i+j]))ph=false;if(!(L[i]<L[i-j]&&L[i]<L[i+j]))pl=false}if(ph)piv.push(H[i]);if(pl)piv.push(L[i])}
    const near=piv.filter(v=>Math.abs(v-P)<=tol);if(near.length>=2)out.sr={p:near.reduce((a,b)=>a+b,0)/near.length,src:"auto",touches:near.length}}
  out.lv=[];if(levels&&levels.length){const seen=new Set();for(const x of levels.filter(x=>Math.abs(P-x.p)<=tol).sort((a,b)=>Math.abs(P-a.p)-Math.abs(P-b.p))){if(seen.has(x.name))continue;seen.add(x.name);out.lv.push({p:x.p,name:x.name,kind:x.kind});if(out.lv.length>=6)break}}
  out.n=1+(out.gp?1:0)+(out.sr?1:0)+out.lv.length;out.score=cwConfScore(out,tfSec);return out}
export function cwLevels(B){const L=[],add=(p,name,kind)=>{if(isFinite(p)&&p>0)L.push({p,name,kind:kind||"lvl"})};
  const emaL=(c,n)=>{if(c.length<n)return null;let e=0;for(let i=0;i<n;i++)e+=c[i];e/=n;const k=2/(n+1);for(let i=n;i<c.length;i++)e=c[i]*k+e*(1-k);return e};
  const smaL=(c,n)=>c.length<n?null:c.slice(-n).reduce((a,b)=>a+b,0)/n;
  const wkKey=t=>Math.floor((t/86400+3)/7),moKey=t=>{const d=new Date(t*1000);return d.getUTCFullYear()*12+d.getUTCMonth()},qKey=t=>{const d=new Date(t*1000);return d.getUTCFullYear()*4+Math.floor(d.getUTCMonth()/3)},yKey=t=>new Date(t*1000).getUTCFullYear();
  const D=B.D,W=B.W,H1=B.H1,H4=B.H4;
  if(D&&D.length>25){const c=D.map(b=>b.c);for(const n of[20,50,100,200]){const v=emaL(c,n);if(v)add(v,n+"D EMA","ma")}const s2=smaL(c,200);if(s2)add(s2,"200D SMA","ma");
    const last=D[D.length-1],prev=D[D.length-2];add(last.o,"Daily open","open");if(prev){add(prev.h,"Previous day high","hl");add(prev.l,"Previous day low","hl")}
    const grp=(key,cur)=>D.filter(b=>key(b.t)===cur);const span=a=>a.length?{o:a[0].o,h:Math.max(...a.map(b=>b.h)),l:Math.min(...a.map(b=>b.l))}:null;
    const wk=wkKey(last.t),tw=span(grp(wkKey,wk)),pw=span(grp(wkKey,wk-1));if(tw)add(tw.o,"Weekly open","open");if(pw){add(pw.h,"Previous week high","hl");add(pw.l,"Previous week low","hl")}
    const mo=moKey(last.t),tm=span(grp(moKey,mo)),pm=span(grp(moKey,mo-1));if(tm)add(tm.o,"Monthly open","open");if(pm){add(pm.h,"Previous month high","hl");add(pm.l,"Previous month low","hl")}
    const tq=span(grp(qKey,qKey(last.t)));if(tq&&D.filter(b=>qKey(b.t)===qKey(last.t)).length<D.length)add(tq.o,"Quarterly open","open");
    const ty=span(grp(yKey,yKey(last.t)));if(ty&&D[0]&&yKey(D[0].t)<yKey(last.t))add(ty.o,"Yearly open","open")}
  if(W&&W.length>20){const c=W.map(b=>b.c);for(const n of[20,21,50,100,200]){const v=emaL(c,n);if(v)add(v,n+"W EMA","ma")}const s20=smaL(c,20);if(s20)add(s20,"20W SMA","ma");const s21=smaL(c,21);if(s21)add(s21,"21W SMA","ma")}
  const vwap=(bars,from)=>{let pv=0,vv=0;for(const b of bars)if(b.t>=from){const tp=(b.h+b.l+b.c)/3;pv+=tp*b.v;vv+=b.v}return vv>0?pv/vv:null};
  if(H1&&H1.length>24){const t=H1[H1.length-1].t,day=Math.floor(t/86400)*86400,wk=(wkKey(t)*7-3)*86400;add(vwap(H1,day),"Daily VWAP","vwap");add(vwap(H1,wk),"Weekly VWAP","vwap")}
  if(H4&&H4.length>30){const t=H4[H4.length-1].t,d=new Date(t*1000),ms=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;if(H4[0].t<=ms)add(vwap(H4,ms),"Monthly VWAP","vwap");
    let lo=0,hi=0;for(let i=1;i<H4.length;i++){if(H4[i].l<H4[lo].l)lo=i;if(H4[i].h>H4[hi].h)hi=i}add(vwap(H4,H4[lo].t),"VWAP anchored to the swing low","vwap");add(vwap(H4,H4[hi].t),"VWAP anchored to the swing high","vwap")}
  /* naked points of control: the busiest price of a past day/week that price hasn't been back to since */
  const poc=(bars)=>{if(!bars.length)return null;const lo=Math.min(...bars.map(b=>b.l)),hi=Math.max(...bars.map(b=>b.h));if(!(hi>lo))return null;const N=30,st=(hi-lo)/N,v=new Array(N).fill(0);
    for(const b of bars){const a=Math.max(0,Math.floor((b.l-lo)/st)),z=Math.min(N-1,Math.floor((b.h-lo)/st)),per=b.v/(z-a+1);for(let i=a;i<=z;i++)v[i]+=per}let m=0;for(let i=1;i<N;i++)if(v[i]>v[m])m=i;return lo+(m+.5)*st};
  const naked=(bars,key,label,keep)=>{const groups=new Map();for(const b of bars){const k=key(b.t);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b)}const ks=[...groups.keys()].sort((a,b)=>a-b).slice(0,-1).slice(-keep);
    for(const k of ks){const g=groups.get(k),p=poc(g);if(p==null)continue;const end=g[g.length-1].t;if(!bars.some(b=>b.t>end&&b.l<=p&&b.h>=p)){const dt=new Date(g[0].t*1000);add(p,`Naked ${label} POC (${dt.getUTCDate()}/${dt.getUTCMonth()+1})`,"poc")}}};
  if(H1&&H1.length>48)naked(H1,t=>Math.floor(t/86400),"daily",8);
  if(H4&&H4.length>84)naked(H4,wkKey,"weekly",6);
  try{cwLevelsVA(B,L)}catch(e){}
  return L}
/* value area (70%) + POC of the previous day and week */
function cwVA(bars){if(!bars||bars.length<3)return null;const lo=Math.min(...bars.map(b=>b.l)),hi=Math.max(...bars.map(b=>b.h));if(!(hi>lo))return null;const N=30,st=(hi-lo)/N,v=new Array(N).fill(0);
  for(const b of bars){const a=Math.max(0,Math.floor((b.l-lo)/st)),z=Math.min(N-1,Math.floor((b.h-lo)/st)),per=b.v/(z-a+1);for(let i=a;i<=z;i++)v[i]+=per}
  let m=0;for(let i=1;i<N;i++)if(v[i]>v[m])m=i;const tot=v.reduce((x,y)=>x+y,0);let a=m,z=m,acc=v[m];while(acc<tot*.7&&(a>0||z<N-1)){const nl=a>0?v[a-1]:-1,nh=z<N-1?v[z+1]:-1;if(nh>=nl){z++;acc+=v[z]}else{a--;acc+=v[a]}}
  return{poc:lo+(m+.5)*st,val:lo+a*st,vah:lo+(z+1)*st}}
function cwLevelsVA(B,L){const add=(p,name)=>{if(isFinite(p)&&p>0)L.push({p,name,kind:"va"})};const wkKey=t=>Math.floor((t/86400+3)/7);
  const prevGroup=(bars,key)=>{if(!bars||!bars.length)return null;const cur=key(bars[bars.length-1].t);const g=bars.filter(b=>key(b.t)===cur-1);return g.length?g:null};
  const d=cwVA(prevGroup(B.H1,t=>Math.floor(t/86400)));if(d){add(d.vah,"Previous day VAH");add(d.val,"Previous day VAL");add(d.poc,"Previous day POC")}
  const w=cwVA(prevGroup(B.H4,wkKey));if(w){add(w.vah,"Previous week VAH");add(w.val,"Previous week VAL");add(w.poc,"Previous week POC")}return L}
/* how much each reason counts towards the 1–10 confluence rating */
export function cwLvW(name){const n=String(name);
  if(/200W/.test(n))return 2;if(/100W/.test(n))return 1.6;if(/50W/.test(n))return 1.5;if(/2[01]W/.test(n))return 1.4;
  if(/200D/.test(n))return 1.5;if(/100D/.test(n))return 1.2;if(/50D/.test(n))return 1.1;if(/20D/.test(n))return .8;
  if(/Yearly open/.test(n))return 1.8;if(/Quarterly open|Monthly open/.test(n))return 1.5;if(/Weekly open/.test(n))return 1.2;if(/Daily open/.test(n))return .7;
  if(/month (high|low)/.test(n))return 1.4;if(/week (high|low)/.test(n))return 1.1;if(/day (high|low)/.test(n))return .7;
  if(/Naked weekly POC/.test(n))return 1.6;if(/Naked daily POC/.test(n))return 1.2;if(/week (VAH|VAL|POC)/.test(n))return 1.1;if(/day (VAH|VAL|POC)/.test(n))return .8;
  if(/Monthly VWAP|anchored/.test(n))return 1.2;if(/Weekly VWAP/.test(n))return 1;if(/Daily VWAP/.test(n))return .7;return .8}
export function cwConfScore(cf,tfSec){const s=tfSec||3600;const dw=s>=604800?3:s>=86400?2.5:s>=43200?2.2:s>=14400?2:s>=7200?1.7:s>=3600?1.5:s>=1800?1.2:s>=900?1:s>=300?.8:.6;
  let t=dw;if(cf.gp)t+=cf.gp.src==="yours"?2:1.5;if(cf.sr)t+=cf.sr.src==="yours"?1.5:Math.min(2,1+.3*((cf.sr.touches||2)-2));for(const x of cf.lv||[])t+=cwLvW(x.name);
  return Math.max(1,Math.min(10,Math.round(t*1.1)))}

/* a divergence that's building right now (not confirmed yet) — only reported at a strong confluence zone */
export function cbdFormingCore(H,L,C,T,wt2,bull,zones,levels){const n=H.length;if(n<80)return null;const lim=bull?-40:40;let p=-1;
  for(let i=n-4;i>=Math.max(4,n-45);i--){const m=wt2[i];if(!isFinite(m))continue;const piv=bull?(wt2[i-2]>m&&wt2[i-1]>m&&m<wt2[i+1]&&m<wt2[i+2]&&m<=lim):(wt2[i-2]<m&&wt2[i-1]<m&&m>wt2[i+1]&&m>wt2[i+2]&&m>=lim);if(piv){p=i;break}}
  if(p<0)return null;let j=n-1;for(let i=n-3;i<n;i++){if(bull?L[i]<L[j]:H[i]>H[j])j=i}if(j<=p+3)return null;
  const pp=bull?L[p]:H[p],pj=bull?L[j]:H[j];if(bull?!(pj<pp):!(pj>pp))return null;if(!(isFinite(wt2[j])&&(bull?wt2[j]>wt2[p]+2:wt2[j]<wt2[p]-2)))return null;
  if(!divClean(H,L,wt2,p,j,bull))return null;const cf=cwConf(H,L,C,j,bull,zones,levels,T[n-1]-T[n-2]);if(!(cf.score>=5&&cf.n>=3))return null;
  const curl=isFinite(wt2[n-2])&&(bull?wt2[n-1]>wt2[n-2]:wt2[n-1]<wt2[n-2]);
  return{bull,forming:true,p,q:j,tp:T[p],tq:T[j],pp,pq:pj,wp:wt2[p],wq:wt2[j],age:0,curl,conf:cf}}

export function formingDivs(bars, zones, levels) { if (!bars || bars.length < 90) return []; const H = bars.map(b => b.h), L = bars.map(b => b.l), C = bars.map(b => b.c), T = bars.map(b => b.t), wt2 = cipherWT(bars).wt2, out = [];
  for (const bull of [true, false]) { try { const f = cbdFormingCore(H, L, C, T, wt2, bull, zones, levels); if (f) out.push(f) } catch (e) { } } return out }

// ===== big-move ("spike") detection + matching news headlines =====
// a coin is "spiking" when it moves 4%+ in 15 minutes or 6%+ in an hour (5-minute candles, newest last)
export function spikeCheck(k) {
  if (!k || k.length < 13) return null; const last = k[k.length - 1].c;
  const p15 = (last / k[k.length - 3].o - 1) * 100, p60 = (last / k[k.length - 12].o - 1) * 100;
  if (Math.abs(p15) >= 4) return { pct: p15, win: "15 min", px: last };
  if (Math.abs(p60) >= 6) return { pct: p60, win: "1 hour", px: last };
  return null;
}
const FEEDS = [["CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"], ["Cointelegraph", "https://cointelegraph.com/rss"], ["Decrypt", "https://decrypt.co/feed"], ["The Block", "https://www.theblock.co/rss.xml"]];
export async function headlines() {
  const out = [];
  await Promise.all(FEEDS.map(async ([src, u]) => { try {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000); const r = await fetch(u, { signal: ac.signal, headers: { "user-agent": "Mozilla/5.0 ChambersWicks" } }); clearTimeout(t); if (!r.ok) return; const x = await r.text();
    for (const m of x.matchAll(/<item[\s\S]*?<\/item>/g)) { const it = m[0], g = tag => { const z = it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return z ? z[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "").trim() : "" };
      const title = g("title").replace(/&amp;/g, "&").replace(/&#8217;|&#039;|&apos;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"'); if (title) out.push({ src, title, link: g("link"), t: Date.parse(g("pubDate")) || 0 }) }
  } catch (e) { } }));
  return out.sort((a, b) => b.t - a.t);
}
export function newsFor(items, base, name) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), nm = String(name || "").trim();
  const rx = [new RegExp(`(^|[^A-Za-z0-9])\\$?${esc(base)}([^A-Za-z0-9]|$)`)]; if (nm && nm.toUpperCase() !== base && nm.length > 3) rx.push(new RegExp(`\\b${esc(nm)}\\b`, "i"));
  const day = Date.now() - 36 * 3600e3; return items.filter(x => (!x.t || x.t > day) && rx.some(r => r.test(x.title))).slice(0, 4);
}
