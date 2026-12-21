// Worker do app do celular:
//  * serve os arquivos do app (pasta dist/mobile, via ASSETS);
//  * /ics/<token>.ics — calendário assinável no iPhone (provas, trabalhos e lembretes);
//  * a cada minuto (cron) — envia os avisos de tarefas com hora e o resumo do dia por Web Push.
//
// Variáveis (wrangler.jsonc): SUPABASE_URL, SUPABASE_KEY (publishable), VAPID_PUBLIC, VAPID_SUB.
// Segredos (wrangler secret put): VAPID_PRIVATE, AVISOS_SEGREDO.

import { enviarPush } from './push.js';
import { gerarIcs } from './ics.js';

async function rpc(env, funcao, argumentos) {
  const resposta = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${funcao}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(argumentos),
  });
  if (!resposta.ok) throw new Error(`${funcao}: HTTP ${resposta.status} ${(await resposta.text()).slice(0, 300)}`);
  const texto = await resposta.text();
  return texto ? JSON.parse(texto) : null;
}

async function calendario(token, env) {
  const eventos = await rpc(env, 'agenda_ics', { p_token: token });
  // Token inexistente e calendário vazio respondem igual (não dá para descobrir tokens válidos).
  return new Response(gerarIcs(eventos ?? []), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="agenda-faculdades.ics"',
      'Cache-Control': 'private, max-age=900',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function enviarAvisos(env) {
  const avisos = await rpc(env, 'agenda_avisos_devidos', { p_segredo: env.AVISOS_SEGREDO });
  if (!avisos?.length) return { enviados: 0 };
  const vapid = { publica: env.VAPID_PUBLIC, privada: env.VAPID_PRIVATE, sub: env.VAPID_SUB };
  let enviados = 0;
  await Promise.all(avisos.map(async (a) => {
    try {
      const status = await enviarPush(
        { endpoint: a.endpoint, p256dh: a.p256dh, auth: a.auth },
        { titulo: a.titulo, corpo: a.corpo, url: a.url, etiqueta: a.etiqueta },
        vapid,
      );
      if (status === 404 || status === 410) await rpc(env, 'agenda_push_remover', { p_segredo: env.AVISOS_SEGREDO, p_endpoint: a.endpoint });
      else if (status >= 200 && status < 300) enviados += 1;
      else console.warn(`push ${new URL(a.endpoint).host}: HTTP ${status}`);
    } catch (erro) {
      console.error('push falhou:', erro.message);
    }
  }));
  return { enviados, total: avisos.length };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ics = url.pathname.match(/^\/ics\/([0-9a-f]{64})\.ics$/);
    if (ics) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
      try {
        return await calendario(ics[1], env);
      } catch (erro) {
        console.error('ics:', erro.message);
        return new Response('Calendário indisponível no momento.', { status: 503, headers: { 'Retry-After': '600' } });
      }
    }
    if (url.pathname.startsWith('/ics/')) return new Response('Não encontrado.', { status: 404 });
    return env.ASSETS.fetch(request);
  },

  async scheduled(evento, env, ctx) {
    ctx.waitUntil(enviarAvisos(env).catch((erro) => console.error('avisos:', erro.message)));
  },
};
