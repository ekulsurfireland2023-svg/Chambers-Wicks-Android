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
    const tried = [];
    if (!posts || !posts.length) { tried.push("syndication");
      // FixTweet / FxTwitter public API
      for (const url of [`https://api.fxtwitter.com/2/profile/${h}/statuses?count=20`, `https://api.fxtwitter.com/2/profile/${h}/statuses`]) { const t = await get(url); if (!t) { tried.push("fx:empty"); continue }
        try { const j = JSON.parse(t); const arr = []; const walk = o => { if (!o || typeof o !== "object") return; if (Array.isArray(o)) { o.forEach(walk); return } if (typeof o.text === "string" && (o.created_at || o.created_timestamp)) arr.push(o); else Object.values(o).forEach(walk) }; walk(j);
          posts = arr.map(o => ({ id: String(o.id || ""), text: String(o.text || "").replace(/https:\/\/t\.co\/\w+/g, "").trim(), at: o.created_timestamp ? o.created_timestamp * 1000 : Date.parse(o.created_at), name: (o.author || {}).name || "", url: o.url || `https://x.com/${h}/status/${o.id}` }));
          if (posts.length) break; tried.push("fx:none") } catch (e) { tried.push("fx:bad") } } }
    if (!posts || !posts.length) { // Nitter mirrors (RSS)
      for (const host of ["nitter.poast.org", "nitter.privacydev.net", "xcancel.com", "nitter.net"]) { const x = await get(`https://${host}/${h}/rss`, 6000); if (!x || !/<item>/.test(x)) { tried.push(host + ":no"); continue }
        posts = x.split("<item>").slice(1, 25).map(it => { const g = re => { const m = it.match(re); return m ? m[1] : "" }; const ttl = g(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/), link = g(/<link>([^<]+)<\/link>/); return { id: link, text: ttl.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim(), at: Date.parse(g(/<pubDate>([^<]+)<\/pubDate>/)), name: "", url: link.replace(/https?:\/\/[^/]+/, "https://x.com").replace(/#m$/, "") } });
        if (posts.length) break }
    }
    if (!posts || !posts.length) return { h, ok: false, posts: [], tried };
    posts = posts.filter(p => p.text && Date.now() - p.at < 48 * 3600e3).sort((a, b) => b.at - a.at).slice(0, 4);
    return { h, ok: true, name: (posts[0] || {}).name || "", posts };
  }));
  return new Response(JSON.stringify({ ok: true, res }), { headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "public, max-age=120" } });
};
export const config = { path: "/api/xv" };
