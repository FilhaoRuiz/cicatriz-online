// Guarda no aparelho os arquivos de cada versão, para a próxima abertura ser quase instantânea. Versão nova apaga a velha só depois de abrir de verdade.
self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const CASA = new URL('./', location).pathname;
// a página de entrada vem sempre da internet, então o ícone já abre na versão nova. Internet lenta, caída ou site com defeito: abre a última que funcionou
async function entrada(u) {
  const C = await caches.open('entrada'), boa = await C.match(CASA); if (u.searchParams.has('antiga') && boa) return boa;
  try { const r = await fetch(CASA, { cache: 'no-cache', ...(boa ? { signal: AbortSignal.timeout(7000) } : {}) }); if (r.status !== 200) return boa || r; const t = await r.text(); if (boa && !/v\d+\/js\/main\.js/.test(t)) return boa; const H = { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }; await C.put(CASA + '?nova', new Response(t, H)).catch(() => { }); return new Response(t, H); } catch { return boa || Response.error(); }
}
self.addEventListener('fetch', e => { const u = new URL(e.request.url), m = u.pathname.match(/\/(v\d+)\//); if (u.origin !== location.origin || e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate' && (u.pathname === CASA || u.pathname === CASA + 'index.html')) return e.respondWith(entrada(u));
  if (!m || e.request.headers.has('range')) return; e.respondWith((async () => { const C = await caches.open('cic-' + m[1]), g = await C.match(e.request); if (g) return g; const r = await fetch(e.request); if (r.status === 200) C.put(e.request, r.clone()).catch(() => { }); return r; })()); });
// a versão avisou que abriu inteira: vira a última que funcionou, e só então a anterior sai do aparelho
self.addEventListener('message', e => { if (!/^v\d+$/.test(e.data)) return; e.waitUntil((async () => { const C = await caches.open('entrada'), n = await C.match(CASA + '?nova'); if (n && (await n.clone().text()).includes(e.data + '/')) await C.put(CASA, n); const b = await C.match(CASA); if (!b || !(await b.clone().text()).includes(e.data + '/')) return; for (const k of await caches.keys()) if (k.startsWith('cic-') && k !== 'cic-' + e.data) await caches.delete(k); })().catch(() => { })); });
