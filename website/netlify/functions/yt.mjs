// Chambers Wicks — YouTube channel tiles on Market Pulse. /api/yt?ch=<channelId> → { live: videoId|null, videos:[...] }
// Runs on Netlify with a consent cookie so YouTube's EU consent page never gets in the way.
import { json } from "../lib/cw.mjs";
const H = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", cookie: "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20210328-17-p0.en+FX+999" };
const txt = async (u, ms = 7000) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: H, signal: ac.signal, redirect: "follow" }); return r.ok ? await r.text() : "" } catch (e) { return "" } finally { clearTimeout(t) } };
function liveFrom(h) {
  if (!h) return null;
  const live = /"isLiveNow":true/.test(h) || /"isLive":true/.test(h) || /"style":"LIVE"/.test(h);
  if (!live) return null;
  const m = h.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || h.match(/"videoDetails":\{"videoId":"([\w-]{11})"/) || h.match(/"videoId":"([\w-]{11})"/);
  return m ? m[1] : null;
}
export default async (req) => {
  const u = new URL(req.url), ch = (u.searchParams.get("ch") || "").replace(/[^\w-]/g, "");
  if (!ch) return json({ ok: false, error: "no channel" }, 400);
  const [feed, lp] = await Promise.all([txt(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch}`), txt(`https://www.youtube.com/channel/${ch}/live`)]);
  let live = liveFrom(lp);
  const videos = [];
  for (const e of feed.split("<entry>").slice(1, 16)) {
    const g = re => { const m = e.match(re); return m ? m[1] : "" };
    videos.push({ id: g(/<yt:videoId>([^<]+)</), t: g(/<title>([^<]*)</).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"), d: Date.parse(g(/<published>([^<]+)</)), img: g(/<media:thumbnail url="([^"]+)"/), views: +g(/<media:statistics views="(\d+)"/) || 0 });
  }
  // a stream that just started may only show up on its watch page: check the newest upload too
  if (!live && videos[0] && Date.now() - videos[0].d < 12 * 3600e3) { const w = await txt(`https://www.youtube.com/watch?v=${videos[0].id}`); if (/"isLiveNow":true/.test(w)) live = videos[0].id }
  return new Response(JSON.stringify({ ok: true, live, videos }), { headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" } });
};
export const config = { path: "/api/yt" };
