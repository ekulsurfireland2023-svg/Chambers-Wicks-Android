// Chambers Wicks — X Voices on Market Pulse. /api/xv?h=CryptoMichNL,BCBacker → recent posts straight from X's public embed timeline (no login).
const H = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", accept: "text/html,application/json" };
const get = async (u, ms = 8000) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: H, signal: ac.signal, redirect: "follow" }); return r.ok ? await r.text() : "" } catch (e) { return "" } finally { clearTimeout(t) } };
function fromNext(html) {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/); if (!m) return null;
  let j; try { j = JSON.parse(m[1]) } catch (e) { return null }
  const ents = (((j.props || {}).pageProps || {}).timeline || {}).entries || [];
  const out = [];
  for (const e of ents) { const t = (e.content || {}).tweet; if (!t) continue; const u = t.user || {};
    out.push({ id: t.id_str, text: (t.full_text || t.text || "").replace(/https:\/\/t\.co\/\w+/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim(), at: Date.parse(t.created_at), name: u.name || "", rt: !!t.retweeted_status, url: `https://x.com/${u.screen_name || ""}/status/${t.id_str}` }) }
  return out;
}
export default async (req) => {
  const u = new URL(req.url), hs = (u.searchParams.get("h") || "").split(",").map(s => s.replace(/[^\w]/g, "")).filter(Boolean).slice(0, 8);
  const res = await Promise.all(hs.map(async h => {
    let posts = null;
    for (const url of [`https://syndication.twitter.com/srv/timeline-profile/screen-name/${h}?showReplies=false`, `https://syndication.x.com/srv/timeline-profile/screen-name/${h}`]) { const html = await get(url); posts = fromNext(html); if (posts && posts.length) break }
    if (!posts) return { h, ok: false, posts: [] };
    posts = posts.filter(p => p.text && Date.now() - p.at < 48 * 3600e3).sort((a, b) => b.at - a.at).slice(0, 4);
    return { h, ok: true, name: (posts[0] || {}).name || "", posts };
  }));
  return new Response(JSON.stringify({ ok: true, res }), { headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "public, max-age=120" } });
};
export const config = { path: "/api/xv" };
