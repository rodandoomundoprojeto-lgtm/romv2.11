/**
 * API Serverless /api/pilulas-shorts
 * Serve a vitrine "Pílulas & Shorts Geopolíticos" e a faixa "Pulso dos Shorts RoM"
 * com leitura do backend FastAPI (/v2/pilulas-shorts) e fallback para /data/pilulas_shorts.json
 * e /data/noticias_youtube.json.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Cache-Control, Pragma, Authorization, X-Requested-With',
};

const DEFAULT_CONFIG = {
  vitrine_ativa: true,
  faixa_pulso_ativa: true,
  usar_fallback_youtube: true,
  titulo_vitrine: 'Pílulas & Shorts Geopolíticos',
  subtitulo_vitrine: 'Análises de 60s do canal oficial RoM',
  label_faixa_pulso: 'PULSO DOS SHORTS RoM:',
};

const DEFAULT_PILULAS_FAIXA = [
  {
    id: 'pf-1',
    texto: '🇺🇦 GUERRA NA UCRÂNIA • DOSSIÊ PERMANENTE ⚠️',
    href: '/guerra-ucrania',
    estilo: 'default',
    icone: '',
    ordem: 1,
    ativo: true,
  },
  {
    id: 'pf-2',
    texto: '🇧🇷 ECONOMIA & SUPERÁVIT • PULSO DE MERCADO 📈',
    href: '/economia',
    estilo: 'emerald',
    icone: '',
    ordem: 2,
    ativo: true,
  },
  {
    id: 'pf-3',
    texto: '31+ VEÍCULOS • COMPARE VIÉS E / I / D',
    href: '/radar',
    estilo: 'cyan',
    icone: '/rodando-o-mundo-icones-512px/dossier.png',
    ordem: 3,
    ativo: true,
  },
];

async function fetchJsonAsset(path, request, env) {
  try {
    const baseReqUrl = request && request.url ? request.url : 'https://www.rodandoomundo.com.br/';
    const assetUrl = new URL(path, baseReqUrl);
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const res = await env.ASSETS.fetch(new Request(assetUrl, { method: 'GET' }));
      if (res && res.ok) {
        return await res.json();
      }
    }
    const res = await fetch(assetUrl.toString(), { cache: 'no-store' });
    if (res && res.ok) {
      return await res.json();
    }
  } catch {
    // Falha silenciosa
  }
  return null;
}

function diversificarShortsPorCanal(shorts, maxItems = null, minItens = 6) {
  const unicos = [];
  const sobras = [];
  const canaisVistos = new Set();

  for (const item of Array.isArray(shorts) ? shorts : []) {
    if (!item || typeof item !== 'object') continue;
    const canalNorm = String(item.canal || item.fonte_nome || '').trim().toLowerCase();
    if (canalNorm && canaisVistos.has(canalNorm)) {
      sobras.push(item);
      continue;
    }
    if (canalNorm) canaisVistos.add(canalNorm);
    unicos.push(item);
    if (maxItems && unicos.length >= maxItems) break;
  }

  const alvoMin = maxItems || minItens;
  if (unicos.length < alvoMin && sobras.length > 0) {
    for (const item of sobras) {
      unicos.push(item);
      if (unicos.length >= alvoMin) break;
    }
  }
  return unicos;
}

export async function carregarDadosPilulasShorts(request, env, isRefresh = false) {
  // 1. Tentar ler do backend FastAPI se configurado
  const backendUrl = String((env && env.CURADORIA_BACKEND_URL) || '').trim().replace(/\/+$/, '');
  if (backendUrl && !backendUrl.includes('api.rodandoomundo.com.br')) {
    try {
      const resp = await fetch(`${backendUrl}/v2/pilulas-shorts?_t=${Date.now()}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(isRefresh ? 4000 : 1800),
      });
      if (resp.ok) {
        return await resp.json();
      }
    } catch {
      // Cai no fallback estático
    }
  }

  // 2. Fallback para data/pilulas_shorts.json
  const dadosArq = await fetchJsonAsset('/data/pilulas_shorts.json', request, env);
  if (dadosArq && typeof dadosArq === 'object') {
    const config = { ...DEFAULT_CONFIG, ...(dadosArq.config || {}) };
    let shorts = Array.isArray(dadosArq.shorts) ? dadosArq.shorts : [];
    const shortsAtivos = diversificarShortsPorCanal(
      shorts.filter((s) => s && s.ativo !== false),
    );

    if (shortsAtivos.length === 0 && config.usar_fallback_youtube !== false) {
      const ytArq = await fetchJsonAsset('/data/noticias_youtube.json', request, env);
      const ytItems = ytArq && Array.isArray(ytArq.items) ? ytArq.items : [];
      shorts = diversificarShortsPorCanal(ytItems, 8).map((it, idx) => {
        const vid = String(it.video_id || '').trim();
        return {
          id: `ps-${vid || idx + 1}`,
          video_id: vid,
          titulo: String(it.titulo || 'Short RoM').trim(),
          canal: String(it.canal || it.fonte_nome || 'Canal RoM').trim(),
          categoria: String(it.categoria || 'GEOPOLÍTICA').trim().toUpperCase(),
          url: String(it.url || it.fonte_url || `https://www.youtube.com/watch?v=${vid}`).trim(),
          thumbnail: String(it.thumbnail || it.imagem_url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`).trim(),
          ordem: idx + 1,
          destaque: idx < 2,
          ativo: true,
        };
      });
    } else {
      shorts = shortsAtivos;
    }

    return {
      ok: true,
      atualizado_em: dadosArq.atualizado_em || new Date().toISOString(),
      config,
      shorts,
      pilulas_faixa:
        Array.isArray(dadosArq.pilulas_faixa) && dadosArq.pilulas_faixa.length > 0
          ? dadosArq.pilulas_faixa
          : DEFAULT_PILULAS_FAIXA,
    };
  }

  // 3. Fallback final a partir de data/noticias_youtube.json
  const ytArq = await fetchJsonAsset('/data/noticias_youtube.json', request, env);
  const ytItems = ytArq && Array.isArray(ytArq.items) ? ytArq.items : [];
  const shortsFallback = diversificarShortsPorCanal(ytItems, 6).map((it, idx) => {
    const vid = String(it.video_id || '').trim();
    return {
      id: `ps-${vid || idx + 1}`,
      video_id: vid,
      titulo: String(it.titulo || 'Short RoM').trim(),
      canal: String(it.canal || it.fonte_nome || 'Canal RoM').trim(),
      categoria: String(it.categoria || 'GEOPOLÍTICA').trim().toUpperCase(),
      url: String(it.url || it.fonte_url || `https://www.youtube.com/watch?v=${vid}`).trim(),
      thumbnail: String(it.thumbnail || it.imagem_url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`).trim(),
      ordem: idx + 1,
      destaque: idx < 2,
      ativo: true,
    };
  });

  return {
    ok: true,
    fallback: true,
    atualizado_em: new Date().toISOString(),
    config: DEFAULT_CONFIG,
    shorts: shortsFallback,
    pilulas_faixa: DEFAULT_PILULAS_FAIXA,
  };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const isRefresh = url.searchParams.get('refresh') === '1' || url.searchParams.has('_t');
  const dados = await carregarDadosPilulasShorts(request, env, isRefresh);
  return new Response(JSON.stringify(dados), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': isRefresh
        ? 'no-store, no-cache, must-revalidate'
        : 'public, max-age=60, s-maxage=120, stale-while-revalidate=300',
    },
  });
}
