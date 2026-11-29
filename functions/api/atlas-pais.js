// GET /api/atlas-pais
// API On-Demand por País com Busca Multi-Motor e Tradução em Lote (ATLAS-VIVO Parte 3)
// Contrato: .agents/contracts/ATLAS-VIVO.md
import { json } from '../lib/ia.js';
import {
  isRefreshRequest,
  newsResponseHeaders,
  compareIsoDesc,
  parseFeedItems,
  resolverBackendUrl,
} from '../lib/rss.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
};

const CACHE_TTL_MS = 8 * 60 * 1000; // 8 minutos em memória / cache para alta frescura
const LIVE_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 horas: janela estrita para manchetes ao vivo
const CACHE_LOCAL = new Map();
const PT_COUNTRIES = new Set(['BR', 'PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL']);

function filterLiveOnlyItems(list, nowMs = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list.filter((it) => {
    if (!it || !it.publishedAt) return false;
    const ts = new Date(it.publishedAt).getTime();
    if (Number.isNaN(ts)) return false;
    const age = nowMs - ts;
    return age <= LIVE_MAX_AGE_MS && age >= -15 * 60 * 1000;
  });
}

// Edições Nativas Oficiais do Google News (Top Headlines direto de capa por país)
const GOOGLE_NEWS_EDITIONS = {
  US: { hl: 'en-US', gl: 'US', ceid: 'US:en' },
  BR: { hl: 'pt-BR', gl: 'BR', ceid: 'BR:pt-419' },
  GB: { hl: 'en-GB', gl: 'GB', ceid: 'GB:en' },
  UK: { hl: 'en-GB', gl: 'GB', ceid: 'GB:en' },
  FR: { hl: 'fr', gl: 'FR', ceid: 'FR:fr' },
  DE: { hl: 'de', gl: 'DE', ceid: 'DE:de' },
  IT: { hl: 'it', gl: 'IT', ceid: 'IT:it' },
  ES: { hl: 'es', gl: 'ES', ceid: 'ES:es-419' },
  PT: { hl: 'pt-PT', gl: 'PT', ceid: 'PT:pt-150' },
  AR: { hl: 'es-419', gl: 'AR', ceid: 'AR:es-419' },
  MX: { hl: 'es-419', gl: 'MX', ceid: 'MX:es-419' },
  CO: { hl: 'es-419', gl: 'CO', ceid: 'CO:es-419' },
  CL: { hl: 'es-419', gl: 'CL', ceid: 'CL:es-419' },
  PE: { hl: 'es-419', gl: 'PE', ceid: 'PE:es-419' },
  VE: { hl: 'es-419', gl: 'VE', ceid: 'VE:es-419' },
  CA: { hl: 'en-CA', gl: 'CA', ceid: 'CA:en' },
  AU: { hl: 'en-AU', gl: 'AU', ceid: 'AU:en' },
  IN: { hl: 'en-IN', gl: 'IN', ceid: 'IN:en' },
  JP: { hl: 'ja', gl: 'JP', ceid: 'JP:ja' },
  RU: { hl: 'ru', gl: 'RU', ceid: 'RU:ru' },
  ZA: { hl: 'en-ZA', gl: 'ZA', ceid: 'ZA:en' },
  NL: { hl: 'nl', gl: 'NL', ceid: 'NL:nl' },
  BE: { hl: 'fr', gl: 'BE', ceid: 'BE:fr' },
  CH: { hl: 'de-CH', gl: 'CH', ceid: 'CH:de' },
  AT: { hl: 'de-AT', gl: 'AT', ceid: 'AT:de' },
  SE: { hl: 'sv', gl: 'SE', ceid: 'SE:sv' },
  NO: { hl: 'no', gl: 'NO', ceid: 'NO:no' },
  DK: { hl: 'da', gl: 'DK', ceid: 'DK:da' },
  FI: { hl: 'fi', gl: 'FI', ceid: 'FI:fi' },
  PL: { hl: 'pl', gl: 'PL', ceid: 'PL:pl' },
  TR: { hl: 'tr', gl: 'TR', ceid: 'TR:tr' },
  GR: { hl: 'el', gl: 'GR', ceid: 'GR:el' },
  IL: { hl: 'he', gl: 'IL', ceid: 'IL:he' },
  SA: { hl: 'ar', gl: 'SA', ceid: 'SA:ar' },
  EG: { hl: 'ar', gl: 'EG', ceid: 'EG:ar' },
  AE: { hl: 'ar', gl: 'AE', ceid: 'AE:ar' },
  NG: { hl: 'en-NG', gl: 'NG', ceid: 'NG:en' },
  KE: { hl: 'en-KE', gl: 'KE', ceid: 'KE:en' },
  ID: { hl: 'id', gl: 'ID', ceid: 'ID:id' },
  TH: { hl: 'th', gl: 'TH', ceid: 'TH:th' },
  VN: { hl: 'vi', gl: 'VN', ceid: 'VN:vi' },
  PH: { hl: 'en-PH', gl: 'PH', ceid: 'PH:en' },
  KR: { hl: 'ko', gl: 'KR', ceid: 'KR:ko' },
  TW: { hl: 'zh-TW', gl: 'TW', ceid: 'TW:zh-Hant' },
  HK: { hl: 'zh-HK', gl: 'HK', ceid: 'HK:zh-Hant' },
  SG: { hl: 'en-SG', gl: 'SG', ceid: 'SG:en' },
  NZ: { hl: 'en-NZ', gl: 'NZ', ceid: 'NZ:en' },
  IE: { hl: 'en-IE', gl: 'IE', ceid: 'IE:en' },
  UY: { hl: 'es-419', gl: 'UY', ceid: 'UY:es-419' },
  CU: { hl: 'es-419', gl: 'CU', ceid: 'CU:es-419' },
  CZ: { hl: 'cs', gl: 'CZ', ceid: 'CZ:cs' },
  HU: { hl: 'hu', gl: 'HU', ceid: 'HU:hu' },
  RO: { hl: 'ro', gl: 'RO', ceid: 'RO:ro' },
  BG: { hl: 'bg', gl: 'BG', ceid: 'BG:bg' },
  UA: { hl: 'uk', gl: 'UA', ceid: 'UA:uk' },
  PK: { hl: 'en-PK', gl: 'PK', ceid: 'PK:en' },
  MA: { hl: 'fr', gl: 'MA', ceid: 'MA:fr' },
  SN: { hl: 'fr', gl: 'SN', ceid: 'SN:fr' },
  EC: { hl: 'es-419', gl: 'EC', ceid: 'EC:es-419' },
  PY: { hl: 'es-419', gl: 'PY', ceid: 'PY:es-419' },
  BO: { hl: 'es-419', gl: 'BO', ceid: 'BO:es-419' },
  CR: { hl: 'es-419', gl: 'CR', ceid: 'CR:es-419' },
  PA: { hl: 'es-419', gl: 'PA', ceid: 'PA:es-419' },
  DO: { hl: 'es-419', gl: 'DO', ceid: 'DO:es-419' },
  GT: { hl: 'es-419', gl: 'GT', ceid: 'GT:es-419' },
  HN: { hl: 'es-419', gl: 'HN', ceid: 'HN:es-419' },
  SV: { hl: 'es-419', gl: 'SV', ceid: 'SV:es-419' },
  NI: { hl: 'es-419', gl: 'NI', ceid: 'NI:es-419' },
};

// Nomes internacionais para busca inteligente quando o país não possui edição direta
const COUNTRY_INTL_NAMES = {
  US: 'United States',
  GB: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  ES: 'Spain',
  IT: 'Italy',
  JP: 'Japan',
  RU: 'Russia',
  CN: 'China',
  KR: 'South Korea',
  KP: 'North Korea',
  IS: 'Iceland',
  UY: 'Uruguay',
  PY: 'Paraguay',
  BO: 'Bolivia',
  EC: 'Ecuador',
  AO: 'Angola',
  MZ: 'Mozambique',
  CV: 'Cabo Verde',
  GW: 'Guinea-Bissau',
  ST: 'Sao Tome and Principe',
  TL: 'Timor-Leste',
  AM: 'Armenia',
  GE: 'Georgia',
  AZ: 'Azerbaijan',
  KZ: 'Kazakhstan',
  UZ: 'Uzbekistan',
  MN: 'Mongolia',
  IR: 'Iran',
  IQ: 'Iraq',
  SY: 'Syria',
  LB: 'Lebanon',
  JO: 'Jordan',
  DZ: 'Algeria',
  TN: 'Tunisia',
  LY: 'Libya',
  SD: 'Sudan',
  ET: 'Ethiopia',
  GH: 'Ghana',
  CI: 'Ivory Coast',
  CM: 'Cameroon',
  CD: 'DR Congo',
  CG: 'Republic of the Congo',
  MG: 'Madagascar',
  ZW: 'Zimbabwe',
  ZM: 'Zambia',
  NA: 'Namibia',
  BW: 'Botswana',
};

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function cleanHtml(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return 'h_' + Math.abs(h).toString(36);
}

// Tradução ultrarrápida via clients5 com fallback para translate.googleapis.com
async function traduzirTexto(texto, targetLang = 'pt') {
  const clean = String(texto || '').trim();
  if (!clean || clean.length < 3) return clean;

  const tl = encodeURIComponent(targetLang);
  const q = encodeURIComponent(clean);

  // 1. Tentativa primária: clients5.google.com
  const primaryUrl = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${tl}&q=${q}`;
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4000);
    const resp = await fetch(primaryUrl, { signal: ctrl.signal });
    clearTimeout(tid);
    if (resp.ok) {
      const data = await resp.json();
      let translated = '';
      if (Array.isArray(data)) {
        if (typeof data[0] === 'string') translated = data[0];
        else if (Array.isArray(data[0]) && typeof data[0][0] === 'string') translated = data[0][0];
      }
      if (translated && translated.trim() && translated.trim() !== clean) {
        return translated.trim();
      }
    }
  } catch {
    // Segue para fallback
  }

  // 2. Fallback: translate.googleapis.com (client=gtx)
  const fallbackUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${q}`;
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4000);
    const resp = await fetch(fallbackUrl, { signal: ctrl.signal });
    clearTimeout(tid);
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0]
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (translated) return translated;
      }
    }
  } catch {
    // Mantém original se fallback também falhar
  }

  return clean;
}

function parseRssXml(xmlText, countryCode) {
  const parsed = parseFeedItems(xmlText);
  const items = [];

  for (const entry of parsed) {
    const rawTitle = entry.title || '';
    const rawLink = entry.link || '';
    const rawSource = entry.source || '';

    if (rawTitle && rawLink && /^https?:\/\//i.test(rawLink)) {
      let titleClean = rawTitle;
      const lastDash = titleClean.lastIndexOf(' - ');
      let detectedSource = rawSource;
      if (lastDash > 15) {
        if (!detectedSource) detectedSource = titleClean.slice(lastDash + 3).trim();
        titleClean = titleClean.slice(0, lastDash).trim();
      }

      items.push({
        id: hashString(rawLink),
        titleOriginal: titleClean,
        titlePt: titleClean,
        url: rawLink,
        source: detectedSource || 'Imprensa Internacional',
        publishedAt: entry.pubDateIso || '',
        score: 85,
        country: countryCode,
      });
    }
  }

  items.sort((a, b) => compareIsoDesc(a.publishedAt, b.publishedAt));
  return items.slice(0, 15);
}

const FONTES_DIRETAS_BRASIL = [
  { nome: 'g1 Brasil', url: 'https://g1.globo.com/rss/g1/' },
  { nome: 'Agência Brasil', url: 'https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml' },
  { nome: 'Metrópoles', url: 'https://www.metropoles.com/feed' },
  { nome: 'Folha de S.Paulo', url: 'https://feeds.folha.uol.com.br/emcimadahora/rss091.xml' },
];

async function fetchRssAtlas(rssUrl, countryCode, isRefresh) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 7500);
  try {
    const resp = await fetch(rssUrl, {
      cache: 'no-store',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'de,en-US;q=0.9,en;q=0.8,pt-BR;q=0.7,pt;q=0.6',
        ...(isRefresh ? { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } : {}),
      },
    });
    if (resp.ok) {
      const xml = await resp.text();
      const parsed = parseRssXml(xml, countryCode);
      if (parsed.length > 0) return { ok: true, items: parsed };
    }
  } catch {
    // Segue para contingência estruturada
  } finally {
    clearTimeout(tid);
  }

  // Contingência 1 no Edge: proxy CORS allorigins.win (devolve o XML bruto original do RSS)
  try {
    const ctrlAo = new AbortController();
    const tidAo = setTimeout(() => ctrlAo.abort(), 6500);
    const cbUrl = rssUrl + (rssUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();
    const aoUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(cbUrl)}`;
    const respAo = await fetch(aoUrl, { cache: 'no-store', signal: ctrlAo.signal });
    clearTimeout(tidAo);
    if (respAo.ok) {
      const rawXml = await respAo.text();
      if (rawXml && (rawXml.includes('<item') || rawXml.includes('<entry'))) {
        const parsedAo = parseRssXml(rawXml, countryCode);
        if (parsedAo.length > 0) return { ok: true, items: parsedAo };
      }
    }
  } catch {
    // Segue para contingência 2
  }

  // Contingência 2 no Edge: coletor estruturado via rss2json com cache-busting dinâmico
  try {
    const ctrlFb = new AbortController();
    const tidFb = setTimeout(() => ctrlFb.abort(), 6000);
    const cbUrl = rssUrl + (rssUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();
    const proxyUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(cbUrl)}`;
    const respFb = await fetch(proxyUrl, {
      cache: 'no-store',
      signal: ctrlFb.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(tidFb);
    if (respFb.ok) {
      const data = await respFb.json();
      if (data && data.status === 'ok' && Array.isArray(data.items) && data.items.length > 0) {
        const items = data.items.map((it) => {
          const rawT = String(it.title || '').trim();
          const dash = rawT.lastIndexOf(' - ');
          const cleanT = dash > 15 ? rawT.slice(0, dash).trim() : rawT;
          const src = dash > 15 ? rawT.slice(dash + 3).trim() : (it.author || 'Imprensa Internacional');
          let isoPub = '';
          if (it.pubDate) {
            const dt = new Date(String(it.pubDate).replace(' ', 'T') + 'Z');
            if (!isNaN(dt.getTime())) isoPub = dt.toISOString();
          }
          return {
            id: hashString(it.link || cleanT),
            titleOriginal: cleanT,
            titlePt: cleanT,
            url: it.link || '',
            source: src,
            publishedAt: isoPub,
            score: 85,
            country: countryCode,
          };
        }).filter((it) => it.titleOriginal && it.url);

        items.sort((a, b) => compareIsoDesc(a.publishedAt, b.publishedAt));
        if (items.length > 0) return { ok: true, items: items.slice(0, 15) };
      }
    }
  } catch {
    // Ambos falharam
  }

  return { ok: false, items: [] };
}

export async function handleAtlasPais(request, env = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const pais = String(url.searchParams.get('pais') || 'BR').toUpperCase().trim();
  const nomePais = String(url.searchParams.get('nome') || pais).trim();
  const isRefresh = isRefreshRequest(request);
  const liveOnly = url.searchParams.get('live_only') === '1';

  const cacheKey = `atlas_${pais}`;
  const agora = Date.now();

  if (isRefresh) {
    CACHE_LOCAL.delete(cacheKey);
  }

  // Verifica cache em memória
  if (!isRefresh && CACHE_LOCAL.has(cacheKey)) {
    const entry = CACHE_LOCAL.get(cacheKey);
    if (entry && Array.isArray(entry.items) && entry.items.length > 0 && agora - entry.timestamp < CACHE_TTL_MS) {
      const cachedItems = liveOnly ? filterLiveOnlyItems(entry.items, agora) : entry.items;
      return json({
        ok: true,
        cached: true,
        fallback: false,
        liveOnly,
        source: 'memory_cache',
        country: pais,
        countryName: nomePais,
        updatedAt: new Date(entry.timestamp).toISOString(),
        total: cachedItems.length,
        items: cachedItems,
      }, 200, newsResponseHeaders({ isRefresh: false, isFallback: cachedItems.length === 0, corsHeaders: CORS_HEADERS }));
    }
  }

  // 1. Busca Multi-Motor RSS para o país com prioridade absoluta para Top Headlines Oficiais de Capa
  let rssUrl = '';
  const edition = GOOGLE_NEWS_EDITIONS[pais];
  const searchName = COUNTRY_INTL_NAMES[pais] || nomePais;

  if (pais === 'BR') {
    rssUrl = 'https://news.google.com/rss/headlines/section/geo/Brasil?hl=pt-BR&gl=BR&ceid=BR:pt-419';
  } else if (edition) {
    // Para países com edição nativa (US, GB, FR, DE, IT, ES, etc.): consome o feed oficial de Top Headlines
    rssUrl = `https://news.google.com/rss?hl=${encodeURIComponent(edition.hl)}&gl=${encodeURIComponent(edition.gl)}&ceid=${encodeURIComponent(edition.ceid)}`;
  } else {
    // Para países menores/sem edição direta: busca pelo nome internacional com janela estrita de 24h
    const searchLang = PT_COUNTRIES.has(pais) ? 'pt-BR' : 'en';
    const langPrefix = searchLang.split('-')[0];
    rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${searchName} when:24h`)}&hl=${searchLang}&gl=${encodeURIComponent(pais)}&ceid=${encodeURIComponent(pais)}:${langPrefix}`;
  }

  let usedFallback = false;
  let resRss = await fetchRssAtlas(rssUrl, pais, isRefresh);
  let items = resRss.items;

  // Contingência de Alta Confiabilidade para o Brasil:
  // Se Google News bloquear ou retornar vazio no Edge, consome feeds RSS diretos nacionais
  if (pais === 'BR' && items.length === 0) {
    for (const fonte of FONTES_DIRETAS_BRASIL) {
      try {
        const cFb = new AbortController();
        const tFb = setTimeout(() => cFb.abort(), 4500);
        const respFb = await fetch(fonte.url, {
          cache: 'no-store',
          signal: cFb.signal,
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept': 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            ...(isRefresh ? { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } : {}),
          },
        });
        clearTimeout(tFb);
        if (respFb.ok) {
          const xmlFb = await respFb.text();
          const parsedFb = parseRssXml(xmlFb, 'BR');
          if (parsedFb.length > 0) {
            items = parsedFb;
            usedFallback = true;
            break;
          }
        }
      } catch { }
    }
  }

  // Fallback 1: se o Top Headlines da edição nativa ou o when:24h retornar vazio, tenta busca com when:2d
  if (!liveOnly && items.length === 0 && pais !== 'BR') {
    const searchLang = (edition && edition.hl) || (PT_COUNTRIES.has(pais) ? 'pt-BR' : 'en');
    const langPrefix = searchLang.split('-')[0];
    const fallbackUrl2d = `https://news.google.com/rss/search?q=${encodeURIComponent(`${searchName} when:2d`)}&hl=${searchLang}&gl=${encodeURIComponent(pais)}&ceid=${encodeURIComponent(pais)}:${langPrefix}`;
    const res2d = await fetchRssAtlas(fallbackUrl2d, pais, isRefresh);
    if (res2d.items.length > 0) {
      items = res2d.items;
      usedFallback = true;
    }
  }

  // Fallback 2: se ainda vazio, tenta busca expandida (when:7d) para microterritórios/ilhas isoladas
  if (!liveOnly && items.length === 0 && pais !== 'BR') {
    const searchLang = (edition && edition.hl) || (PT_COUNTRIES.has(pais) ? 'pt-BR' : 'en');
    const langPrefix = searchLang.split('-')[0];
    const fallbackUrl7d = `https://news.google.com/rss/search?q=${encodeURIComponent(`${searchName} when:7d`)}&hl=${searchLang}&gl=${encodeURIComponent(pais)}&ceid=${encodeURIComponent(pais)}:${langPrefix}`;
    const res7d = await fetchRssAtlas(fallbackUrl7d, pais, isRefresh);
    if (res7d.items.length > 0) {
      items = res7d.items;
      usedFallback = true;
    }
  }

  // Contingência com Backend FastAPI (Motor V2):
  // Se ainda vazio e houver backend configurado, consulta o endpoint com cache persistido no PostgreSQL
  if (!liveOnly && items.length === 0) {
    const backendUrl = resolverBackendUrl(env, request);
    if (backendUrl) {
      try {
        const bCtrl = new AbortController();
        const bTid = setTimeout(() => bCtrl.abort(), 5000);
        const bUrl = new URL(`/api/atlas-pais${url.search}`, backendUrl);
        const bResp = await fetch(bUrl.toString(), {
          headers: { Accept: 'application/json', 'X-ROM-Edge-Proxy': '1' },
          signal: bCtrl.signal,
          cache: 'no-store',
        });
        clearTimeout(bTid);
        if (bResp.ok) {
          const bData = await bResp.json();
          if (bData && Array.isArray(bData.items) && bData.items.length > 0) {
            items = bData.items;
            usedFallback = true;
          }
        }
      } catch { }
    }
  }

  // No modo live_only, mantém estritamente notícias publicadas dentro da janela ao vivo (6h)
  if (liveOnly) {
    items = filterLiveOnlyItems(items, agora);
  }

  // Ordena cronologicamente ANTES de selecionar os 4 itens mais recentes para tradução
  items.sort((a, b) => compareIsoDesc(a.publishedAt, b.publishedAt));

  // 2. Tradução em paralelo para PT-BR em países não lusófonos (4 itens mais recentes)
  if (!PT_COUNTRIES.has(pais) && items.length > 0) {
    const alvos = items.slice(0, 4);
    await Promise.all(
      alvos.map(async (it) => {
        if (!it.titleOriginal) return;
        try {
          const traduzido = await traduzirTexto(it.titleOriginal, 'pt');
          if (traduzido && traduzido !== it.titleOriginal) {
            it.titlePt = traduzido;
          }
        } catch {
          // Mantém original se tradução falhar
        }
      })
    );
  }

  const isFallback = usedFallback || items.length === 0;

  // Salva no cache local apenas quando há itens válidos da janela principal
  if (!isFallback) {
    CACHE_LOCAL.set(cacheKey, { timestamp: agora, items });
  }

  const headers = newsResponseHeaders({ isRefresh, isFallback, corsHeaders: CORS_HEADERS });

  return json({
    ok: true,
    cached: false,
    fallback: isFallback,
    liveOnly,
    source: 'live_hybrid',
    country: pais,
    countryName: nomePais,
    updatedAt: new Date(agora).toISOString(),
    total: items.length,
    items,
  }, 200, headers);
}

export async function onRequestGet(context) {
  return handleAtlasPais(context.request, context.env || {});
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
