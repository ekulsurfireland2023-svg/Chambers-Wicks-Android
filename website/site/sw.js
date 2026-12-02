/* Chambers Wicks Charts - shows alert notifications on the phone and opens the right chart when tapped */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { try { await c.focus(); c.postMessage({ cw: "openSym", url }); return; } catch (err) {} }
    await self.clients.openWindow(url);
  })());
});
/* 24/7 alerts: a push from your alert server arrives here even when the app is closed */
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "🔔 Chambers Wicks alert", {
    body: d.body || "", tag: d.tag || "cw-push", renotify: true, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", timestamp: d.ts || Date.now(),
    vibrate: [200, 100, 200, 100, 300], data: { url: d.url || "/" }
  }));
});
