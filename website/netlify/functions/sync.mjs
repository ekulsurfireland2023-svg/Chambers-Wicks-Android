// Chambers Wicks — keeps your phone and computer in sync.
// Each person gets a secret sync code (like ABCD-EFGH-JKLM); the app saves and loads its settings under that code.
import { getStore } from "@netlify/blobs";
import { json, CORS } from "../lib/cw.mjs";
const OK = c => /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c || "");
export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(req.url), code = (url.searchParams.get("code") || "").toUpperCase();
  if (!OK(code)) return json({ ok: false, error: "bad code" }, 400);
  const st = getStore("cw-sync");
  if (req.method === "GET") return json({ ok: true, snap: await st.get("s:" + code, { type: "json" }) });
  if (req.method === "POST") {
    const t = await req.text(); if (t.length > 4.5e6) return json({ ok: false, error: "too big" }, 413);
    let snap; try { snap = JSON.parse(t) } catch (e) { return json({ ok: false, error: "bad data" }, 400) }
    await st.setJSON("s:" + code, snap); return json({ ok: true });
  }
  return json({ ok: false }, 405);
};
export const config = { path: "/api/sync" };
