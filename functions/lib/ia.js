// Utilitários compartilhados pelas funções de IA do Rodando o Mundo (Cloudflare Pages Functions).

export const IDIOMAS = {
  pt: 'português do Brasil',
  en: 'inglês',
  es: 'espanhol',
  fr: 'francês',
  it: 'italiano',
};

export const MAX_TERMO = 100;

export function limparTermo(s) {
  return String(s || '')
    .replace(/[\u0000-\u001f\u007f<>{}\[\]`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TERMO);
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      ...headers,
    },
  });
}

function gateway(env = {}) {
  const base = env.OPENAI_BASE_URL || env.OPENROUTER_BASE_URL;
  const key = env.OPENAI_API_KEY || env.OPENROUTER_API_KEY;
  if (!base || !key) return null;
  return { url: base.replace(/\/+$/, '') + '/chat/completions', key };
}

// Chamada no formato Chat Completions (OpenAI SDK compatível).
export async function chat(payload, env = {}, timeoutMs = 50000) {
  const gw = gateway(env);
  if (!gw) {
    const e = new Error('AI Gateway indisponível (chaves OPENAI_API_KEY / OPENROUTER_API_KEY não configuradas)');
    e.code = 'sem_gateway';
    throw e;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(gw.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + gw.key },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const txt = await r.text();
    if (!r.ok) {
      const e = new Error('Gateway respondeu ' + r.status + ': ' + txt.slice(0, 300));
      e.code = r.status === 429 ? 'limite' : 'gateway';
      throw e;
    }
    return JSON.parse(txt);
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('Tempo esgotado');
      e.code = 'tempo';
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(t);
  }
}

// Extrai o primeiro objeto JSON de um texto.
export function extrairJSON(texto) {
  if (!texto) return null;
  const s = String(texto).replace(/```(?:json)?/gi, '');
  const ini = s.indexOf('{');
  const fim = s.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  try { return JSON.parse(s.slice(ini, fim + 1)); } catch { return null; }
}

// Normaliza URL para comparar links da resposta com as fontes realmente consultadas.
export function chaveURL(u) {
  try {
    const x = new URL(String(u).trim());
    if (!/^https?:$/.test(x.protocol)) return null;
    x.hash = '';
    [...x.searchParams.keys()].forEach((k) => { if (/^(utm_|fbclid|gclid|ref$|amp$)/i.test(k)) x.searchParams.delete(k); });
    const host = x.hostname.toLowerCase().replace(/^www\d*\./, '').replace(/^m\./, '');
    const path = x.pathname.replace(/\/amp\/?$/, '/').replace(/\/+$/, '');
    return host + path + (x.search || '');
  } catch { return null; }
}

export function dominio(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\d*\./, ''); } catch { return ''; }
}

function parseJsonSeguro(texto) {
  if (!texto) return null;
  const limpo = String(texto).trim();
  if (!limpo) return null;
  try {
    return JSON.parse(limpo);
  } catch {
    return extrairJSON(limpo);
  }
}

// Chamada estruturada em JSON usando Google Gemini 3.5 (REST oficial) com fallback para Gateway OpenAI/OpenRouter.
export async function geminiJson({
  prompt,
  systemInstruction = '',
  model = '',
  env = {},
  timeoutMs = 3500,
  temperature = 0.0,
} = {}) {
  const modelo = String(model || env.GEMINI_JUIZ_MODEL || env.GEMINI_MODEL || 'gemini-3.5-flash').trim();
  const textoPrompt = String(prompt || '').trim();
  if (!textoPrompt) {
    return { ok: false, motivo: 'prompt_vazio', modelo };
  }

  // 1. Preferência: API REST oficial do Google Gemini
  if (env && env.GEMINI_API_KEY) {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent` +
      `?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: textoPrompt }] }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        return { ok: false, motivo: `http_${resp.status}`, modelo };
      }
      const raw = await resp.json();
      const parts = raw?.candidates?.[0]?.content?.parts || [];
      const texto = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim();
      const data = parseJsonSeguro(texto);
      if (!data || typeof data !== 'object') {
        return { ok: false, motivo: 'json_invalido', modelo };
      }
      return { ok: true, data, modelo };
    } catch (err) {
      const motivo = err && err.name === 'AbortError' ? 'timeout' : 'erro_rede';
      return { ok: false, motivo, modelo };
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Fallback: Gateway compatível (OpenRouter / OpenAI)
  if (gateway(env)) {
    const baseModel = String(model || env.GEMINI_JUIZ_MODEL || 'google/gemini-3.5-flash').trim();
    const gwModel = baseModel.includes('/') ? baseModel : `google/${baseModel}`;
    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: String(systemInstruction) });
    }
    messages.push({ role: 'user', content: textoPrompt });

    try {
      const res = await chat(
        {
          model: gwModel,
          temperature,
          response_format: { type: 'json_object' },
          messages,
        },
        env,
        timeoutMs
      );
      const content = res?.choices?.[0]?.message?.content || '';
      const data = parseJsonSeguro(content);
      if (!data || typeof data !== 'object') {
        return { ok: false, motivo: 'json_invalido', modelo: gwModel };
      }
      return { ok: true, data, modelo: gwModel };
    } catch (err) {
      return { ok: false, motivo: (err && err.code) || 'erro_gateway', modelo: gwModel };
    }
  }

  return { ok: false, motivo: 'sem_chave', modelo };
}
