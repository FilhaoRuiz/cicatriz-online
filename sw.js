// Guarda no aparelho os arquivos de cada versão, para a próxima abertura ser quase instantânea. Versão nova apaga a velha.
self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const CASA = new URL('./', location).pathname;
self.addEventListener('fetch', e => { const u = new URL(e.request.url), m = u.pathname.match(/\/(v\d+)\//); if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // a página de entrada vem sempre da internet, então o ícone já abre na versão nova. Sem internet, usa a última guardada
  if (e.request.mode === 'navigate' && (u.pathname === CASA || u.pathname === CASA + 'index.html')) return e.respondWith((async () => { const C = await caches.open('entrada'); try { const r = await fetch(CASA, { cache: 'no-cache' }); if (r.status === 200) C.put(CASA, r.clone()).catch(() => { }); return r; } catch { return await C.match(CASA) || Response.error(); } })());
  if (!m || e.request.headers.has('range')) return; e.respondWith((async () => { const C = await caches.open('cic-' + m[1]), g = await C.match(e.request); if (g) return g; const r = await fetch(e.request); if (r.status === 200) C.put(e.request, r.clone()).catch(() => { }); return r; })()); });
self.addEventListener('message', e => { if (/^v\d+$/.test(e.data)) e.waitUntil(caches.keys().then(L => Promise.all(L.filter(k => k.startsWith('cic-') && k !== 'cic-' + e.data).map(k => caches.delete(k))))); });
