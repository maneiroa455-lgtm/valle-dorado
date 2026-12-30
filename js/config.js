// Valle Dorado — configuración de enlaces.
// Edita SERVER_URL con la dirección de tu servidor (se rellena solo desde server.json), SIN barra final.
// La web en GitHub Pages y el APK leen este archivo: sin ninguna dirección local.

export const CONFIG = {
  // Ejemplo: 'https://mi-dominio.ngrok-free.dev'  (el WebSocket usa wss:// automáticamente)
  SERVER_URL: '',

  // Botón "Ver códigos" (canal de WhatsApp con los códigos de premio)
  WHATSAPP_CHANNEL: 'https://whatsapp.com/channel/0029VbE1RtIFMqreZUxKNO1G',

  // Dirección del juego en GitHub Pages (la usa el APK al compilarse)
  GITHUB_PAGES: 'https://TU_USUARIO.github.io/valle-dorado/',
};

// La dirección de Cloudflare cambia en cada arranque: on.sh la publica en server.json
// (en tu repositorio de GitHub) y aquí se lee antes de conectar.
try {
  const base = location.hostname.endsWith('github.io') ? './' : CONFIG.GITHUB_PAGES;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  const res = await fetch(`${base}server.json?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
  clearTimeout(t);
  const data = await res.json();
  if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(data.url)) CONFIG.SERVER_URL = data.url;
} catch { /* sin server.json: se juega en local */ }
