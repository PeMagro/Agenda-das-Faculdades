// Service worker: guarda os arquivos do app para abrir rápido e funcionar sem internet.
// Os dados (Supabase) nunca passam pelo cache. A versão é trocada a cada build.
const VERSAO = '__VERSAO__';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'app.js', 'dados.js', 'notas.js', 'projetos.js', 'extras.js', 'visualizador.js', 'icones.js', 'faculdades.js', 'chats.js', 'config.js',
  'vendor/supabase.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Avisos enviados pelo servidor (Web Push). No iPhone todo push precisa mostrar uma notificação.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Agenda das Faculdades', {
    body: d.corpo || '',
    tag: d.etiqueta || undefined,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: d.url || './' },
  }));
});
// Toque na notificação: volta para o app aberto ou abre de novo.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
    const aberto = lista.find((c) => c.url.startsWith(self.registration.scope));
    if (aberto) return aberto.focus();
    return self.clients.openWindow(destino);
  }));
});

// Rede primeiro (pega atualizações), cache se estiver sem internet.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/ics/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    const copia = r.clone();
    caches.open(VERSAO).then((c) => c.put(e.request, copia));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
