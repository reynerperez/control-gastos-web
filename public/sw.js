// Las operaciones y la sesión siempre pasan por la red.
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      new URL(request.url).origin !== self.location.origin) return

  event.respondWith(fetch(request).catch(() => new Response(
    `<!doctype html><html lang="es"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Sin conexión · Control de Gastos</title>
    <style>:root{color-scheme:dark}body{background:#191919;color:#ededed;font:1rem system-ui;margin:0;min-height:100svh;display:grid;place-items:center}main{padding:1.5rem}a{color:#9aa0ff}</style>
    <main><h1>Sin conexión</h1><p>Conéctate a internet para consultar tus movimientos.</p>
    <a href="">Volver a intentar</a></main></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )))
})
