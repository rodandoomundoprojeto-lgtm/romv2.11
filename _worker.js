/**
 * Cloudflare Pages Worker (_worker.js)
 * 1. Despacha rotas /api/* para os módulos em functions/api/* (evitando sombreamento)
 * 2. Faz proxy das rotas FastAPI (/v1/*, /v2/*) para CURADORIA_BACKEND_URL
 * 3. Garante roteamento nativo de SPA (Single Page Application) sem erros 404
 */
import * as apiAtlasPais from './functions/api/atlas-pais.js';
import * as apiBuscaAssunto from './functions/api/busca-assunto.js';
import * as apiCompararDestaque from './functions/api/comparar-destaque.js';
import * as apiNewsletterSubscribe from './functions/api/newsletter-subscribe.js';
import * as apiNoticiasQuentes from './functions/api/noticias-quentes.js';
import * as apiNoticias from './functions/api/noticias.js';
import * as apiPesquisa from './functions/api/pesquisa.js';
import * as apiResumo from './functions/api/resumo.js';
import * as apiTraduzir from './functions/api/traduzir.js';
import * as apiUltimasNoticias from './functions/api/ultimas-noticias.js';
import * as apiVitrineEmAlta from './functions/api/vitrine-em-alta.js';
import * as apiPatrocinadores from './functions/api/patrocinadores.js';
import * as apiPilulasShorts from './functions/api/pilulas-shorts.js';
import {
  garantirCardsEmPortuguesRadar,
  parecePortuguesRadar,
  sortirCardsRodizioAmplo,
} from './functions/api/radar.js';
import {
  isRefreshRequest,
  newsResponseHeaders,
  parseTimestampIso,
  resolverBackendUrl,
  STATIC_SITE_HOSTS,
} from './functions/lib/rss.js';

const API_FUNCTION_ROUTES = {
  '/api/atlas-pais': apiAtlasPais,
  '/api/busca-assunto': apiBuscaAssunto,
  '/api/comparar-destaque': apiCompararDestaque,
  '/api/newsletter-subscribe': apiNewsletterSubscribe,
  '/api/noticias-quentes': apiNoticiasQuentes,
  '/api/noticias': apiNoticias,
  '/api/pesquisa': apiPesquisa,
  '/api/resumo': apiResumo,
  '/api/traduzir': apiTraduzir,
  '/api/ultimas-noticias': apiUltimasNoticias,
  '/api/vitrine-em-alta': apiVitrineEmAlta,
  '/api/patrocinadores': apiPatrocinadores,
  '/api/pilulas-shorts': apiPilulasShorts,
};

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, X-Admin-User'
};

function getResendKey(env = {}) {
  if (env.RESEND_API_KEY) return env.RESEND_API_KEY;
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('re_')) return k;
    if (typeof v === 'string' && v.startsWith('re_')) return v;
  }
  return null;
}

async function handleTesteEnvio(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Método não permitido' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const testEmail = url.searchParams.get('email') || url.searchParams.get('teste');
  const apiKey = (env && env.RESEND_API_KEY) || getResendKey(env);

  if (!apiKey) {
    return new Response(JSON.stringify({
      status: 'erro_configuracao',
      mensagem: 'A variável RESEND_API_KEY não foi detectada no Cloudflare Pages.'
    }, null, 2), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  if (!testEmail) {
    return new Response(JSON.stringify({
      status: 'chave_encontrada',
      mensagem: 'A chave RESEND_API_KEY está configurada no Cloudflare Pages! Para testar o envio, passe seu e-mail na URL.',
      exemplo_url: '/api/teste-envio?email=seu-email@gmail.com'
    }, null, 2), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const fromEmail = (env && env.RESEND_FROM_EMAIL) || 'Rodando o Mundo <contato@rodandoomundo.com.br>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [testEmail],
        subject: 'Teste de Envio — Rodando o Mundo (Cloudflare Pages)',
        html: `<div style="font-family:sans-serif;padding:20px;background:#0d1117;color:#c9d1d9;border-radius:8px;">
          <h2 style="color:#58a6ff;">Rodando o Mundo — E-mail de Teste</h2>
          <p>A integração com o <strong>Resend</strong> via <strong>Cloudflare Pages</strong> está funcionando com sucesso.</p>
          <p>Horário do teste: ${escapeHtml(new Date().toLocaleString('pt-BR'))}</p>
        </div>`
      })
    });
    const resJson = await res.json().catch(() => ({}));
    return new Response(JSON.stringify({
      status: res.ok ? 'sucesso' : 'erro_resend',
      codigo_http_resend: res.status,
      resposta_resend: resJson,
      destinatario: testEmail,
      remetente: fromEmail
    }, null, 2), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ status: 'erro_execucao', erro: err.message }, null, 2), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
    });
  }
}

async function handleBackendProxy(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const backendUrl = String((env && env.CURADORIA_BACKEND_URL) || '').trim().replace(/\/+$/, '');
  if (!backendUrl || backendUrl.includes('api.rodandoomundo.com.br')) {
    return new Response(JSON.stringify({
      ok: false,
      detail: 'O backend FastAPI (Motor V2 em Python) roda localmente no seu computador. Inicie o servidor (iniciar_servidor_fastapi.bat) e acesse o painel pelo endereço: http://127.0.0.1:8000/admin'
    }), {
      status: 503,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  let targetUrl;
  try {
    targetUrl = new URL(url.pathname + url.search, backendUrl);
  } catch (e) {
    return new Response(JSON.stringify({
      ok: false,
      detail: 'CURADORIA_BACKEND_URL inválida no Cloudflare Pages.'
    }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  // Evita loop recursivo caso CURADORIA_BACKEND_URL aponte para o próprio domínio estático ou cabeçalho de salto
  if (
    request.headers.get('X-ROM-Edge-Proxy') === '1' ||
    request.headers.get('X-Rom-Edge-Hop') === '1' ||
    targetUrl.hostname === url.hostname ||
    STATIC_SITE_HOSTS.has(targetUrl.hostname.toLowerCase())
  ) {
    return new Response(JSON.stringify({
      ok: false,
      detail: 'CURADORIA_BACKEND_URL aponta para o próprio domínio estático. Configure a URL pública do backend FastAPI.'
    }), {
      status: 502,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  // Previne chamadas loopback a partir do Cloudflare Edge (que causam 502 nativo no runtime)
  if (['127.0.0.1', 'localhost', '0.0.0.0', '::1', '[::1]'].includes(targetUrl.hostname)) {
    return new Response(JSON.stringify({
      ok: false,
      detail: 'CURADORIA_BACKEND_URL aponta para endereço local (' + targetUrl.hostname + '), inacessível pelo Cloudflare Edge. Configure no painel Admin (/admin) a URL da API FastAPI ou utilize um túnel público.'
    }), {
      status: 503,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.delete('host');
  forwardHeaders.set('X-ROM-Edge-Proxy', '1');
  forwardHeaders.set('X-Rom-Edge-Hop', '1');

  const init = {
    method: request.method,
    headers: forwardHeaders
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  try {
    const upstreamRes = await fetch(targetUrl.toString(), init);
    const respHeaders = new Headers(upstreamRes.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) {
      respHeaders.set(k, v);
    }
    respHeaders.set('Cache-Control', 'no-store');

    // Se o upstream falhou com 502/503/504 (ex: proxy intermediário ou servidor desligado)
    if (upstreamRes.status === 502 || upstreamRes.status === 503 || upstreamRes.status === 504) {
      const upstreamText = await upstreamRes.text().catch(() => '');
      return new Response(JSON.stringify({
        ok: false,
        detail: `Backend FastAPI retornou status ${upstreamRes.status} (${upstreamRes.statusText || 'Bad Gateway'}). O servidor Python pode estar fora do ar ou reiniciando.`,
        upstream_error: upstreamText ? upstreamText.slice(0, 300) : null
      }), {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: respHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      detail: 'Falha ao conectar no backend FastAPI (' + (err && err.message ? err.message : 'erro de rede') + ').'
    }), {
      status: 502,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}

async function handleContato(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Método não permitido' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }

  let data = {};
  try {
    data = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'JSON inválido' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }

  // Honeypot anti-spam
  if (data._honey) {
    return new Response(JSON.stringify({ ok: true, success: true }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }

  const destEmail = 'contato@rodandoomundo.com.br';
  const fromEmail = (env && env.RESEND_FROM_EMAIL) || 'Rodando o Mundo <contato@rodandoomundo.com.br>';
  const apiKey = (env && env.RESEND_API_KEY) || '';
  const userEmail = (data.email || data._replyto || data['E-mail'] || data['E-mail de Contato'] || '').trim();
  const subject = data._subject || 'Novo contato — Rodando o Mundo';

  // 1º Tenta envio via Resend se RESEND_API_KEY estiver configurada nas variáveis do Cloudflare Pages
  if (apiKey) {
    try {
      let rowsHtml = '';
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith('_') || k === 'email' || k === 'origem_endpoint') continue;
        rowsHtml += `
          <tr>
            <td style="padding:10px 14px;border-bottom:1px solid #30363d;color:#8b949e;font-size:13px;font-weight:600;width:35%;vertical-align:top;">${escapeHtml(k)}</td>
            <td style="padding:10px 14px;border-bottom:1px solid #30363d;color:#f0f6fc;font-size:14px;line-height:1.5;">${escapeHtml(String(v)).replace(/\n/g, '<br>')}</td>
          </tr>`;
      }

      const emailHtml = `
<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 16px;background-color:#0d1117;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#c9d1d9;">
  <div style="max-width:620px;margin:0 auto;background:#161b22;border:1px solid #30363d;border-radius:10px;padding:28px 24px;">
    <h1 style="color:#58a6ff;font-size:20px;margin:0 0 16px 0;">${escapeHtml(subject)}</h1>
    <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">${rowsHtml}</table>
    ${userEmail ? `<div style="text-align:center;"><a href="mailto:${escapeHtml(userEmail)}" style="background:#1f6feb;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-size:13px;font-weight:600;display:inline-block;">Responder para ${escapeHtml(userEmail)}</a></div>` : ''}
  </div>
</body>
</html>`;

      const emailPayload = {
        from: fromEmail,
        to: [destEmail],
        subject: subject,
        html: emailHtml
      };
      if (userEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(userEmail)) {
        emailPayload.reply_to = userEmail;
      }

      const resResend = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(emailPayload)
      });

      if (resResend.ok) {
        const isParceria = Boolean(
          (data.Origem && String(data.Origem).includes('Parceiros')) ||
          data.origem === 'pagina-parcerias' ||
          (data._subject && String(data._subject).includes('Parceria'))
        );
        if (isParceria && userEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(userEmail)) {
          try {
            const nomeCliente = escapeHtml(data.Nome || data['Nome / Empresa'] || data.nome || data.empresa || 'Parceiro(a)');
            const confirmHtml = `
<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 16px;background-color:#0d1117;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#c9d1d9;">
  <div style="max-width:600px;margin:0 auto;background:#161b22;border:1px solid #30363d;border-radius:10px;padding:28px 24px;">
    <h1 style="color:#58a6ff;font-size:20px;margin:0 0 12px 0;">Olá, ${nomeCliente}!</h1>
    <p style="color:#c9d1d9;font-size:15px;line-height:1.6;margin:0 0 16px 0;">
      Recebemos sua mensagem sobre parcerias e patrocínio editorial no <strong>Rodando o Mundo</strong>.
    </p>
    <p style="color:#8b949e;font-size:14px;line-height:1.6;margin:0 0 20px 0;">
      Nossa equipe comercial analisará sua solicitação e retornará em breve através do canal oficial <a href="mailto:${destEmail}" style="color:#58a6ff;text-decoration:none;">${destEmail}</a>.
    </p>
    <div style="border-top:1px solid #21262d;margin-top:24px;padding-top:16px;text-align:center;font-size:11px;color:#8b949e;">
      Rodando o Mundo — Observatório Global de Notícias &bull; <a href="mailto:${destEmail}" style="color:#58a6ff;text-decoration:none;">${destEmail}</a>
    </div>
  </div>
</body>
</html>`;
            await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                from: fromEmail,
                to: [userEmail],
                reply_to: destEmail,
                subject: 'Recebemos seu contato de Parceria — Rodando o Mundo',
                html: confirmHtml
              })
            });
          } catch (errConfirm) {
            // ignora erro secundário de confirmação para não afetar retorno principal
          }
        }

        return new Response(JSON.stringify({ ok: true, success: true, canal: 'resend_cloudflare' }), {
          status: 200,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }
    } catch (e) {
      // continua para fallback
    }
  }

  // 2º Fallback server-side via FormSubmit (com DNS e IP públicos limpos a partir do Cloudflare Edge)
  try {
    const fsRes = await fetch('https://formsubmit.co/ajax/' + destEmail, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Origin': 'https://www.rodandoomundo.com.br',
        'Referer': 'https://www.rodandoomundo.com.br/clube'
      },
      body: JSON.stringify(data)
    });
    const fsData = await fsRes.json().catch(() => ({}));
    return new Response(JSON.stringify({ ok: true, success: true, canal: 'formsubmit_server', data: fsData }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  } catch (errFs) {
    return new Response(JSON.stringify({ ok: false, error: 'Falha no envio de contato' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }
}

async function dispatchApiFunction(mod, request, env) {
  const method = request.method.toUpperCase();
  const handler =
    (method === 'GET' && mod.onRequestGet) ||
    (method === 'POST' && mod.onRequestPost) ||
    (method === 'OPTIONS' && mod.onRequestOptions) ||
    mod.onRequest;
  if (typeof handler === 'function') {
    return handler({ request, env });
  }
  return new Response(JSON.stringify({ ok: false, error: 'Método não permitido' }), {
    status: 405,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }
  });
}

const MAPA_CATEGORIA_RADAR_WORKER = {
  Geopolitica_Radar: 'geopolitica',
  Politica: 'politica',
  Economia: 'economia',
  Cultura: 'cultura',
  Eleicoes: 'politica',
  Resumo_Ultimas: 'geopolitica',
  Geopolitica_Relacoes: 'geopolitica',
  Economia_Comercio: 'economia',
  Sociedade_Cultura: 'cultura',
  Mobilidade_Fronteiras: 'geopolitica',
  Ciencia_Clima: 'geopolitica',
};

function normalizarRadar(str) {
  return String(str == null ? '' : str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function limparPrefixoGatilhoWorker(str) {
  return String(str || '')
    .replace(/^Síntese automática de contingência\s*\([^)]*\):\s*/i, '')
    .replace(/^Análise em dry-run baseada na fonte\s*[^:]*:\s*/i, '')
    .replace(/^Contexto associado nas buscas:\s*/i, '')
    .replace(/^[A-Z0-9_]{3,30}:\s*/, '')
    .trim();
}

function ehInstrucaoOuDebugWorker(txt) {
  if (!txt) return true;
  return /^(Destacar cobertura|Focar em|Análise em dry-run|Placeholder|TODO|Instrução|Prompt|Síntese automática de contingência)\b/i.test(txt);
}

function formatarHoraCurtaWorker(isoDateStr) {
  try {
    const dt = isoDateStr ? new Date(isoDateStr) : new Date();
    const d = Number.isNaN(dt.getTime()) ? new Date() : dt;
    const partes = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const h = partes.find((p) => p.type === 'hour')?.value || '00';
    const m = partes.find((p) => p.type === 'minute')?.value || '00';
    return `Atualizado às ${h}h${m}`;
  } catch {
    return 'Atualizado agora';
  }
}

function formatarRotuloRelativoWorker(isoDateStr) {
  try {
    const dt = isoDateStr ? new Date(isoDateStr) : new Date();
    const t = dt.getTime();
    if (isNaN(t)) return 'Atualizado agora';
    const diffMs = Date.now() - t;
    let diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 0 && diffMs >= -300000) {
      diffMin = 0;
    }
    if (diffMin >= 0 && diffMin < 5) return 'Atualizado agora';
    if (diffMin >= 5 && diffMin < 60) return `Atualizado há ${diffMin} min`;
    return formatarHoraCurtaWorker(isoDateStr);
  } catch {
    return 'Atualizado agora';
  }
}

async function carregarAssetWorker(path, request, env) {
  const cleanPath = String(path || '').replace(/^\/+/, '');
  try {
    const assetUrl = new URL('/' + cleanPath, request.url);
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const res = await env.ASSETS.fetch(new Request(assetUrl, { method: 'GET' }));
      if (res && res.ok) {
        return await res.json();
      }
    }
    if (request && request.url && !/^https:\/\/(?:www\.)?rodandoomundo\.com\.br/i.test(request.url)) {
      const res = await fetch(assetUrl.toString(), { cache: 'no-store' });
      if (res && res.ok) {
        return await res.json();
      }
    }
  } catch {
    // Segue para fallback local
  }
  try {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      const fsMod = await import('node:' + 'fs/promises');
      const pathMod = await import('node:' + 'path');
      const urlMod = await import('node:' + 'url');
      const here = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
      const raw = await fsMod.readFile(pathMod.resolve(here, cleanPath), 'utf8');
      return JSON.parse(raw);
    }
  } catch {
    // Falha silenciosa
  }
  return null;
}

const WORKER_STATE_MEMO = new Map();
const WORKER_STATE_MEMO_TTL_MS = 4 * 60 * 1000; // 4 minutos

async function carregarEstadoWorker(chave, request, env, isRefresh = false) {
  const backendUrl = resolverBackendUrl(env, request);
  if (!backendUrl) return null;

  if (!isRefresh && WORKER_STATE_MEMO.has(chave)) {
    const entry = WORKER_STATE_MEMO.get(chave);
    if (entry && (Date.now() - entry.ts < WORKER_STATE_MEMO_TTL_MS)) {
      return entry.data;
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const sufixoRefresh = isRefresh ? `?_t=${Date.now()}&refresh=1` : '';
    const alvo = `${backendUrl}/v1/estado/${encodeURIComponent(chave)}${sufixoRefresh}`;
    const resp = await fetch(alvo, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-ROM-Edge-Proxy': '1',
        'X-Rom-Edge-Hop': '1',
      },
    });
    if (!resp || !resp.ok) {
      if (WORKER_STATE_MEMO.has(chave)) {
        return WORKER_STATE_MEMO.get(chave).data;
      }
      return null;
    }
    const data = await resp.json();
    const payload = data && Object.prototype.hasOwnProperty.call(data, 'payload') ? data.payload : data;
    if (!payload) return null;
    let res = null;
    if (Array.isArray(payload)) res = payload.length > 0 ? payload : null;
    else if (typeof payload === 'object') {
      // Espelha a regra do backend (api/routes_v2.py): snapshot sem temas_ativos
      // e sem noticias_quentes é "sem conteúdo" — cai para o asset versionado.
      if (Array.isArray(payload.temas_ativos) && payload.temas_ativos.length > 0) res = payload;
      else if (Array.isArray(payload.noticias_quentes) && payload.noticias_quentes.length > 0) res = payload;
    }
    if (res) {
      WORKER_STATE_MEMO.set(chave, { ts: Date.now(), data: res });
    }
    return res;
  } catch {
    if (WORKER_STATE_MEMO.has(chave)) {
      return WORKER_STATE_MEMO.get(chave).data;
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function carregarEstadoOuAssetWorker(chave, path, request, env, isRefresh = false) {
  const estado = await carregarEstadoWorker(chave, request, env, isRefresh);
  if (estado) return { data: estado, fallback: false };
  const assetData = await carregarAssetWorker(path, request, env);
  return { data: assetData, fallback: true };
}

function detectarFormatoRadarWorker(fonteUrl, fonteNome) {
  const u = String(fonteUrl || '').toLowerCase();
  if (/youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv|rumble\.com|odysee\.com/.test(u)) {
    return 'video';
  }
  const f = normalizarRadar(fonteNome);
  if (f.includes('youtube')) {
    return 'video';
  }
  return 'materia';
}

async function handleRadarHybrid(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const isRefresh = isRefreshRequest(request);
  const categoriaFiltro = normalizarRadar(url.searchParams.get('categoria') || 'todos');

  try {
    const [vitrineRes, feedRes, ytData] = await Promise.all([
      carregarEstadoOuAssetWorker('vitrine_ia', 'data/vitrine_ia.json', request, env, isRefresh),
      carregarEstadoOuAssetWorker('feed_output', 'data/feed_output.json', request, env, isRefresh),
      carregarAssetWorker('data/noticias_youtube.json', request, env),
    ]);

    const vitrineSnap = vitrineRes.data;
    const feedOutput = feedRes.data;
    const usedFallback = Boolean(vitrineRes.fallback || feedRes.fallback);
    const headers = newsResponseHeaders({ isRefresh, isFallback: usedFallback, corsHeaders: CORS_HEADERS });

    const temasVitrine =
      vitrineSnap && Array.isArray(vitrineSnap.temas_ativos) && vitrineSnap.temas_ativos.length > 0
        ? vitrineSnap.temas_ativos.filter((t) => t && typeof t === 'object')
        : [];

    const limparAnaliseRadarWorker = (analiseBruta, resumo) => {
      const analise = String(analiseBruta || '').trim();
      if (
        !analise ||
        ehInstrucaoOuDebugWorker(analise) ||
        analise === String(resumo || '').trim() ||
        /^Tendência com forte aceleração de interesse/i.test(analise)
      ) {
        return '';
      }
      return analise;
    };

    const cardsYt =
      ytData && Array.isArray(ytData.items)
        ? ytData.items
          .filter((item) => item && typeof item === 'object')
          .map((item, idx) => {
            const dataPub = parseTimestampIso(
              item.data_publicacao || item.published_at || item.publicado_em || ''
            );
            const canalNome = item.fonte_nome || item.canal || 'YouTube';
            const linkVideo = item.fonte_url || item.url || '/radar';
            const resumoYt = String(item.resumo || '').trim();
            const analiseYt = limparAnaliseRadarWorker(item.analise, resumoYt);
            return {
              id: item.id || `yt-${idx + 1}`,
              video_id: item.video_id || '',
              slug: item.slug || `yt-${idx + 1}`,
              titulo: item.titulo_pt || item.titulo || '',
              titulo_original: item.titulo_original || '',
              resumo: resumoYt,
              analise: analiseYt,
              categoria: normalizarRadar(item.categoria || 'geopolitica') || 'geopolitica',
              fonte_nome: canalNome,
              canal: canalNome,
              fonte_url: linkVideo,
              url: linkVideo,
              thumbnail: item.thumbnail || item.imagem_url || '',
              imagem_url: item.imagem_url || item.thumbnail || '',
              formato: 'video',
              origem: 'video',
              origem_video: true,
              origem_manual: Boolean(item.origem_manual || item.aprovado_manualmente),
              aprovado_manualmente: Boolean(item.aprovado_manualmente),
              data_publicacao: dataPub,
              origem_v2: false,
              urgencia_score: Number(item.urgencia_score || (item.aprovado_manualmente ? 82 : 78)),
              nivel_relevancia: Number(item.nivel_relevancia || 3),
              paises_envolvidos: Array.isArray(item.paises_envolvidos) ? item.paises_envolvidos : ['BR'],
              palavras_chave: Array.isArray(item.palavras_chave) ? item.palavras_chave : [canalNome, 'video', 'youtube'],
            };
          })
        : [];

    const urlsVideosCanais = new Set(
      cardsYt.map((v) => String(v.fonte_url || '').trim()).filter((u) => u && u !== '/radar')
    );

    const itensV2 = temasVitrine.map((t) => {
      const catRaw = t.categoria || t.categoria_primaria || 'Geopolitica_Radar';
      let catNorm = MAPA_CATEGORIA_RADAR_WORKER[catRaw] || normalizarRadar(catRaw) || 'geopolitica';
      const slug = t.slug || normalizarRadar(t.titulo_tema || t.titulo_curto || '').replace(/[^a-z0-9]+/g, '-');
      const titulo = t.titulo_tema || t.titulo_curto || t.titulo || '';

      const rawGatilho = limparPrefixoGatilhoWorker(t.gatilho_vitrine || t.resumo_pulso || t.resumo || '');
      const rawSintese = limparPrefixoGatilhoWorker(t.sintese_nerd || t.impacto_pratico || t.analise || '');

      let resumo = rawGatilho;
      let analise = rawSintese;

      if (ehInstrucaoOuDebugWorker(resumo)) {
        if (analise && !ehInstrucaoOuDebugWorker(analise)) {
          resumo = analise;
          analise = '';
        } else {
          resumo = titulo ? `Monitoramento informativo e desdobramentos em tempo real sobre ${titulo}.` : '';
          analise = '';
        }
      }

      analise = limparAnaliseRadarWorker(analise, resumo);

      if (catNorm === 'geopolitica') {
        const tLower = (titulo + ' ' + resumo).toLowerCase();
        if (/salário|décimo terceiro|economia|mercado|dólar|bolsa|imposto|inflação|selic/.test(tLower)) {
          catNorm = 'economia';
        } else if (/governo|stf|senado|câmara|eleições|presidente|ministro|prefeito|congresso/.test(tLower)) {
          catNorm = 'politica';
        } else if (/tempo|clima|chuva|show|cultura|turismo|viagem|música|filme|feriado|festival|caranguejo/.test(tLower)) {
          catNorm = 'cultura';
        }
      }
      const kws = Array.isArray(t.palavras_chave_busca)
        ? t.palavras_chave_busca
        : (Array.isArray(t.palavras_chave) ? t.palavras_chave : []);
      const paises = Array.isArray(t.paises_envolvidos) && t.paises_envolvidos.length > 0
        ? t.paises_envolvidos
        : ['BR'];
      const score = Number(t.urgencia_score || t.relevancia_score || 85);
      const urlsFontes = Array.isArray(t.fontes_urls) ? t.fontes_urls.filter(Boolean) : [];
      const urlsNaoVideo = urlsFontes.filter(
        (u) => !urlsVideosCanais.has(String(u).trim()) && detectarFormatoRadarWorker(u, '') !== 'video'
      );
      const fonteUrl = urlsNaoVideo[0] || urlsFontes[0] || t.fonte_url || t.rota_editoria || '/radar';
      const fmtV2 = urlsNaoVideo.length > 0 ? 'materia' : detectarFormatoRadarWorker(fonteUrl, 'Síntese Rodando o Mundo · Pulso V2');
      const dataPub = parseTimestampIso(
        t.data_publicacao ||
        t.created_at ||
        t.publicado_em ||
        t.updated_at ||
        ''
      );

      return {
        id: `v2-${slug}`,
        slug,
        titulo,
        resumo,
        analise,
        categoria: ['geopolitica', 'politica', 'economia', 'cultura'].includes(catNorm) ? catNorm : 'geopolitica',
        fonte_nome: 'Síntese Rodando o Mundo · Pulso V2',
        fonte_url: fonteUrl,
        formato: fmtV2,
        origem_video: fmtV2 === 'video',
        data_publicacao: dataPub,
        origem_v2: true,
        urgencia_score: score,
        paises_envolvidos: paises,
        palavras_chave: kws,
      };
    });

    const cardsFeed = Array.isArray(feedOutput)
      ? feedOutput
        .filter((card) => card && typeof card === 'object')
        .map((card, idx) => {
          const fUrl = card.fonte_url || card.url || '/radar';
          const fNome = card.fonte_nome || card.canal || 'Radar Editorial';
          const fmt = card.formato === 'video' || card.origem_video ? 'video' : detectarFormatoRadarWorker(fUrl, fNome);
          const resumoCard = String(card.resumo || '').trim();
          const analiseCard = limparAnaliseRadarWorker(card.analise, resumoCard);
          return {
            id: card.id || `feed-${idx + 1}`,
            video_id: card.video_id || '',
            slug: card.slug || '',
            titulo: card.titulo_pt || card.titulo || '',
            titulo_original: card.titulo_original || '',
            resumo: resumoCard,
            analise: analiseCard,
            categoria: normalizarRadar(card.categoria || 'geopolitica') || 'geopolitica',
            fonte_nome: fNome,
            fonte_url: fUrl,
            thumbnail: card.thumbnail || card.imagem_url || '',
            imagem_url: card.imagem_url || card.thumbnail || '',
            formato: fmt,
            origem: fmt === 'video' ? 'video' : (card.origem || 'rss'),
            origem_video: fmt === 'video',
            origem_manual: Boolean(card.origem_manual || card.aprovado_manualmente),
            aprovado_manualmente: Boolean(card.aprovado_manualmente),
            data_publicacao: parseTimestampIso(
              card.data_publicacao ||
              card.created_at ||
              card.publicado_em ||
              card.updated_at ||
              ''
            ),
            origem_v2: false,
            urgencia_score: Number(card.urgencia_score || (fmt === 'video' ? 78 : 70)),
            paises_envolvidos: Array.isArray(card.paises_envolvidos) ? card.paises_envolvidos : [],
            palavras_chave: Array.isArray(card.palavras_chave) ? card.palavras_chave : [],
          };
        })
      : [];

    // Preserva e sincroniza traduções e análises editoriais em português de feedOutput para cardsYt
    const feedPorUrl = new Map();
    const feedPorVid = new Map();
    for (const f of cardsFeed) {
      const u = String(f.fonte_url || '').trim();
      if (u && u !== '/radar') feedPorUrl.set(u, f);
      const vid = String(f.video_id || '').trim();
      if (vid) feedPorVid.set(vid, f);
    }
    for (const y of cardsYt) {
      const u = String(y.fonte_url || '').trim();
      const vid = String(y.video_id || '').trim();
      const parFeed = (u && feedPorUrl.get(u)) || (vid && feedPorVid.get(vid));
      if (parFeed) {
        if (parFeed.titulo && parFeed.titulo !== y.titulo && parecePortuguesRadar(parFeed.titulo)) {
          if (y.titulo && !parecePortuguesRadar(y.titulo) && !y.titulo_original) {
            y.titulo_original = y.titulo;
          }
          y.titulo = parFeed.titulo;
        }
        if (parFeed.resumo && parFeed.resumo !== y.resumo && parecePortuguesRadar(parFeed.resumo)) {
          y.resumo = parFeed.resumo;
        }
        if (parFeed.analise && !y.analise) {
          y.analise = parFeed.analise;
        }
      }
    }

    await Promise.all([
      garantirCardsEmPortuguesRadar(cardsYt),
      garantirCardsEmPortuguesRadar(cardsFeed),
    ]);

    const titulosVistos = new Set();
    const urlsVideosVistos = new Set();
    const combinados = [];

    for (const item of [...cardsYt, ...itensV2, ...cardsFeed]) {
      if (!item || typeof item !== 'object') continue;
      const chave = normalizarRadar(item.titulo);
      if (!chave || titulosVistos.has(chave)) continue;
      const ehVideoCanal = (item.formato === 'video' || item.origem_video) && !item.origem_v2;
      const urlItem = String(item.fonte_url || '').trim();
      if (ehVideoCanal && urlItem && urlItem !== '/radar') {
        if (urlsVideosVistos.has(urlItem)) continue;
        urlsVideosVistos.add(urlItem);
      }
      titulosVistos.add(chave);
      combinados.push(item);
    }

    const paraOrdenar = (categoriaFiltro && categoriaFiltro !== 'todos')
      ? combinados.filter((it) => normalizarRadar(it.categoria) === categoriaFiltro)
      : combinados;
    const filtrados = sortirCardsRodizioAmplo(paraOrdenar, 2);

    let maisRecenteIso = (vitrineSnap && vitrineSnap.updatedAt) || '';
    let maxTs = 0;
    for (const it of filtrados) {
      const ts = Date.parse(it?.data_publicacao || '') || 0;
      if (ts > maxTs && it?.data_publicacao) {
        maxTs = ts;
        maisRecenteIso = it.data_publicacao;
      }
    }
    const updatedAtIso = (vitrineSnap && vitrineSnap.updatedAt) || maisRecenteIso || '';

    return new Response(JSON.stringify({
      ok: true,
      cached: !isRefresh && !usedFallback,
      fallback: usedFallback,
      source: itensV2.length > 0 ? 'v2_hybrid' : 'feed_output',
      atualizado_em: maisRecenteIso ? formatarRotuloRelativoWorker(maisRecenteIso) : '',
      updatedAt: updatedAtIso,
      total: filtrados.length,
      items: filtrados,
    }), {
      status: 200,
      headers,
    });
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      cached: false,
      fallback: true,
      source: 'error_fallback',
      items: [],
      total: 0,
      error: 'Falha no processamento do radar híbrido',
    }), {
      status: 200,
      headers: newsResponseHeaders({ isRefresh, isFallback: true, corsHeaders: CORS_HEADERS }),
    });
  }
}

async function handleEntendaOAssunto(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const backendUrl = resolverBackendUrl(env, request);
  const acao = url.searchParams.get('acao') || '';
  const slug = url.searchParams.get('slug') || '';
  const targetPath = slug
    ? `/v2/entenda-o-assunto/${encodeURIComponent(slug)}`
    : (acao === 'colunas' ? '/v2/colunas' : '/v2/colunas');

  if (backendUrl) {
    const proxyUrl = new URL(targetPath + url.search, backendUrl);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const res = await fetch(proxyUrl.toString(), {
        signal: ctrl.signal,
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-ROM-Edge-Proxy': '1',
          'X-Rom-Edge-Hop': '1',
        },
      });
      if (res.ok) {
        const data = await res.json();
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
        });
      }
    } catch (e) {
      // fallback para resposta offline limpa
    } finally {
      clearTimeout(timer);
    }
  }

  // Fallback resiliente: carregar snapshot do asset data/entenda_v2.json
  const snapLocal = await carregarAssetWorker('data/entenda_v2.json', request, env);
  if (snapLocal && Array.isArray(snapLocal.colunas || snapLocal.artigos)) {
    const colunas = snapLocal.colunas || snapLocal.artigos;
    if (colunas.length > 0) {
      if (slug) {
        const limpo = slug.trim().toLowerCase().replace(/^entenda-/, '');
        const achado = colunas.find((c) => {
          const s = String(c.slug || '').trim().toLowerCase().replace(/^entenda-/, '');
          return s === limpo;
        });
        if (achado) {
          return new Response(JSON.stringify({
            ok: true,
            fallback: true,
            source: 'entenda_snapshot',
            artigo: achado,
            coluna: achado,
            coluna_editorial: achado
          }), {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
          });
        }
      } else {
        return new Response(JSON.stringify({
          ok: true,
          fallback: true,
          source: 'entenda_snapshot',
          updatedAt: snapLocal.updatedAt || '',
          atualizado_em: snapLocal.atualizado_em || '',
          total: colunas.length,
          colunas: colunas,
          artigos: colunas
        }), {
          status: 200,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
        });
      }
    }
  }

  return new Response(JSON.stringify({ ok: false, fallback: true, colunas: [], source: 'offline' }), {
    status: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
  });
}

async function handlePatrocinadoresPublico(request, env, url) {
  // 1. Se houver backend FastAPI configurado, tenta obter dados atualizados dele
  const backendUrl = resolverBackendUrl(env, request);
  if (backendUrl) {
    try {
      const resp = await handleBackendProxy(request, env, url);
      if (resp && resp.status === 200) {
        return resp;
      }
    } catch {
      // Falha no backend: cai imediatamente no snapshot estático
    }
  }

  // 2. Fallback resiliente: carregar snapshot do asset data/patrocinadores.json
  const snapLocal = await carregarAssetWorker('data/patrocinadores.json', request, env);
  if (snapLocal && snapLocal.cotas) {
    return new Response(JSON.stringify(snapLocal), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
    });
  }

  return new Response(JSON.stringify({
    ok: true,
    fallback: true,
    cotas: {
      cota_master: [],
      dossie_tematico: [],
      resumo_dia: [],
      gaveta_contextual: []
    }
  }), {
    status: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate' }
  });
}

const STOPWORDS_V2_EDGE = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'o', 'a', 'os', 'as',
  'para', 'pra', 'com', 'por', 'pelo', 'pela', 'que', 'se', 'um', 'uma', 'sobre', 'ao', 'aos',
  'como', 'mais', 'menos', 'mas', 'ou', 'seu', 'sua', 'apos', 'entre', 'contra', 'desde', 'ate',
  'the', 'of', 'and', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'into', 'over',
]);

const EU_PAISES_EDGE = new Set([
  'EU', 'FR', 'DE', 'ES', 'IT', 'PT', 'GB', 'UK', 'NL', 'BE', 'PL', 'SE', 'NO',
  'DK', 'FI', 'IE', 'AT', 'CH', 'GR', 'CZ', 'HU', 'RO', 'BG', 'HR', 'SK', 'SI', 'UA',
]);

const BLOCOS_INDIRETOS_EDGE = {
  BR: ['UN', 'BRICS', 'MERCOSUL', 'LATAM', 'brasil', 'america do sul', 'america latina', 'mercosul', 'g20'],
  US: ['UN', 'OTAN', 'NATO', 'G7', 'estados unidos', 'eua', 'washington', 'otan', 'g7', 'g20'],
  EU: ['EU', 'UN', 'OTAN', 'NATO', 'G7', 'europa', 'uniao europeia', 'ucrania', 'bce', 'otan'],
};

function construirPoolArtigosV2Edge(vitrineSnap, feedOutput) {
  const itens = [];
  const vistos = new Set();

  const adicionar = (obj) => {
    if (!obj || !obj.titulo) return;
    const chave = normalizarRadar(obj.titulo).slice(0, 72);
    if (!chave || vistos.has(chave)) return;
    vistos.add(chave);
    itens.push(obj);
  };

  const temas = [
    ...((vitrineSnap && Array.isArray(vitrineSnap.temas_ativos)) ? vitrineSnap.temas_ativos : []),
    ...((vitrineSnap && Array.isArray(vitrineSnap.noticias_quentes)) ? vitrineSnap.noticias_quentes : []),
  ];

  for (const t of temas) {
    if (!t || typeof t !== 'object') continue;
    const titulo = String(t.titulo_tema || t.titulo_curto || '').trim();
    if (!titulo) continue;
    const kws = Array.isArray(t.palavras_chave_busca)
      ? t.palavras_chave_busca
      : (Array.isArray(t.palavras_chave) ? t.palavras_chave : []);
    const pubIso = parseTimestampIso(t.data_publicacao || t.created_at || t.updated_at || '') || new Date().toISOString();
    const updIso = parseTimestampIso(t.updated_at || t.data_publicacao || '') || pubIso;
    adicionar({
      slug: String(t.slug || normalizarRadar(titulo).replace(/[^a-z0-9]+/g, '-')).slice(0, 100),
      titulo,
      resumo: String(t.gatilho_vitrine || t.resumo_pulso || '').trim() || titulo,
      impacto_pratico: String(t.sintese_nerd || t.impacto_pratico || '').trim(),
      categoria: String(t.categoria_primaria || t.categoria || 'Geopolitica_Radar'),
      paises_envolvidos: Array.isArray(t.paises_envolvidos) && t.paises_envolvidos.length ? t.paises_envolvidos.map((p) => String(p).toUpperCase()) : ['BR'],
      veiculos_origem: Array.isArray(t.veiculos_origem) && t.veiculos_origem.length ? t.veiculos_origem : ['Síntese Rodando o Mundo'],
      fontes_urls: Array.isArray(t.fontes_urls) ? t.fontes_urls.filter(Boolean) : [],
      palavras_chave: kws.map((k) => String(k || '').trim()).filter(Boolean),
      urgencia_score: Number(t.urgencia_score || t.relevancia_score || 80),
      relevancia_score: Number(t.relevancia_score || t.urgencia_score || 80),
      data_publicacao: pubIso,
      atualizado_em: formatarHoraCurtaWorker(updIso),
      updated_at: updIso,
    });
  }

  if (Array.isArray(feedOutput)) {
    for (let idx = 0; idx < feedOutput.length; idx++) {
      const card = feedOutput[idx];
      if (!card || typeof card !== 'object') continue;
      const titulo = String(card.titulo_pt || card.titulo || '').trim();
      if (!titulo) continue;
      const url = String(card.fonte_url || card.url || '').trim();
      const pubIso = parseTimestampIso(card.data_publicacao || card.updated_at || '') || new Date().toISOString();
      const paises = Array.isArray(card.paises_envolvidos) && card.paises_envolvidos.length
        ? card.paises_envolvidos.map((p) => String(p).toUpperCase())
        : (/\.(br)|globo\.com|poder360|uol\.com\.br|nexojornal|jota\.info/i.test(url) ? ['BR'] : ['GLOBAL']);
      const kws = Array.isArray(card.palavras_chave) && card.palavras_chave.length
        ? card.palavras_chave
        : titulo.split(/\s+/).filter((w) => w.length >= 4).slice(0, 4);
      adicionar({
        slug: String(card.slug || `feed-${idx + 1}`),
        titulo,
        resumo: String(card.resumo || '').trim() || titulo,
        impacto_pratico: String(card.analise || '').trim(),
        categoria: String(card.categoria || 'geopolitica'),
        paises_envolvidos: paises,
        veiculos_origem: [String(card.fonte_nome || card.canal || 'Radar Editorial')],
        fontes_urls: url ? [url] : [],
        palavras_chave: kws,
        urgencia_score: Number(card.urgencia_score || 72),
        relevancia_score: Number(card.urgencia_score || 72),
        data_publicacao: pubIso,
        atualizado_em: formatarHoraCurtaWorker(pubIso),
        updated_at: pubIso,
      });
    }
  }

  return itens;
}

function tokenCasaV2Edge(tk, textoNorm, palavrasTexto) {
  if (!tk) return false;
  if (tk.length <= 3) return palavrasTexto.includes(tk);
  if (palavrasTexto.includes(tk)) return true;
  return textoNorm.includes(tk);
}

function compatibilidadePaisV2Edge(artigo, paisNorm, escopo) {
  const paises = Array.isArray(artigo.paises_envolvidos) ? artigo.paises_envolvidos : [];
  if (!paisNorm || paisNorm === 'GLOBAL' || escopo === 'global') return 1;
  if (paisNorm === 'EU') {
    if (paises.some((p) => EU_PAISES_EDGE.has(p))) return 3;
    const txt = normalizarRadar(`${artigo.titulo} ${artigo.resumo}`);
    if (/\b(europa|uniao europeia|ucrania|espanha|alemanha|franca|reino unido|bce)\b/.test(txt)) return 2;
    return 0;
  }
  if (escopo === 'direto') {
    return paises.includes(paisNorm) ? 3 : 0;
  }
  // indireto
  if (paises.includes(paisNorm)) return 1;
  const blocoTerms = BLOCOS_INDIRETOS_EDGE[paisNorm] || [paisNorm.toLowerCase()];
  const txt = normalizarRadar(`${artigo.titulo} ${artigo.resumo} ${(artigo.palavras_chave || []).join(' ')}`);
  if (paises.some((p) => blocoTerms.includes(p)) || blocoTerms.some((bt) => bt.length >= 3 && txt.includes(normalizarRadar(bt)))) {
    return 2;
  }
  return 0;
}

function filtrarArtigosV2Edge(pool, termoEfetivo, paisNorm, escopo, categoria = '') {
  const termoNorm = normalizarRadar(termoEfetivo);
  const tokens = termoNorm
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS_V2_EDGE.has(w));
  const catNorm = normalizarRadar(categoria);

  const pontuados = [];
  for (const art of pool) {
    if (catNorm && normalizarRadar(art.categoria) !== catNorm) continue;
    const titNorm = normalizarRadar(art.titulo);
    const resNorm = normalizarRadar(`${art.resumo} ${art.impacto_pratico}`);
    const kwsNorm = (art.palavras_chave || []).map((k) => normalizarRadar(k));
    const comboNorm = `${titNorm} ${kwsNorm.join(' ')} ${resNorm}`;
    const palavrasTit = titNorm.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    const palavrasCombo = comboNorm.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

    let score = 0;
    if (termoNorm) {
      if (kwsNorm.includes(termoNorm)) score += 95;
      if (titNorm.includes(termoNorm)) score += 100;
      else if (resNorm.includes(termoNorm)) score += 55;

      let matchedTokens = 0;
      for (const tk of tokens) {
        const emTit = tokenCasaV2Edge(tk, titNorm, palavrasTit);
        const emKw = kwsNorm.some((kw) => kw.includes(tk) && (tk.length > 3 || kw.split(/\s+/).includes(tk)));
        const emCombo = emTit || emKw || tokenCasaV2Edge(tk, comboNorm, palavrasCombo);
        if (emTit) score += 32;
        else if (emKw) score += 26;
        else if (emCombo) score += 14;
        if (emCombo) matchedTokens++;
      }
      if (tokens.length > 0 && matchedTokens === tokens.length) score += 50;
      if (score === 0) continue;
    }

    const compatPais = compatibilidadePaisV2Edge(art, paisNorm, escopo);
    score += compatPais * 18;
    score += Number(art.urgencia_score || 0) * 0.2;
    pontuados.push({ art, score, compatPais });
  }

  pontuados.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.art.updated_at || '') - Date.parse(a.art.updated_at || '');
  });

  return pontuados.map((p) => p.art);
}

async function handleSugestoesContextuaisEdge(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const noStoreHeaders = {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  };

  const backendUrl = resolverBackendUrl(env, request);
  if (backendUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const proxyUrl = new URL(url.pathname + url.search, backendUrl);
      const res = await fetch(proxyUrl.toString(), {
        signal: ctrl.signal,
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-ROM-Edge-Proxy': '1',
          'X-Rom-Edge-Hop': '1',
        },
      });
      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.sugestoes) && data.sugestoes.length > 0) {
          return new Response(JSON.stringify(data), { status: 200, headers: noStoreHeaders });
        }
      }
    } catch {
      // Fallback para snapshot estático
    } finally {
      clearTimeout(timer);
    }
  }

  const paisRaw = url.searchParams.get('pais') || '';
  const paisNorm = paisRaw.trim().toUpperCase() || null;
  const catRaw = (url.searchParams.get('categoria') || '').trim();
  const limitParam = parseInt(url.searchParams.get('limit') || '4', 10);
  const limit = Number.isNaN(limitParam) ? 4 : Math.min(6, Math.max(1, limitParam));

  const [vitrineSnap, feedOutput] = await Promise.all([
    carregarAssetWorker('data/vitrine_ia.json', request, env),
    carregarAssetWorker('data/feed_output.json', request, env),
  ]);

  const pool = construirPoolArtigosV2Edge(vitrineSnap, feedOutput);
  const sugestoes = [];
  const seen = new Set();

  const coletarPorEscopo = (escopo) => {
    const grupos = new Map();
    for (const art of pool) {
      if (catRaw && normalizarRadar(art.categoria) !== normalizarRadar(catRaw)) continue;
      const compat = compatibilidadePaisV2Edge(art, paisNorm, escopo);
      if (paisNorm && paisNorm !== 'GLOBAL' && escopo !== 'global' && compat <= 0) continue;

      for (const kwRaw of art.palavras_chave || []) {
        const kw = String(kwRaw || '').trim();
        const kwNorm = normalizarRadar(kw);
        if (!kwNorm || kwNorm.length < 2 || STOPWORDS_V2_EDGE.has(kwNorm) || seen.has(kwNorm)) continue;
        if (!grupos.has(kwNorm)) {
          grupos.set(kwNorm, {
            kw,
            scoreMax: 0,
            ultima: art.updated_at || new Date().toISOString(),
          });
        }
        const g = grupos.get(kwNorm);
        const sc = Number(art.urgencia_score || 0) * 0.6 + Number(art.relevancia_score || 0) * 0.4;
        if (sc > g.scoreMax) g.scoreMax = sc;
      }
    }

    const candidatos = [...grupos.entries()]
      .sort((a, b) => b[1].scoreMax - a[1].scoreMax);

    for (const [kwNorm, info] of candidatos) {
      if (sugestoes.length >= limit) break;
      if (seen.has(kwNorm)) continue;
      const matches = filtrarArtigosV2Edge(pool, info.kw, paisNorm, escopo, catRaw);
      if (matches.length <= 0) continue;
      seen.add(kwNorm);
      sugestoes.push({
        termo: info.kw,
        termo_busca: info.kw,
        prioridade: escopo,
        count: matches.length,
        score: Math.round(info.scoreMax * 100) / 100,
        ultima_atualizacao: info.ultima,
      });
    }
  };

  if (paisNorm && paisNorm !== 'GLOBAL') {
    coletarPorEscopo('direto');
    if (sugestoes.length < Math.min(3, limit)) coletarPorEscopo('indireto');
    if (sugestoes.length < Math.min(3, limit)) coletarPorEscopo('global');
  } else {
    coletarPorEscopo('global');
  }

  return new Response(JSON.stringify({
    ok: true,
    cached: false,
    fallback: true,
    source: 'edge_snapshot',
    pais: paisNorm,
    total: sugestoes.length,
    sugestoes,
  }), { status: 200, headers: noStoreHeaders });
}

async function handleArtigosPorAssuntoEdge(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const noStoreHeaders = {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  };

  const backendUrl = resolverBackendUrl(env, request);
  if (backendUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const proxyUrl = new URL(url.pathname + url.search, backendUrl);
      const res = await fetch(proxyUrl.toString(), {
        signal: ctrl.signal,
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-ROM-Edge-Proxy': '1',
          'X-Rom-Edge-Hop': '1',
        },
      });
      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.artigos) && data.artigos.length > 0) {
          return new Response(JSON.stringify(data), { status: 200, headers: noStoreHeaders });
        }
      }
    } catch {
      // Fallback para snapshot estático
    } finally {
      clearTimeout(timer);
    }
  }

  const termoEfetivo = (url.searchParams.get('termo') || url.searchParams.get('q') || '').trim();
  const paisRaw = url.searchParams.get('pais') || '';
  const paisNorm = paisRaw.trim().toUpperCase() || null;
  const escopoParam = (url.searchParams.get('escopo') || 'direto').trim().toLowerCase();
  const escopoEfetivo = paisNorm ? (['direto', 'indireto', 'global'].includes(escopoParam) ? escopoParam : 'direto') : 'global';
  const catRaw = (url.searchParams.get('categoria') || '').trim();
  const limitParam = parseInt(url.searchParams.get('limit') || '20', 10);
  const limit = Number.isNaN(limitParam) ? 20 : Math.min(50, Math.max(1, limitParam));

  if (!termoEfetivo) {
    return new Response(JSON.stringify({
      ok: true,
      fallback: true,
      source: 'edge_snapshot',
      termo: '',
      pais: paisNorm,
      escopo: escopoEfetivo,
      total: 0,
      artigos: [],
    }), { status: 200, headers: noStoreHeaders });
  }

  const [vitrineSnap, feedOutput] = await Promise.all([
    carregarAssetWorker('data/vitrine_ia.json', request, env),
    carregarAssetWorker('data/feed_output.json', request, env),
  ]);
  const pool = construirPoolArtigosV2Edge(vitrineSnap, feedOutput);
  let artigos = filtrarArtigosV2Edge(pool, termoEfetivo, paisNorm, escopoEfetivo, catRaw);
  if (artigos.length === 0 && escopoEfetivo !== 'global') {
    artigos = filtrarArtigosV2Edge(pool, termoEfetivo, paisNorm, 'global', catRaw);
  }
  const selecionados = artigos.slice(0, limit);

  return new Response(JSON.stringify({
    ok: true,
    fallback: true,
    source: 'edge_snapshot',
    termo: termoEfetivo,
    pais: paisNorm,
    escopo: escopoEfetivo,
    total: selecionados.length,
    artigos: selecionados,
  }), { status: 200, headers: noStoreHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Redirecionamento canônico 301 do domínio raiz (sem www) para www.rodandoomundo.com.br
    if (url.hostname === 'rodandoomundo.com.br') {
      return Response.redirect('https://www.rodandoomundo.com.br' + url.pathname + url.search, 301);
    }

    // Rota pública de patrocinadores: backend com fallback resiliente para snapshot estático
    if (url.pathname === '/v2/patrocinadores' && request.method === 'GET') {
      return handlePatrocinadoresPublico(request, env, url);
    }

    // Rotas contextuais V2 com fallback Edge resiliente (Contract BUG-COMPARAR-FINAL §5.1)
    if (url.pathname === '/v2/sugestoes-contextuais') {
      return handleSugestoesContextuaisEdge(request, env, url);
    }
    if (url.pathname === '/v2/artigos-por-assunto') {
      return handleArtigosPorAssuntoEdge(request, env, url);
    }

    // Rota da API de Contato / Formulários
    if (url.pathname === '/api/contato') {
      return handleContato(request, env);
    }

    // Rota da API de Teste de Envio (Resend via Cloudflare)
    if (url.pathname === '/api/teste-envio') {
      return handleTesteEnvio(request, env, url);
    }

    // Proxy das rotas FastAPI (Motor V2 e V1) para CURADORIA_BACKEND_URL — evita fallback SPA (HTML/405)
    if (url.pathname.startsWith('/v2/') || url.pathname.startsWith('/v1/')) {
      return handleBackendProxy(request, env, url);
    }

    // Despacha rotas /api/* para os handlers em functions/api/*.js
    const apiMod = API_FUNCTION_ROUTES[url.pathname];
    if (apiMod) {
      return dispatchApiFunction(apiMod, request, env);
    }

    // Rota /api/radar: serve conteúdo dinâmico e fresco com rodízio amplo e suporte a refresh
    if (url.pathname === '/api/radar') {
      return handleRadarHybrid(request, env);
    }

    // Rota /api/entenda-o-assunto: proxy para /v2/colunas ou /v2/entenda-o-assunto/{slug}
    if (url.pathname === '/api/entenda-o-assunto') {
      return handleEntendaOAssunto(request, env, url);
    }

    // Repassar outras chamadas /api/ normalmente
    if (url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    // Bloqueia acesso público a arquivos internos, scripts, documentações e modelos sensíveis
    const blockedPaths = [
      /^\/(\.agents|\.antigravity|\.github|\.pytest_cache|config|curadoria|docs|functions|migrations|redacao_v2|src|workers|_backups)(\/|$)/i,
      /\.(md|py|toml|zip|sql|ya?ml)$/i,
      /^\/(GEMINI\.md|PLANO_DEFINITIVO_V2\.md|LEIA-ME\.txt|requirements\.txt|\.env|\.assetsignore)$/i
    ];
    if (blockedPaths.some(rx => rx.test(url.pathname))) {
      return new Response('Not Found', { status: 404 });
    }

    // Mapeia assets principais para suas versões minificadas (.min.js / .min.css) quando disponíveis
    const MINIFIED_ASSET_MAP = {
      '/app.js': '/app.min.js',
      '/ui-v2-2.js': '/ui-v2-2.min.js',
      '/styles.css': '/styles.min.css',
      '/design-system-v2_2.css': '/design-system-v2_2.min.css',
    };
    const minTarget = !url.searchParams.has('raw') ? MINIFIED_ASSET_MAP[url.pathname] : null;
    let response = null;
    if (minTarget) {
      const minUrl = new URL(minTarget + url.search, request.url);
      const minResp = await env.ASSETS.fetch(new Request(minUrl.toString(), request));
      if (minResp && minResp.status !== 404) {
        response = minResp;
      }
    }
    if (!response) {
      response = await env.ASSETS.fetch(request);
    }

    // Se o arquivo estático foi encontrado com sucesso, aplica Cache-Control otimizado (respeitando ?_t= de refresh)
    if (response.status !== 404) {
      const hasCacheBust = url.searchParams.has('_t');
      let cacheControl = null;
      if (hasCacheBust) {
        cacheControl = 'no-store, no-cache, must-revalidate';
      } else if (url.pathname.startsWith('/vendor/')) {
        cacheControl = 'public, max-age=31536000, immutable';
      } else if (/\.(min\.js|min\.css)$/i.test(url.pathname) || /^\/(app\.js|ui-v2-2\.js|styles\.css|design-system-v2_2\.css)$/i.test(url.pathname)) {
        cacheControl = 'public, max-age=14400, stale-while-revalidate=86400';
      } else if (/^\/data\/.+\.js$/i.test(url.pathname)) {
        cacheControl = 'public, max-age=3600, stale-while-revalidate=86400';
      } else if (/^\/data\/.+\.json$/i.test(url.pathname)) {
        cacheControl = 'public, max-age=120, stale-while-revalidate=300';
      }
      if (cacheControl) {
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', cacheControl);
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
      return response;
    }

    // Se retornou 404 e é uma rota SPA (sem extensão de arquivo como .js, .css, .png, etc.)
    const isStaticFileWithExt = /\.[a-zA-Z0-9]+$/.test(url.pathname);
    if (!isStaticFileWithExt) {
      // Serve a raiz / para obter o index.html renderizado nativamente pelo Cloudflare Assets
      const rootRequest = new Request(new URL('/', request.url), request);
      const rootResponse = await env.ASSETS.fetch(rootRequest);

      // Sanitiza cabeçalhos: remove qualquer Location residual de redirect e assegura HTML UTF-8
      const headers = new Headers(rootResponse.headers);
      headers.delete('Location');
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');

      return new Response(rootResponse.body, {
        status: 200,
        headers: headers
      });
    }

    // Arquivos estáticos reais inexistentes (ex: imagem.png faltando) continuam com 404
    return response;
  }
};
