// GET /api/comparar-destaque
// Retorna deterministicamente 1 assunto em destaque e exatamente 2 matérias distintas curadas
// de veículos distintos para o comparador lado a lado inicial da aba "Comparar notícias" (R2).
import { json } from '../lib/ia.js';
import { newsResponseHeaders, parseTimestampIso } from '../lib/rss.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
};

const EU_COUNTRIES = new Set([
  'EU', 'FR', 'DE', 'ES', 'IT', 'PT', 'GB', 'UK', 'NL', 'BE', 'PL', 'SE', 'NO',
  'DK', 'FI', 'IE', 'AT', 'CH', 'GR', 'CZ', 'HU', 'RO', 'BG', 'HR', 'SK', 'SI',
  'LT', 'LV', 'EE', 'UA', 'MD', 'LU',
]);

const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'o', 'a', 'os', 'as',
  'para', 'pra', 'com', 'por', 'pelo', 'pela', 'pelos', 'pelas', 'que', 'se', 'um', 'uma',
  'sobre', 'sob', 'ao', 'aos', 'como', 'mais', 'menos', 'mas', 'ou', 'seu', 'sua', 'seus', 'suas',
  'apos', 'entre', 'contra', 'desde', 'durante', 'ate', 'sem', 'foi', 'foram', 'esta', 'estao',
  'tem', 'teve', 'pode', 'deve', 'vai', 'diz', 'aponta', 'mostra', 'revela', 'novo', 'nova',
  'brasil', 'brazil', 'eua', 'estados', 'unidos', 'europa', 'mundo', 'global', 'pais', 'paises',
  'governo', 'crise', 'caso', 'acao', 'acoes', 'dia', 'ano', 'anos', 'hoje', 'agora',
  'the', 'of', 'and', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'into', 'over',
  'after', 'is', 'are', 'was', 'were', 'has', 'have', 'had', 'new', 'us', 'uk', 'eu',
]);

const VIES_MAPA_PADRAO = {
  'poder360.com.br': { vies: 'D', pais: 'BR', veiculo: 'Poder360' },
  'g1.globo.com': { vies: 'I', pais: 'BR', veiculo: 'G1' },
  'folha.uol.com.br': { vies: 'I', pais: 'BR', veiculo: 'Folha de S.Paulo' },
  'oglobo.globo.com': { vies: 'I', pais: 'BR', veiculo: 'O Globo' },
  'valor.globo.com': { vies: 'I', pais: 'BR', veiculo: 'Valor Econômico' },
  'estadao.com.br': { vies: 'D', pais: 'BR', veiculo: 'Estadão' },
  'gazetadopovo.com.br': { vies: 'D', pais: 'BR', veiculo: 'Gazeta do Povo' },
  'revistaoeste.com': { vies: 'D', pais: 'BR', veiculo: 'Revista Oeste' },
  'jovempan.com.br': { vies: 'D', pais: 'BR', veiculo: 'Jovem Pan News' },
  'oantagonista.com.br': { vies: 'D', pais: 'BR', veiculo: 'O Antagonista' },
  'cartacapital.com.br': { vies: 'E', pais: 'BR', veiculo: 'CartaCapital' },
  'brasildefato.com.br': { vies: 'E', pais: 'BR', veiculo: 'Brasil de Fato' },
  'brasil247.com': { vies: 'E', pais: 'BR', veiculo: 'Brasil 247' },
  'revistaforum.com.br': { vies: 'E', pais: 'BR', veiculo: 'Fórum' },
  'operamundi.uol.com.br': { vies: 'E', pais: 'BR', veiculo: 'Opera Mundi' },
  'intercept.com.br': { vies: 'E', pais: 'BR', veiculo: 'The Intercept Brasil' },
  'agenciabrasil.ebc.com.br': { vies: 'I', pais: 'BR', veiculo: 'Agência Brasil' },
  'cnnbrasil.com.br': { vies: 'I', pais: 'BR', veiculo: 'CNN Brasil' },
  'infomoney.com.br': { vies: 'D', pais: 'BR', veiculo: 'InfoMoney' },
  'nexojornal.com.br': { vies: 'I', pais: 'BR', veiculo: 'Nexo Jornal' },
  'metropoles.com': { vies: 'I', pais: 'BR', veiculo: 'Metrópoles' },
  'jota.info': { vies: 'I', pais: 'BR', veiculo: 'JOTA Info' },
  'nytimes.com': { vies: 'E', pais: 'US', veiculo: 'The New York Times' },
  'washingtonpost.com': { vies: 'E', pais: 'US', veiculo: 'The Washington Post' },
  'edition.cnn.com': { vies: 'E', pais: 'US', veiculo: 'CNN' },
  'cnn.com': { vies: 'E', pais: 'US', veiculo: 'CNN' },
  'wsj.com': { vies: 'D', pais: 'US', veiculo: 'The Wall Street Journal' },
  'foxnews.com': { vies: 'D', pais: 'US', veiculo: 'Fox News' },
  'nypost.com': { vies: 'D', pais: 'US', veiculo: 'New York Post' },
  'apnews.com': { vies: 'I', pais: 'US', veiculo: 'Associated Press' },
  'reuters.com': { vies: 'I', pais: 'GB', veiculo: 'Reuters' },
  'bloomberg.com': { vies: 'I', pais: 'US', veiculo: 'Bloomberg' },
  'bloomberglinea.com.br': { vies: 'I', pais: 'US', veiculo: 'Bloomberg Línea' },
  'bbc.com': { vies: 'I', pais: 'GB', veiculo: 'BBC News' },
  'bbc.co.uk': { vies: 'I', pais: 'GB', veiculo: 'BBC News' },
  'theguardian.com': { vies: 'E', pais: 'GB', veiculo: 'The Guardian' },
  'telegraph.co.uk': { vies: 'D', pais: 'GB', veiculo: 'The Telegraph' },
  'ft.com': { vies: 'I', pais: 'GB', veiculo: 'Financial Times' },
  'lemonde.fr': { vies: 'I', pais: 'FR', veiculo: 'Le Monde' },
  'liberation.fr': { vies: 'E', pais: 'FR', veiculo: 'Libération' },
  'lefigaro.fr': { vies: 'D', pais: 'FR', veiculo: 'Le Figaro' },
  'spiegel.de': { vies: 'E', pais: 'DE', veiculo: 'Der Spiegel' },
  'faz.net': { vies: 'D', pais: 'DE', veiculo: 'Frankfurter Allgemeine' },
  'dw.com': { vies: 'I', pais: 'DE', veiculo: 'Deutsche Welle' },
  'elpais.com': { vies: 'E', pais: 'ES', veiculo: 'El País' },
  'elmundo.es': { vies: 'D', pais: 'ES', veiculo: 'El Mundo' },
  'ukrinform.net': { vies: 'I', pais: 'UA', veiculo: 'Ukrinform' },
  'kyivindependent.com': { vies: 'I', pais: 'UA', veiculo: 'The Kyiv Independent' },
  'iranintl.com': { vies: 'I', pais: 'IR', veiculo: 'Iran International' },
  'tehrantimes.com': { vies: 'D', pais: 'IR', veiculo: 'Tehran Times' },
  'aljazeera.com': { vies: 'I', pais: 'QA', veiculo: 'Al Jazeera' },
  'scmp.com': { vies: 'I', pais: 'HK', veiculo: 'South China Morning Post' },
  'asia.nikkei.com': { vies: 'D', pais: 'JP', veiculo: 'Nikkei Asia' },
};

const EDITORIAL_DESTAQUES = {
  BR: {
    slug: 'orcamento-brasil-fiscal',
    assunto: 'Negociação do Orçamento e regras de emendas parlamentares entre Executivo, Congresso e STF',
    resumo: 'O debate centraliza-se na disputa pelo controle dos gastos públicos: Executivo defende responsabilidade fiscal, Congresso preserva autonomia orçamentária e Judiciário exige controle republicano.',
    consenso: [
      'Executivo e cúpula do Congresso buscam entendimento para adequar o Orçamento ao arcabouço fiscal.',
      'O Supremo Tribunal Federal estabeleceu parâmetros obrigatórios de rastreabilidade e transparência para emendas parlamentares.',
    ],
    materias: [
      {
        titulo: 'Disputa pelo orçamento público testa prioridades de investimento social do governo',
        resumo: 'Análise sobre a captura orçamentária pelo Centrão e os limites impostos a investimentos estruturantes em saúde e educação.',
        enfoque: 'Crítica à captura orçamentária pelo Centrão e à restrição imposta a investimentos estruturantes.',
        veiculo: 'CartaCapital',
        dominio: 'cartacapital.com.br',
        vies: 'E',
        pais: 'BR',
        url: 'https://www.cartacapital.com.br/',
        publicadoEm: '2026-11-28T20:00:00.000Z',
        imagem: null,
      },
      {
        titulo: 'Especialistas alertam que brechas em nova regra de emendas podem enfraquecer transparência',
        resumo: 'Foco técnico na qualidade do gasto público e nas resistências do Congresso em abrir dados de beneficiários finais.',
        enfoque: 'Foco técnico na qualidade do gasto público e nas resistências do Congresso em abrir dados de beneficiários finais.',
        veiculo: 'O Estado de S. Paulo',
        dominio: 'estadao.com.br',
        vies: 'D',
        pais: 'BR',
        url: 'https://www.estadao.com.br/',
        publicadoEm: '2026-11-28T19:45:00.000Z',
        imagem: null,
      },
    ],
  },
  US: {
    slug: 'transicao-eua-tarifas',
    assunto: 'Diretrizes em Washington sobre comércio internacional: impactos e reações globais',
    resumo: 'A cobertura divide-se entre a meta de reindustrialização nos EUA e os temores de inflação e protecionismo comercial no restante do mundo.',
    consenso: [
      'A Casa Branca formalizou a intenção de revisar alíquotas de importação para parceiros comerciais estratégicos.',
      'Mercados cambiais e de commodities registraram volatilidade imediata após os comunicados oficiais sobre barreiras comerciais.',
    ],
    materias: [
      {
        titulo: 'Economistas alertam para risco de pressão inflacionária ao consumidor americano com novas tarifas',
        resumo: 'Analisa o custo potencial sobre famílias americanas e cadeias de varejo diante de sobretaxas generalizadas.',
        enfoque: 'Analisa o custo potencial sobre famílias americanas e cadeias de varejo diante de sobretaxas generalizadas.',
        veiculo: 'The New York Times',
        dominio: 'nytimes.com',
        vies: 'E',
        pais: 'US',
        url: 'https://www.nytimes.com/',
        publicadoEm: '2026-11-28T20:00:00.000Z',
        imagem: null,
      },
      {
        titulo: 'Estratégia tarifária busca alavancar acordos bilaterais e incentivar produção doméstica nos EUA',
        resumo: 'Foca no uso de tarifas como instrumento de negociação estratégica e reação dos mercados industriais.',
        enfoque: 'Foca no uso de tarifas como instrumento de negociação estratégica e reação dos mercados industriais.',
        veiculo: 'The Wall Street Journal',
        dominio: 'wsj.com',
        vies: 'D',
        pais: 'US',
        url: 'https://www.wsj.com/',
        publicadoEm: '2026-11-28T19:45:00.000Z',
        imagem: null,
      },
    ],
  },
  EU: {
    slug: 'guerra-ucrania-europa',
    assunto: 'Segurança europeia, apoio militar e discussões diplomáticas sobre o conflito na Ucrânia',
    resumo: 'Disputa entre a necessidade de deter a expansão russa e a fadiga orçamentária dos governos ocidentais diante de mudanças geopolíticas.',
    consenso: [
      'Países europeus e membros da OTAN debatem novos pacotes de financiamento e defesa para Kiev.',
      'Governo russo mantém ofensiva no leste ucraniano e condiciona qualquer cessar-fogo à neutralidade da Ucrânia.',
    ],
    materias: [
      {
        titulo: 'EUA e aliados recalibram inteligência e envio de equipamentos antes de transições políticas',
        resumo: 'Foca nas decisões estratégicas do Pentágono e aliados europeus para consolidar posições defensivas.',
        enfoque: 'Foca nas decisões estratégicas para consolidar posições defensivas antes de reavaliações políticas.',
        veiculo: 'The New York Times',
        dominio: 'nytimes.com',
        vies: 'E',
        pais: 'US',
        url: 'https://www.nytimes.com/',
        publicadoEm: '2026-11-28T20:00:00.000Z',
        imagem: null,
      },
      {
        titulo: 'Líderes europeus debatem plano emergencial para suprir eventual recuo militar dos EUA',
        resumo: 'Destaca a reunião de cúpula dos chefes de Estado da UE e o aumento do orçamento de defesa comunitário.',
        enfoque: 'Destaca a reunião de cúpula dos chefes de Estado da UE e o aumento do orçamento de defesa comunitário.',
        veiculo: 'BBC News',
        dominio: 'bbc.com',
        vies: 'I',
        pais: 'GB',
        url: 'https://www.bbc.com/news',
        publicadoEm: '2026-11-28T19:45:00.000Z',
        imagem: null,
      },
    ],
  },
  GLOBAL: {
    slug: 'transicao-eua-tarifas',
    assunto: 'Diretrizes em Washington sobre comércio internacional: impactos e reações globais',
    resumo: 'A cobertura global divide-se entre a meta de reindustrialização nos EUA e os temores de inflação e retaliações tarifárias na Europa, Ásia e América Latina.',
    consenso: [
      'A Casa Branca formalizou a intenção de revisar alíquotas de importação para parceiros comerciais estratégicos.',
      'Governos da União Europeia, China e América Latina iniciaram consultas para definir medidas de resposta ou acordos bilaterais.',
    ],
    materias: [
      {
        titulo: 'Economistas alertam para risco de pressão inflacionária ao consumidor americano com novas tarifas',
        resumo: 'Analisa o custo potencial sobre famílias americanas e cadeias de varejo diante de sobretaxas generalizadas.',
        enfoque: 'Analisa o custo potencial sobre famílias americanas e cadeias de varejo diante de sobretaxas generalizadas.',
        veiculo: 'The New York Times',
        dominio: 'nytimes.com',
        vies: 'E',
        pais: 'US',
        url: 'https://www.nytimes.com/',
        publicadoEm: '2026-11-28T20:00:00.000Z',
        imagem: null,
      },
      {
        titulo: 'Estratégia tarifária busca alavancar acordos bilaterais e incentivar produção doméstica nos EUA',
        resumo: 'Foca no uso de tarifas como instrumento de negociação estratégica e reação dos mercados industriais.',
        enfoque: 'Foca no uso de tarifas como instrumento de negociação estratégica e reação dos mercados industriais.',
        veiculo: 'The Wall Street Journal',
        dominio: 'wsj.com',
        vies: 'D',
        pais: 'US',
        url: 'https://www.wsj.com/',
        publicadoEm: '2026-11-28T19:45:00.000Z',
        imagem: null,
      },
    ],
  },
};

let CACHE_DATA_JS_MAPA = null;

function normalizar(str) {
  return String(str == null ? '' : str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizarVies(v) {
  const up = String(v || 'I').toUpperCase().trim();
  if (up === 'E' || up === 'I' || up === 'D') return up;
  return 'I';
}

function extrairDominio(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase().replace(/^www\d*\./, '');
  } catch {
    return '';
  }
}

function urlHttpValida(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch {
    return '';
  }
}

function extrairTokens(texto) {
  const norm = normalizar(texto).replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const out = [];
  for (const w of norm.split(/\s+/)) {
    if (!w || w.length < 3 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

async function carregarAssetLocal(relPath, request, env, asText = false) {
  const cleanPath = String(relPath || '').replace(/^\/+/, '');
  try {
    const baseUrl = request && request.url ? request.url : 'https://www.rodandoomundo.com.br/';
    const assetUrl = new URL('/' + cleanPath, baseUrl);
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const resp = await env.ASSETS.fetch(new Request(assetUrl, { method: 'GET' }));
      if (resp && resp.ok) {
        return asText ? await resp.text() : await resp.json();
      }
    }
  } catch {
    // segue para fallbacks
  }

  try {
    if (request && request.url && !/^https:\/\/(?:www\.)?rodandoomundo\.com\.br/i.test(request.url)) {
      const assetUrl = new URL('/' + cleanPath, request.url);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2000);
      try {
        const resp = await fetch(assetUrl.toString(), { cache: 'no-store', signal: ctrl.signal });
        if (resp && resp.ok) {
          return asText ? await resp.text() : await resp.json();
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // segue para fallback Node ESM
  }

  try {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      const fsMod = await import('node:' + 'fs/promises');
      const pathMod = await import('node:' + 'path');
      const urlMod = await import('node:' + 'url');
      const here = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
      const rootDir = pathMod.resolve(here, '../..');
      const raw = await fsMod.readFile(pathMod.resolve(rootDir, cleanPath), 'utf8');
      return asText ? raw : JSON.parse(raw);
    }
  } catch {
    // sem acesso ao filesystem local
  }
  return null;
}

async function obterMapaVeiculos(request, env) {
  if (CACHE_DATA_JS_MAPA) return CACHE_DATA_JS_MAPA;
  const porDominio = new Map(Object.entries(VIES_MAPA_PADRAO));
  const porNome = new Map();
  for (const info of Object.values(VIES_MAPA_PADRAO)) {
    porNome.set(normalizar(info.veiculo), info);
  }

  try {
    const rawDataJs = await carregarAssetLocal('data/data.js', request, env, true);
    if (rawDataJs && typeof rawDataJs === 'string') {
      const jsonText = rawDataJs
        .replace(/^\s*(?:window\.)?RDM\s*=\s*/, '')
        .replace(/;\s*$/, '')
        .trim();
      const parsed = JSON.parse(jsonText);
      const media = (parsed && parsed.media) || {};
      for (const [paisIso, grupo] of Object.entries(media)) {
        const outlets = (grupo && Array.isArray(grupo.outlets)) ? grupo.outlets : [];
        for (const o of outlets) {
          if (!o || !o.n || !o.u) continue;
          const dom = extrairDominio(o.u);
          const meta = {
            veiculo: String(o.n).trim(),
            vies: normalizarVies(o.b || 'I'),
            pais: String(paisIso || 'BR').toUpperCase(),
          };
          if (dom && !porDominio.has(dom)) porDominio.set(dom, meta);
          const nomeNorm = normalizar(meta.veiculo);
          if (nomeNorm && !porNome.has(nomeNorm)) porNome.set(nomeNorm, meta);
        }
      }
    }
  } catch {
    // usa apenas VIES_MAPA_PADRAO
  }

  CACHE_DATA_JS_MAPA = { porDominio, porNome };
  return CACHE_DATA_JS_MAPA;
}

function resolverMetaVeiculo(veiculoRaw, urlRaw, paisFallback, mapa) {
  const dom = extrairDominio(urlRaw);
  const nome = String(veiculoRaw || '').trim();
  const nomeNorm = normalizar(nome);

  let info = null;
  if (dom && mapa.porDominio.has(dom)) {
    info = mapa.porDominio.get(dom);
  } else if (dom) {
    for (const [kDom, val] of mapa.porDominio.entries()) {
      if (dom === kDom || dom.endsWith('.' + kDom)) {
        info = val;
        break;
      }
    }
  }
  if (!info && nomeNorm) {
    if (mapa.porNome.has(nomeNorm)) {
      info = mapa.porNome.get(nomeNorm);
    } else {
      for (const [kNome, val] of mapa.porNome.entries()) {
        if (kNome.length >= 4 && (nomeNorm.includes(kNome) || kNome.includes(nomeNorm))) {
          info = val;
          break;
        }
      }
    }
  }

  return {
    veiculo: nome || (info && info.veiculo) || dom || 'Veículo Internacional',
    dominio: dom || 'rodandoomundo.com.br',
    vies: normalizarVies((info && info.vies) || 'I'),
    pais: String((info && info.pais) || paisFallback || 'GLOBAL').toUpperCase(),
  };
}

function compatibilidadeEscopo(paisesList, paisAlvo, texto = '', dominio = '') {
  const escopo = String(paisAlvo || 'BR').toUpperCase().trim() || 'BR';
  const lista = Array.isArray(paisesList) ? paisesList.map((p) => String(p || '').toUpperCase().trim()).filter(Boolean) : [];
  const dom = String(dominio || '').toLowerCase();
  const txt = normalizar(texto);

  if (escopo === 'GLOBAL') return 2;

  if (escopo === 'BR') {
    if (lista.includes('BR')) return 4;
    if (dom.endsWith('.br') || dom.includes('globo.com') || dom.includes('uol.com.br')) return 3;
    if (/\b(brasil|lula|stf|copom|selic|petrobras|fazenda|bahia|amazonas|para)\b/.test(txt)) return 2;
    return 0;
  }

  if (escopo === 'US') {
    if (lista.includes('US')) return 4;
    if (['nytimes.com', 'wsj.com', 'foxnews.com', 'apnews.com', 'nypost.com', 'washingtonpost.com'].some((d) => dom.includes(d))) return 3;
    if (/\b(eua|estados unidos|trump|casa branca|federal reserve|wall street|washington)\b/.test(txt)) return 2;
    return 0;
  }

  if (escopo === 'EU') {
    if (lista.some((p) => EU_COUNTRIES.has(p))) return 4;
    if (/\.(fr|de|es|it|pt|uk|eu|ua|pl|nl)$/.test(dom) || ['bbc.com', 'theguardian.com', 'dw.com', 'ukrinform.net', 'kyivindependent.com'].some((d) => dom.includes(d))) return 3;
    if (/\b(europa|uniao europeia|ucrania|kherson|crimeia|espanha|alemanha|franca|reino unido|bce|otan)\b/.test(txt)) return 2;
    return 0;
  }

  if (lista.includes(escopo)) return 4;
  return 1;
}

function normalizarCardFeed(raw, mapa, defaultPais = 'GLOBAL') {
  if (!raw || typeof raw !== 'object') return null;
  const url = urlHttpValida(raw.fonte_url || raw.url || raw.urlMateriaOriginal || '');
  const titulo = String(raw.titulo || raw.titulo_pt || '').trim();
  const veiculoRaw = String(raw.fonte_nome || raw.fonte || raw.canal || '').trim();
  if (!url || !titulo || !veiculoRaw) return null;

  const meta = resolverMetaVeiculo(veiculoRaw, url, (Array.isArray(raw.paises_envolvidos) && raw.paises_envolvidos[0]) || raw.codigoPais || defaultPais, mapa);
  const publicadoEm = parseTimestampIso(raw.data_publicacao || raw.publicadoEm || raw.updated_at || '') || new Date().toISOString();
  const resumo = String(raw.resumo || raw.resumoCurto || '').trim() || titulo;
  const enfoque = String(raw.analise || raw.enfoque || '').trim() || resumo;
  const img = urlHttpValida(raw.imagem_url || raw.thumbnail || raw.image || raw.imagem || '') || null;

  return {
    titulo,
    resumo,
    enfoque,
    veiculo: meta.veiculo,
    dominio: meta.dominio,
    vies: meta.vies,
    pais: meta.pais,
    url,
    publicadoEm,
    imagem: img,
    _isVideo: Boolean(raw.formato === 'video' || raw.origem_video || /youtube\.com|youtu\.be/i.test(url)),
    _paises: Array.isArray(raw.paises_envolvidos) ? raw.paises_envolvidos : (raw.codigoPais ? [raw.codigoPais] : []),
    _urgencia: Number(raw.urgencia_score || 70),
  };
}

function selecionarParComContraste(candidatos) {
  if (!Array.isArray(candidatos) || candidatos.length < 2) return null;

  // Prioriza matérias escritas em vez de vídeos quando houver alternativas equivalentes
  const ordenados = [...candidatos].sort((a, b) => {
    if (Boolean(a._isVideo) !== Boolean(b._isVideo)) return a._isVideo ? 1 : -1;
    const scoreDiff = (b._matchScore || 0) - (a._matchScore || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return Date.parse(b.publicadoEm || '') - Date.parse(a.publicadoEm || '');
  });

  let melhorPar = null;
  let melhorPontuacao = -1;

  for (let i = 0; i < ordenados.length; i++) {
    for (let j = i + 1; j < ordenados.length; j++) {
      const a = ordenados[i];
      const b = ordenados[j];
      const va = normalizar(a.veiculo);
      const vb = normalizar(b.veiculo);
      if (!va || !vb || va === vb) continue;
      if (a.url === b.url) continue;

      let pts = (a._matchScore || 10) + (b._matchScore || 10);
      if (!a._isVideo && !b._isVideo) pts += 40;
      // Contraste editorial: E vs D vale mais que I vs E/D, que vale mais que mesmo viés
      if ((a.vies === 'E' && b.vies === 'D') || (a.vies === 'D' && b.vies === 'E')) pts += 30;
      else if (a.vies !== b.vies) pts += 18;

      if (pts > melhorPontuacao) {
        melhorPontuacao = pts;
        melhorPar = [a, b];
      }
    }
  }
  return melhorPar;
}

function limparMateriaPublica(m) {
  return {
    titulo: String(m.titulo || '').trim(),
    resumo: String(m.resumo || m.titulo || '').trim(),
    enfoque: String(m.enfoque || m.resumo || m.titulo || '').trim(),
    veiculo: String(m.veiculo || '').trim(),
    dominio: String(m.dominio || extrairDominio(m.url) || 'rodandoomundo.com.br'),
    vies: normalizarVies(m.vies),
    pais: String(m.pais || 'GLOBAL').toUpperCase(),
    url: urlHttpValida(m.url) || 'https://www.rodandoomundo.com.br/',
    publicadoEm: parseTimestampIso(m.publicadoEm) || new Date().toISOString(),
    imagem: m.imagem ? (urlHttpValida(m.imagem) || null) : null,
  };
}

function extrairConsenso(tema, par) {
  const pontos = [];
  if (tema) {
    const p1 = String(tema.gatilho_vitrine || tema.resumo_pulso || '').trim();
    const p2 = String(tema.sintese_nerd || tema.impacto_pratico || '').trim();
    if (p1 && p1.length >= 16) pontos.push(p1);
    if (p2 && p2.length >= 16 && p2 !== p1) pontos.push(p2);
  }
  if (pontos.length < 2 && Array.isArray(par) && par.length === 2) {
    for (const m of par) {
      if (pontos.length >= 2) break;
      const frase = `${m.veiculo}: ${m.titulo}`;
      if (!pontos.includes(frase)) pontos.push(frase);
    }
  }
  return pontos.slice(0, 3);
}

export async function handleCompararDestaque(request, env = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const headers = newsResponseHeaders({ isRefresh: true, isFallback: true, corsHeaders: CORS_HEADERS });
  const reqUrl = new URL(request.url);
  const paisReq = String(reqUrl.searchParams.get('pais') || 'BR').toUpperCase().trim() || 'BR';
  const escopo = ['BR', 'US', 'EU', 'GLOBAL'].includes(paisReq) ? paisReq : paisReq;

  try {
    const [vitrineSnap, feedRaw, xRaw, mapa] = await Promise.all([
      carregarAssetLocal('data/vitrine_ia.json', request, env, false),
      carregarAssetLocal('data/feed_output.json', request, env, false),
      carregarAssetLocal('data/noticias_x.json', request, env, false),
      obterMapaVeiculos(request, env),
    ]);

    const atualizadoEm =
      parseTimestampIso((vitrineSnap && vitrineSnap.updatedAt) || '') ||
      new Date().toISOString();

    const poolCards = [];
    if (Array.isArray(feedRaw)) {
      for (const card of feedRaw) {
        const normCard = normalizarCardFeed(card, mapa, 'GLOBAL');
        if (normCard) poolCards.push(normCard);
      }
    }
    if (xRaw && Array.isArray(xRaw.items)) {
      for (const it of xRaw.items) {
        const normCard = normalizarCardFeed(it, mapa, it.codigoPais || 'BR');
        if (normCard) poolCards.push(normCard);
      }
    }

    const temas = [
      ...((vitrineSnap && Array.isArray(vitrineSnap.temas_ativos)) ? vitrineSnap.temas_ativos : []),
      ...((vitrineSnap && Array.isArray(vitrineSnap.noticias_quentes)) ? vitrineSnap.noticias_quentes : []),
    ].filter((t) => t && typeof t === 'object' && (t.titulo_tema || t.titulo_curto));

    // Ordena temas compatíveis com o escopo solicitado primeiro, depois por urgência/relevância
    const temasOrdenados = [...temas]
      .map((t) => {
        const tituloTema = String(t.titulo_tema || t.titulo_curto || '').trim();
        const kws = Array.isArray(t.palavras_chave_busca)
          ? t.palavras_chave_busca
          : (Array.isArray(t.palavras_chave) ? t.palavras_chave : []);
        const compat = compatibilidadeEscopo(t.paises_envolvidos, escopo, `${tituloTema} ${kws.join(' ')}`, '');
        const scoreBase = Number(t.urgencia_score || 0) * 0.6 + Number(t.relevancia_score || 0) * 0.4;
        return { tema: t, tituloTema, kws, compat, scoreBase };
      })
      .filter((x) => escopo === 'GLOBAL' || x.compat >= 2)
      .sort((a, b) => {
        if (b.compat !== a.compat) return b.compat - a.compat;
        return b.scoreBase - a.scoreBase;
      });

    // ESTÁGIO 1 — vitrine_feed (cruzamento vitrine_ia.json + feed_output.json / noticias_x.json)
    for (const item of temasOrdenados) {
      const { tema, tituloTema, kws } = item;
      const tokensTema = extrairTokens(`${tituloTema} ${kws.join(' ')}`);
      const urlsTema = new Set(
        (Array.isArray(tema.fontes_urls) ? tema.fontes_urls : [])
          .map((u) => String(u || '').trim().toLowerCase())
          .filter(Boolean)
      );

      const candidatos = [];
      for (const card of poolCards) {
        const cardUrlLower = card.url.toLowerCase();
        const textoCard = `${card.titulo} ${card.resumo}`;
        const tokensCard = new Set(extrairTokens(textoCard));
        let hits = 0;
        for (const tk of tokensTema) {
          if (tokensCard.has(tk)) hits++;
        }
        const matchUrl = urlsTema.has(cardUrlLower);
        if (matchUrl || hits >= 2) {
          candidatos.push({
            ...card,
            _matchScore: (matchUrl ? 100 : 0) + hits * 18 + (card._urgencia || 70) * 0.1,
          });
        }
      }

      const par = selecionarParComContraste(candidatos);
      if (par) {
        const resumoTema = String(tema.gatilho_vitrine || tema.resumo_pulso || tema.sintese_nerd || '').trim() || par[0].resumo;
        return json({
          ok: true,
          assunto: tituloTema,
          slug: String(tema.slug || 'destaque-curado'),
          resumo: resumoTema,
          consenso: extrairConsenso(tema, par),
          fonte: 'vitrine_feed',
          atualizadoEm,
          materias: par.map(limparMateriaPublica),
        }, 200, headers);
      }
    }

    // ESTÁGIO 2 — feed_output (agrupamento por sobreposição de tokens entre cards recentes compatíveis com o escopo)
    const cardsEscopo = poolCards.filter((c) => {
      const comp = compatibilidadeEscopo(c._paises, escopo, `${c.titulo} ${c.resumo}`, c.dominio);
      return escopo === 'GLOBAL' ? true : comp >= 2;
    });

    let melhorGrupoFeed = null;
    let melhorScoreFeed = -1;
    for (let i = 0; i < cardsEscopo.length; i++) {
      const a = cardsEscopo[i];
      const toksA = new Set(extrairTokens(`${a.titulo} ${a.resumo}`));
      if (toksA.size < 3) continue;
      for (let j = i + 1; j < cardsEscopo.length; j++) {
        const b = cardsEscopo[j];
        if (normalizar(a.veiculo) === normalizar(b.veiculo)) continue;
        const toksB = new Set(extrairTokens(`${b.titulo} ${b.resumo}`));
        const comuns = [...toksA].filter((t) => toksB.has(t));
        if (comuns.length >= 3) {
          let pts = comuns.length * 20;
          if (!a._isVideo && !b._isVideo) pts += 40;
          if ((a.vies === 'E' && b.vies === 'D') || (a.vies === 'D' && b.vies === 'E')) pts += 25;
          else if (a.vies !== b.vies) pts += 12;
          if (pts > melhorScoreFeed) {
            melhorScoreFeed = pts;
            melhorGrupoFeed = { par: [a, b], comuns };
          }
        }
      }
    }

    if (melhorGrupoFeed) {
      const [m1, m2] = melhorGrupoFeed.par;
      const slugGerado = melhorGrupoFeed.comuns.slice(0, 4).join('-') || 'comparacao-feed';
      return json({
        ok: true,
        assunto: m1.titulo,
        slug: slugGerado,
        resumo: m1.resumo,
        consenso: extrairConsenso(null, [m1, m2]),
        fonte: 'feed_output',
        atualizadoEm,
        materias: [limparMateriaPublica(m1), limparMateriaPublica(m2)],
      }, 200, headers);
    }

    // ESTÁGIO 3 — vitrine_ia (item multi-fonte com fontes_urls.length >= 2 e veiculos_origem.length >= 2)
    for (const item of temasOrdenados) {
      const { tema, tituloTema } = item;
      const urls = Array.isArray(tema.fontes_urls) ? tema.fontes_urls.map(urlHttpValida).filter(Boolean) : [];
      const veiculos = Array.isArray(tema.veiculos_origem) ? tema.veiculos_origem.map((v) => String(v || '').trim()).filter(Boolean) : [];
      if (urls.length >= 2 && veiculos.length >= 2 && normalizar(veiculos[0]) !== normalizar(veiculos[1])) {
        const pDef = (Array.isArray(tema.paises_envolvidos) && tema.paises_envolvidos[0]) || escopo;
        const meta1 = resolverMetaVeiculo(veiculos[0], urls[0], pDef, mapa);
        const meta2 = resolverMetaVeiculo(veiculos[1], urls[1], pDef, mapa);
        const pubIso = parseTimestampIso(tema.data_publicacao || tema.updated_at || '') || atualizadoEm;
        const resumoBase = String(tema.gatilho_vitrine || tema.resumo_pulso || tituloTema).trim();
        const sinteseBase = String(tema.sintese_nerd || tema.impacto_pratico || resumoBase).trim();

        const par = [
          {
            titulo: tituloTema,
            resumo: resumoBase,
            enfoque: sinteseBase,
            veiculo: meta1.veiculo,
            dominio: meta1.dominio,
            vies: meta1.vies,
            pais: meta1.pais,
            url: urls[0],
            publicadoEm: pubIso,
            imagem: null,
          },
          {
            titulo: `${tituloTema} — cobertura de ${meta2.veiculo}`,
            resumo: sinteseBase,
            enfoque: resumoBase,
            veiculo: meta2.veiculo,
            dominio: meta2.dominio,
            vies: meta2.vies,
            pais: meta2.pais,
            url: urls[1],
            publicadoEm: pubIso,
            imagem: null,
          },
        ];

        return json({
          ok: true,
          assunto: tituloTema,
          slug: String(tema.slug || 'vitrine-curada'),
          resumo: resumoBase,
          consenso: extrairConsenso(tema, par),
          fonte: 'vitrine_ia',
          atualizadoEm,
          materias: par.map(limparMateriaPublica),
        }, 200, headers);
      }
    }

    // ESTÁGIO 4 — editorial (fallback curado offline inquebrável)
    const fallbackEd = EDITORIAL_DESTAQUES[escopo] || EDITORIAL_DESTAQUES.GLOBAL;
    return json({
      ok: true,
      assunto: fallbackEd.assunto,
      slug: fallbackEd.slug,
      resumo: fallbackEd.resumo,
      consenso: fallbackEd.consenso,
      fonte: 'editorial',
      atualizadoEm,
      materias: fallbackEd.materias.map(limparMateriaPublica),
    }, 200, headers);
  } catch {
    const fallbackEd = EDITORIAL_DESTAQUES[escopo] || EDITORIAL_DESTAQUES.GLOBAL;
    return json({
      ok: true,
      assunto: fallbackEd.assunto,
      slug: fallbackEd.slug,
      resumo: fallbackEd.resumo,
      consenso: fallbackEd.consenso,
      fonte: 'editorial',
      atualizadoEm: new Date().toISOString(),
      materias: fallbackEd.materias.map(limparMateriaPublica),
    }, 200, headers);
  }
}

export async function onRequestGet(context) {
  return handleCompararDestaque(context.request, context.env || {});
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
