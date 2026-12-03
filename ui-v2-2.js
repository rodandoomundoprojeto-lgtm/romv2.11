/* ==========================================================================
   RODANDO O MUNDO — UI V2.2 CONTROLLER (Dark HUD Geopolítico — Produção)
   1. Tema Dark HUD inicial por padrão (respeitando rom_theme salvo pelo usuário)
   2. Relógio Tático em Tempo Real (#v22-edition-date)
   3. Recolhimento da Barra de Telemetria ao Rolar (#main-header.is-scrolled)
   4. MutationObserver em #dossies-rotativos-grid para injetar Tarja Branca HUD
   5. Sala de Situação: Breaking News Ticker ao Vivo (#rom-breaking-ticker)
   6. Vitrine de Shorts & Stories Geopolíticos (#rom-shorts-section)
   7. Teleporte Global 🎲 (#btn-teleporte-global)
   8. Hover Card Enriquecido no Mapa (#rom-map-hover-card)
   ========================================================================== */
(function () {
  'use strict';

  var feedCache = null;
  var youtubeCache = null;
  var LAST_INVALIDATION_TS = null;

  function lerInvalidacaoTs() {
    try {
      var v = localStorage.getItem('rom_pilulas_shorts_invalidate_ts');
      return v ? parseInt(v, 10) : 0;
    } catch (e) {
      return 0;
    }
  }

  function verificarInvalidacaoPilulasShorts() {
    var ts = lerInvalidacaoTs();
    if (ts && ts !== LAST_INVALIDATION_TS) {
      LAST_INVALIDATION_TS = ts;
      initShortsCarousel();
    }
  }

  function enforceDarkHudDefault() {
    try {
      var savedTheme = localStorage.getItem('rom_theme');
      var targetTheme = (savedTheme === 'light' || savedTheme === 'dark') ? savedTheme : 'dark';
      document.documentElement.setAttribute('data-theme', targetTheme);
    } catch (e) {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  }

  function updateHudClock() {
    var el = document.getElementById('v22-edition-date');
    if (!el) return;
    try {
      var now = new Date();
      var datePart = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      }).format(now).replace(/\./g, '').toUpperCase();

      var timePart = new Intl.DateTimeFormat('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).format(now);

      el.textContent = datePart + ' · ' + timePart + ' BRT · PULSO ATIVO';
    } catch (e) {
      el.textContent = 'RADAR 24H · PULSO ATIVO';
    }
  }

  function initTelemetryScroll() {
    /* A barra .hud-telemetry-bar agora fica fora do header sticky e rola
       naturalmente com a página, evitando alteração de altura e trepidação. */
    var header = document.getElementById('main-header');
    if (header) header.classList.remove('is-scrolled');
  }

  function decorateDossieCards() {
    var grid = document.getElementById('dossies-rotativos-grid');
    if (!grid) return;

    var cards = grid.querySelectorAll('.dossie-card, .hub-card, article, a');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (card.querySelector('.v22-card-hud-tag')) continue;

      var titleEl = card.querySelector('h3, h2, .hub-card-title, .dossie-card-title');
      if (!titleEl) continue;

      var titleText = (titleEl.textContent || '').toLowerCase();
      var label = 'DOSSIÊ PERMANENTE • 31+ VEÍCULOS';
      var variant = '';

      if (titleText.indexOf('ucr') !== -1 || titleText.indexOf('guerra') !== -1 || titleText.indexOf('conflito') !== -1) {
        label = 'FRENTE DE CONFLITO • MONITORAMENTO 24H ⚠️';
        variant = '';
      } else if (titleText.indexOf('econom') !== -1 || titleText.indexOf('mercado') !== -1 || titleText.indexOf('tarifa') !== -1) {
        label = 'PULSO DE MERCADO • IMPACTO GLOBAL 📈';
        variant = ' is-emerald';
      } else if (titleText.indexOf('elei') !== -1 || titleText.indexOf('pol') !== -1) {
        label = 'RADAR ELEITORAL • ESPECTRO E / I / D ⚖️';
        variant = ' is-cyan';
      }

      var strip = document.createElement('div');
      strip.className = 'v22-impact-strip v22-card-hud-tag' + variant;
      strip.textContent = label;

      if (titleEl.parentNode) {
        titleEl.parentNode.insertBefore(strip, titleEl.nextSibling);
      }
    }
  }

  function initDossieObserver() {
    var grid = document.getElementById('dossies-rotativos-grid');
    if (!grid || typeof MutationObserver === 'undefined') return;

    decorateDossieCards();
    var observer = new MutationObserver(function () {
      decorateDossieCards();
    });
    observer.observe(grid, { childList: true, subtree: true });
  }

  /* --------------------------------------------------------------------------
     5. BREAKING NEWS TICKER AO VIVO
     -------------------------------------------------------------------------- */
  function formatRelativeTime(dateStr) {
    if (!dateStr) return 'agora';
    try {
      var diff = Math.floor((new Date() - new Date(dateStr)) / 60000);
      if (isNaN(diff) || diff < 1) return 'agora há pouco';
      if (diff < 60) return 'há ' + diff + ' min';
      var hours = Math.floor(diff / 60);
      if (hours < 24) return 'há ' + hours + 'h';
      return 'hoje';
    } catch (e) {
      return 'recente';
    }
  }

  function escHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initBreakingNewsTicker() {
    var track = document.getElementById('rom-ticker-track');
    if (!track) return;

    var internalHighlights = [
      { titulo: 'Monitoramento contínuo de 235 países e territórios em tempo real.', fonte: 'RoM Radar', pais: 'BR', url: '/radar' },
      { titulo: 'Cobertura comparada de veículos de esquerda, centro e direita.', fonte: 'Atlas Global', pais: 'US', url: '/radar#curadoria' },
      { titulo: 'Novos dossiês ao vivo disponíveis na aba Dossiês Permanentes.', fonte: 'Redação RoM', pais: 'FR', url: '/dossies' }
    ];

    fetch('/data/feed_output.json')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var items = [];
        if (Array.isArray(data)) {
          items = data;
        } else if (data && Array.isArray(data.items)) {
          items = data.items;
        } else if (data && Array.isArray(data.noticias)) {
          items = data.noticias;
        } else if (data && typeof data === 'object') {
          // Extrai notícias de possíveis grupos de países
          Object.keys(data).forEach(function (k) {
            if (Array.isArray(data[k])) {
              items = items.concat(data[k]);
            }
          });
        }

        if (!items || !items.length) {
          items = internalHighlights;
        } else {
          items = items.slice(0, 15).concat([internalHighlights[2]]);
        }

        feedCache = items;
        renderTickerItems(items);
      })
      .catch(function () {
        renderTickerItems([
          { titulo: 'Radar geopolítico do Rodando o Mundo monitorando 235 países e territórios.', fonte: 'RoM', pais: 'BR', url: '/radar' },
          { titulo: 'Acesse os dossiês ao vivo para comparar frentes de cobertura internacional.', fonte: 'RoM', pais: 'US', url: '/dossies' }
        ]);
      });
  }

  function renderTickerItems(items) {
    var track = document.getElementById('rom-ticker-track');
    if (!track) return;

    var html = '';
    items.forEach(function (item) {
      var iso = (item.pais || item.pais_iso || item.country || 'BR').toLowerCase();
      var flagUrl = 'https://flagcdn.com/w40/' + encodeURIComponent(iso) + '.png';
      var title = item.titulo || item.title || 'Manchete em tempo real';
      var source = item.fonte_nome || item.fonte || item.source || item.veiculo || 'Atlas';
      var time = formatRelativeTime(item.data || item.data_publicacao || item.pubDate);
      var rawLink = item.spa_url || item.rota || item.url || item.link || '';
      var isInternal = rawLink.charAt(0) === '/';
      // Notícias do feed do Radar apontam diretamente para o item específico em /radar
      if (!isInternal) {
        rawLink = '/radar?item=' + encodeURIComponent(title);
      }

      html += '<a class="rom-ticker-item" href="' + escHtml(rawLink) + '" data-spa-link data-pais="' + escHtml(iso.toUpperCase()) + '">';
      html += '<img class="rom-ticker-flag" src="' + escHtml(flagUrl) + '" alt="" loading="lazy" width="18" height="12">';
      html += '<span class="rom-ticker-source">' + escHtml(source) + '</span>';
      html += '<span>' + escHtml(title) + '</span>';
      html += '<span class="rom-ticker-time">' + escHtml(time) + '</span>';
      html += '<span class="rom-ticker-sep" aria-hidden="true">•</span>';
      html += '</a>';
    });

    // Duplica o conteúdo para scroll infinito fluido contínuo
    track.innerHTML = html + html;
  }

  /* --------------------------------------------------------------------------
     6. VITRINE DE SHORTS & STORIES GEOPOLÍTICOS
     -------------------------------------------------------------------------- */
  var SHORTS_PT_CACHE_KEY = 'rom_shorts_pt_cache_v1';

  function loadShortsPtCache() {
    try {
      var raw = localStorage.getItem(SHORTS_PT_CACHE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {};
  }

  function saveShortsPtCache(cache) {
    try {
      localStorage.setItem(SHORTS_PT_CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
  }

  function parecePortuguesShorts(texto) {
    if (!texto || typeof texto !== 'string') return true;
    var t = texto.trim();
    if (!t) return true;
    if (/\b(the|with|from|into|entering|join|my|giveaway|why|how|what|when|where|who|inside|world|ancient|home|family|members|trillion|dollar|rebuild|fixing|broken|crushing|build|new|context|critical|big|three|america|american|china's|trump's|trump’s)\b/i.test(t)) {
      return false;
    }
    if (/[ãõçêôàáéíóúâ]/i.test(t) || /\b(não|são|está|estão|após|contra|sobre|entre|para|pelo|pela|dos|das|uma|mais|com|como|por|que|no|na|nos|nas|do|da|ao|aos|às|brasil|mundo|guerra|economia|política|governo|presidente|ministro)\b/i.test(t)) {
      return true;
    }
    return false;
  }

  function traduzirTextoFallbackGtx(texto) {
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=pt&dt=t&q=' + encodeURIComponent(texto);
    return fetch(url)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (Array.isArray(data) && Array.isArray(data[0])) {
          var partes = [];
          for (var i = 0; i < data[0].length; i++) {
            if (data[0][i] && data[0][i][0]) {
              partes.push(data[0][i][0]);
            }
          }
          var joined = partes.join('').trim();
          if (joined) return joined;
        }
        return texto;
      })
      .catch(function () {
        return texto;
      });
  }

  function garantirTitulosShortsEmPortugues(items, onUpdated) {
    if (!Array.isArray(items) || !items.length) return;

    var cache = loadShortsPtCache();
    var pendentes = {};
    var pendentesMap = {};
    var temPendentes = false;

    items.forEach(function (item, idx) {
      if (!item) return;
      if (item.titulo_pt) {
        item.titulo = item.titulo_pt;
        return;
      }
      var original = String(item.titulo || '').trim();
      if (!original) return;

      if (!parecePortuguesShorts(original)) {
        if (cache[original]) {
          item.titulo = cache[original];
          item.titulo_pt = cache[original];
        } else {
          var key = 's' + idx;
          pendentes[key] = original;
          pendentesMap[key] = { item: item, original: original };
          temPendentes = true;
        }
      }
    });

    if (!temPendentes) return;

    function aplicarTraducoes(resultados) {
      var mudou = false;
      Object.keys(pendentesMap).forEach(function (key) {
        var entry = pendentesMap[key];
        var traduzido = resultados && resultados[key] ? String(resultados[key]).trim() : '';
        if (traduzido && traduzido !== entry.original) {
          entry.item.titulo = traduzido;
          entry.item.titulo_pt = traduzido;
          cache[entry.original] = traduzido;
          mudou = true;
        }
      });
      if (mudou) {
        saveShortsPtCache(cache);
        if (typeof onUpdated === 'function') {
          onUpdated(items);
        }
      }
    }

    function executarFallbackGtx(chavesRestantes) {
      var promessas = chavesRestantes.map(function (key) {
        var entry = pendentesMap[key];
        return traduzirTextoFallbackGtx(entry.original).then(function (trad) {
          var obj = {};
          obj[key] = trad;
          return obj;
        });
      });
      Promise.all(promessas).then(function (lista) {
        var combinado = {};
        lista.forEach(function (o) {
          Object.keys(o).forEach(function (k) { combinado[k] = o[k]; });
        });
        aplicarTraducoes(combinado);
      });
    }

    fetch('/api/traduzir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: 'pt', itens: pendentes })
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var traducoes = (data && (data.itens || data.traducoes || data)) || {};
        var faltantes = [];
        Object.keys(pendentesMap).forEach(function (key) {
          var val = traducoes[key];
          if (!val || val === pendentesMap[key].original || !parecePortuguesShorts(val)) {
            faltantes.push(key);
          }
        });
        aplicarTraducoes(traducoes);
        if (faltantes.length) {
          executarFallbackGtx(faltantes);
        }
      })
      .catch(function () {
        executarFallbackGtx(Object.keys(pendentesMap));
      });
  }

  function syncShortsVisibility() {
    var section = document.getElementById('rom-shorts-section');
    if (!section) return;
    if (section.dataset.hasItems !== '1') {
      section.hidden = true;
      return;
    }
    var editorialWrap = document.getElementById('editorial-home-wrap');
    var radarView = document.getElementById('radar-editorial-view');
    var isRadarActive = !!(editorialWrap && !editorialWrap.hidden && radarView && !radarView.hidden);
    section.hidden = !isRadarActive;
  }

  function observeRadarForShorts() {
    var editorialWrap = document.getElementById('editorial-home-wrap');
    var radarView = document.getElementById('radar-editorial-view');
    if (typeof MutationObserver !== 'function') return;

    var observer = new MutationObserver(syncShortsVisibility);
    if (editorialWrap) {
      observer.observe(editorialWrap, { attributes: true, attributeFilter: ['hidden'] });
    }
    if (radarView) {
      observer.observe(radarView, { attributes: true, attributeFilter: ['hidden'] });
    }
  }

  function renderPilulasFaixa(data) {
    var showcase = document.getElementById('v22-shorts-showcase');
    if (!showcase) return;

    var cfg = (data && data.config) || {};
    if (cfg.faixa_pulso_ativa === false) {
      showcase.hidden = true;
      showcase.style.display = 'none';
      return;
    }

    showcase.hidden = false;
    showcase.style.display = '';

    if (cfg.label_faixa_pulso) {
      var labelSpans = showcase.querySelectorAll('.v22-shorts-showcase-label span:not(.hud-radar-dot)');
      if (labelSpans && labelSpans.length) {
        labelSpans[labelSpans.length - 1].textContent = cfg.label_faixa_pulso;
      }
    }

    var rawList = (data && Array.isArray(data.pilulas_faixa)) ? data.pilulas_faixa : null;
    if (!rawList) return;

    var ativas = rawList
      .filter(function (p) { return p && p.ativo !== false && String(p.texto || '').trim(); })
      .slice()
      .sort(function (a, b) {
        return (Number(a.ordem) || 999) - (Number(b.ordem) || 999);
      });

    var tagsList = showcase.querySelector('.v22-shorts-tags-list');
    if (!tagsList) return;

    if (!ativas.length) {
      showcase.hidden = true;
      showcase.style.display = 'none';
      return;
    }

    var html = '';
    ativas.forEach(function (p) {
      var href = String(p.href || '/radar').trim() || '/radar';
      var isInternal = href.charAt(0) === '/';
      var estilo = String(p.estilo || 'default').toLowerCase();
      var extraClass = estilo === 'emerald' ? ' is-emerald' : (estilo === 'cyan' ? ' is-cyan' : '');
      var linkAttrs = isInternal
        ? 'href="' + escHtml(href) + '" data-spa-link'
        : 'href="' + escHtml(href) + '" target="_blank" rel="noopener noreferrer"';
      var iconHtml = '';
      if (p.icone && String(p.icone).trim()) {
        iconHtml = '<img src="' + escHtml(String(p.icone).trim()) + '" alt="" aria-hidden="true" class="rom-icon rom-icon--sm" decoding="async"> ';
      }
      html += '<a ' + linkAttrs + ' class="v22-impact-strip' + extraClass + '">' + iconHtml + escHtml(p.texto) + '</a>';
    });

    tagsList.innerHTML = html;
  }

  function applyShortsVitrineHeader(cfg) {
    var section = document.getElementById('rom-shorts-section');
    if (!section || !cfg) return;
    var titleEl = section.querySelector('.rom-shorts-title-group h3');
    var subEl = section.querySelector('.rom-shorts-title-group .rom-shorts-sub');
    if (titleEl && cfg.titulo_vitrine) {
      titleEl.textContent = cfg.titulo_vitrine;
    }
    if (subEl && cfg.subtitulo_vitrine) {
      subEl.textContent = cfg.subtitulo_vitrine;
    }
  }

  function fetchPilulasShortsConfig(forceRefresh) {
    var ts = Date.now();
    var endpoints = forceRefresh
      ? [
          '/v2/pilulas-shorts?_t=' + ts,
          '/api/pilulas-shorts?_t=' + ts + '&refresh=1',
          '/data/pilulas_shorts.json?_t=' + ts
        ]
      : [
          '/api/pilulas-shorts',
          '/data/pilulas_shorts.json'
        ];
    var fetchOpts = forceRefresh ? { cache: 'no-store' } : {};

    function tryNext(idx) {
      if (idx >= endpoints.length) {
        return Promise.resolve(null);
      }
      return fetch(endpoints[idx], fetchOpts)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data && (Array.isArray(data.shorts) || Array.isArray(data.pilulas_faixa) || data.config)) {
            return data;
          }
          throw new Error('Formato inválido');
        })
        .catch(function () {
          return tryNext(idx + 1);
        });
    }

    return tryNext(0);
  }

  function diversificarShortsPorCanal(items, maxItems) {
    var lista = Array.isArray(items) ? items : [];
    var unicos = [];
    var sobras = [];
    var canaisVistos = new Set();

    lista.forEach(function (item) {
      if (!item) return;
      var canalNorm = String(item.canal || item.fonte_nome || '').trim().toLowerCase();
      if (canalNorm && canaisVistos.has(canalNorm)) {
        sobras.push(item);
        return;
      }
      if (canalNorm) canaisVistos.add(canalNorm);
      if (!maxItems || unicos.length < maxItems) {
        unicos.push(item);
      }
    });

    var alvoMin = maxItems || 6;
    if (unicos.length < alvoMin && sobras.length > 0) {
      for (var i = 0; i < sobras.length && unicos.length < alvoMin; i++) {
        unicos.push(sobras[i]);
      }
    }
    return unicos;
  }

  function carregarFallbackYoutubeShorts(section) {
    return fetch('/data/noticias_youtube.json')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var items = (data && Array.isArray(data.items)) ? data.items : [];
        if (!items.length) {
          if (section) {
            section.dataset.hasItems = '0';
            section.hidden = true;
          }
          return;
        }

        youtubeCache = items;
        if (section) section.dataset.hasItems = '1';
        var topItems = diversificarShortsPorCanal(items, 10);
        garantirTitulosShortsEmPortugues(topItems, function (traduzidos) {
          renderShortsItems(traduzidos);
        });
        renderShortsItems(topItems);
        setupShortsCarouselControls();
        syncShortsVisibility();
      })
      .catch(function () {
        if (section) {
          section.dataset.hasItems = '0';
          section.hidden = true;
        }
      });
  }

  function initShortsCarousel() {
    var section = document.getElementById('rom-shorts-section');
    var track = document.getElementById('rom-shorts-track');
    if (!track) return;

    observeRadarForShorts();
    syncShortsVisibility();

    fetchPilulasShortsConfig()
      .then(function (psData) {
        if (psData) {
          try {
            localStorage.setItem('rom_pilulas_shorts_cache', JSON.stringify(psData));
          } catch (e) {}

          renderPilulasFaixa(psData);
          var cfg = psData.config || {};
          applyShortsVitrineHeader(cfg);

          if (cfg.vitrine_ativa === false) {
            if (section) {
              section.dataset.hasItems = '0';
              section.hidden = true;
            }
            return;
          }

          var rawShorts = Array.isArray(psData.shorts) ? psData.shorts : [];
          var sortedShorts = rawShorts
            .filter(function (s) { return s && s.ativo !== false && (s.url || s.video_id); })
            .slice()
            .sort(function (a, b) {
              var da = a.destaque ? 1 : 0;
              var db = b.destaque ? 1 : 0;
              if (db !== da) return db - da;
              return (Number(a.ordem) || 999) - (Number(b.ordem) || 999);
            });
          var activeShorts = diversificarShortsPorCanal(sortedShorts);

          if (activeShorts.length > 0) {
            youtubeCache = activeShorts;
            if (section) section.dataset.hasItems = '1';
            garantirTitulosShortsEmPortugues(activeShorts, function (traduzidos) {
              renderShortsItems(traduzidos);
            });
            renderShortsItems(activeShorts);
            setupShortsCarouselControls();
            syncShortsVisibility();

            // Se houver menos de 8 itens e fallback ativo, complementa com vídeos recentes de canais ainda não exibidos
            if (activeShorts.length < 8 && cfg.usar_fallback_youtube !== false) {
              fetch('/data/noticias_youtube.json')
                .then(function (res) { return res.json(); })
                .then(function (ytData) {
                  var extras = (ytData && Array.isArray(ytData.items)) ? ytData.items : [];
                  var vidsExistentes = new Set(activeShorts.map(function (s) { return s.video_id; }));
                  var canaisExistentes = new Set(
                    activeShorts
                      .map(function (s) { return String(s.canal || s.fonte_nome || '').trim().toLowerCase(); })
                      .filter(Boolean)
                  );
                  var adicionados = 0;
                  extras.forEach(function (ex) {
                    var vid = String(ex.video_id || '').trim();
                    var canalNome = String(ex.canal || ex.fonte_nome || 'Canal RoM').trim();
                    var canalNorm = canalNome.toLowerCase();
                    if (
                      vid &&
                      !vidsExistentes.has(vid) &&
                      (!canalNorm || !canaisExistentes.has(canalNorm)) &&
                      activeShorts.length < 10
                    ) {
                      vidsExistentes.add(vid);
                      if (canalNorm) canaisExistentes.add(canalNorm);
                      activeShorts.push({
                        id: 'ps-' + vid,
                        video_id: vid,
                        titulo: String(ex.titulo || '').trim(),
                        canal: canalNome,
                        categoria: String(ex.categoria || 'GEOPOLÍTICA').trim().toUpperCase(),
                        url: String(ex.url || ex.fonte_url || 'https://www.youtube.com/shorts/' + vid).trim(),
                        thumbnail: String(ex.thumbnail || ex.imagem_url || 'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg').trim(),
                        ordem: activeShorts.length + 1,
                        destaque: false,
                        ativo: true
                      });
                      adicionados++;
                    }
                  });
                  if (adicionados > 0) {
                    youtubeCache = activeShorts;
                    renderShortsItems(activeShorts);
                  }
                })
                .catch(function () {});
            }
            return;
          }

          if (cfg.usar_fallback_youtube === false) {
            if (section) {
              section.dataset.hasItems = '0';
              section.hidden = true;
            }
            return;
          }
        }

        return carregarFallbackYoutubeShorts(section);
      })
      .catch(function () {
        carregarFallbackYoutubeShorts(section);
      });
  }

  function setupShortsCarouselControls() {
    var section = document.getElementById('rom-shorts-section');
    var track = document.getElementById('rom-shorts-track');
    var prevBtn = document.getElementById('rom-shorts-prev');
    var nextBtn = document.getElementById('rom-shorts-next');
    if (!track || track.dataset.controlsBound === '1') return;
    track.dataset.controlsBound = '1';

    var autoTimer = null;
    var isPaused = false;
    var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function getCardStep() {
      var card = track.querySelector('.rom-short-card');
      if (!card) return 224;
      var style = window.getComputedStyle(track);
      var gap = parseFloat(style.columnGap || style.gap || '14') || 14;
      return card.getBoundingClientRect().width + gap;
    }

    function scrollByCards(direction, count) {
      var maxScroll = track.scrollWidth - track.clientWidth;
      if (maxScroll <= 4) return;
      var step = getCardStep() * (count || 1);

      if (direction > 0) {
        if (track.scrollLeft >= maxScroll - 6) {
          track.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          track.scrollBy({ left: step, behavior: 'smooth' });
        }
      } else {
        if (track.scrollLeft <= 6) {
          track.scrollTo({ left: maxScroll, behavior: 'smooth' });
        } else {
          track.scrollBy({ left: -step, behavior: 'smooth' });
        }
      }
    }

    function startAutoScroll() {
      if (prefersReduced) return;
      stopAutoScroll();
      autoTimer = setInterval(function () {
        if (isPaused || document.visibilityState === 'hidden') return;
        if (section && section.hidden) return;
        scrollByCards(1, 1);
      }, 3800);
    }

    function stopAutoScroll() {
      if (autoTimer) {
        clearInterval(autoTimer);
        autoTimer = null;
      }
    }

    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        scrollByCards(-1, 2);
        startAutoScroll();
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        scrollByCards(1, 2);
        startAutoScroll();
      });
    }

    if (section) {
      section.addEventListener('mouseenter', function () { isPaused = true; });
      section.addEventListener('mouseleave', function () { isPaused = false; });
      section.addEventListener('focusin', function () { isPaused = true; });
      section.addEventListener('focusout', function () { isPaused = false; });
    }

    track.addEventListener('touchstart', function () { isPaused = true; }, { passive: true });
    track.addEventListener('touchend', function () {
      setTimeout(function () {
        isPaused = false;
        startAutoScroll();
      }, 2500);
    }, { passive: true });

    startAutoScroll();
  }

  function renderShortsItems(items) {
    var track = document.getElementById('rom-shorts-track');
    if (!track) return;

    var html = '';
    items.forEach(function (item) {
      var vid = item.video_id || '';
      var thumb = item.thumbnail || item.imagem_url || (vid ? ('https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg') : 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=500&auto=format&fit=crop');
      var title = item.titulo_pt || item.titulo || 'Análise Geopolítica';
      var channel = item.canal || item.fonte_nome || 'Canal RoM';
      var url = item.url || (vid ? ('https://www.youtube.com/shorts/' + vid) : 'https://www.youtube.com/@rodando-o-mundo');
      var tag = item.categoria || 'ANÁLISE';

      html += '<a class="rom-short-card" href="' + escHtml(url) + '" target="_blank" rel="noopener noreferrer" title="' + escHtml(title) + '">';
      html += '<img class="rom-short-thumb" src="' + escHtml(thumb) + '" alt="" loading="lazy">';
      html += '<div class="rom-short-overlay"></div>';
      html += '<div class="rom-short-play-badge" aria-hidden="true">';
      html += '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
      html += '</div>';
      html += '<div class="rom-short-content">';
      html += '<span class="rom-short-tag">' + escHtml(tag) + '</span>';
      html += '<h4 class="rom-short-title">' + escHtml(title) + '</h4>';
      html += '<span class="rom-short-channel"><span>▶</span> ' + escHtml(channel) + '</span>';
      html += '</div>';
      html += '</a>';
    });

    track.innerHTML = html;
  }

  /* --------------------------------------------------------------------------
     7. TELEPORTE GLOBAL 🎲 (GIRAR O GLOBO)
     -------------------------------------------------------------------------- */
  var POPULAR_ISOS = [
    'BR', 'US', 'GB', 'FR', 'DE', 'JP', 'AR', 'PT', 'RU', 'CN', 'IN', 'IT', 'ES',
    'MX', 'ZA', 'EG', 'IL', 'UA', 'CA', 'AU', 'KR', 'CL', 'CO', 'UY', 'NG', 'KE',
    'SA', 'TR', 'ID', 'NZ', 'SE', 'NO', 'FI', 'GR', 'PL', 'IE', 'CH', 'NL', 'BE'
  ];

  function showTeleporteToast(nome, iso) {
    var toast = document.getElementById('rom-teleporte-toast');
    if (!toast) return;

    var flagUrl = 'https://flagcdn.com/w40/' + iso.toLowerCase() + '.png';
    toast.innerHTML = '<img src="/rodando-o-mundo-icones-512px/dice.png?v=2" alt="" aria-hidden="true" class="rom-icon rom-icon--md" width="20" height="20" decoding="async"> <img src="' + flagUrl + '" alt="" style="width: 22px; height: 14px; border-radius: 2px;"> <span>Teleportando para <strong>' + nome + '</strong>...</span>';
    toast.classList.add('is-active');

    setTimeout(function () {
      toast.classList.remove('is-active');
    }, 2800);
  }

  function initTeleporteGlobal() {
    var btn = document.getElementById('btn-teleporte-global');
    if (!btn) return;

    btn.addEventListener('click', function () {
      btn.classList.add('is-rolling');
      setTimeout(function () { btn.classList.remove('is-rolling'); }, 600);

      // Determina a lista de países disponíveis
      var paises = [];
      if (window.PAISES && Array.isArray(window.PAISES) && window.PAISES.length) {
        paises = window.PAISES;
      } else if (window.paisesData && Array.isArray(window.paisesData)) {
        paises = window.paisesData;
      }

      var iso = '';
      var nome = '';

      if (paises.length) {
        var chosen = paises[Math.floor(Math.random() * paises.length)];
        iso = chosen.iso || chosen.id || chosen.codigo || 'BR';
        nome = chosen.nome || chosen.name || iso;
      } else {
        iso = POPULAR_ISOS[Math.floor(Math.random() * POPULAR_ISOS.length)];
        nome = iso;
      }

      showTeleporteToast(nome, iso);

      // Scroll suave até o mapa se estiver rolando abaixo
      var mapEl = document.getElementById('mapa');
      if (mapEl && (window.scrollY || window.pageYOffset) > 250) {
        mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      // Dispara a seleção do país através da API global do app.js
      if (typeof window.selecionarPais === 'function') {
        window.selecionarPais(iso);
      } else {
        // Fallback: procura o elemento SVG correspondente e dispara o clique
        var path = document.querySelector('#mapa-svg path[data-id="' + iso + '"], #mapa-svg [id="' + iso + '"]');
        if (path) {
          path.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
      }
    });
  }

  /* --------------------------------------------------------------------------
     8. HOVER CARD ENRIQUECIDO DO MAPA
     -------------------------------------------------------------------------- */
  function initMapHoverCard() {
    var card = document.getElementById('rom-map-hover-card');
    var mapSvg = document.getElementById('mapa-svg');
    if (!card || !mapSvg) return;

    var hideTimeout = null;

    mapSvg.addEventListener('mousemove', function (e) {
      var target = e.target;
      if (!target || target.tagName.toLowerCase() !== 'path') {
        if (!hideTimeout) {
          hideTimeout = setTimeout(function () { card.hidden = true; }, 120);
        }
        return;
      }

      clearTimeout(hideTimeout);
      hideTimeout = null;

      var iso = target.getAttribute('data-id') || target.id || '';
      if (!iso || iso.length !== 2) {
        card.hidden = true;
        return;
      }

      iso = iso.toUpperCase();
      var nome = target.getAttribute('data-name') || iso;
      var flagUrl = 'https://flagcdn.com/w40/' + iso.toLowerCase() + '.png';

      // Procura notícia quente em cache
      var hotNews = null;
      if (feedCache && feedCache.length) {
        hotNews = feedCache.find(function (n) {
          return (n.pais || n.pais_iso || '').toUpperCase() === iso;
        });
      }

      var html = '<div class="rom-hover-header">';
      html += '<div class="rom-hover-country">';
      html += '<img class="rom-hover-flag" src="' + flagUrl + '" alt="" loading="lazy">';
      html += '<span>' + nome + '</span>';
      html += '</div>';
      html += '<span class="rom-hover-count">PULSO ATIVO</span>';
      html += '</div>';

      if (hotNews && hotNews.titulo) {
        html += '<div class="rom-hover-headline">"' + hotNews.titulo + '"</div>';
      } else {
        html += '<div class="rom-hover-headline" style="color: var(--text-muted); font-size: 0.75rem;">Acesse os veículos de imprensa locais e acompanhe a cobertura.</div>';
      }

      html += '<div class="rom-hover-meta">';
      html += '<span>STATUS: MONITORADO</span>';
      html += '<span class="rom-hover-cta">Explorar →</span>';
      html += '</div>';

      card.innerHTML = html;

      // Posiciona o card próximo ao ponteiro, respeitando as bordas do container do mapa
      var mapRect = mapSvg.getBoundingClientRect();
      var x = e.clientX - mapRect.left;
      var y = e.clientY - mapRect.top;

      card.style.left = Math.max(160, Math.min(mapRect.width - 160, x)) + 'px';
      card.style.top = Math.max(80, y) + 'px';
      card.hidden = false;
    });

    mapSvg.addEventListener('mouseleave', function () {
      card.hidden = true;
    });
  }

  function boot() {
    enforceDarkHudDefault();
    updateHudClock();
    setInterval(updateHudClock, 1000);
    initTelemetryScroll();
    initDossieObserver();
    initBreakingNewsTicker();
    initShortsCarousel();
    setInterval(initShortsCarousel, 900000); // Auto-refresh a cada 15 min
    initTeleporteGlobal();
    initMapHoverCard();

    LAST_INVALIDATION_TS = lerInvalidacaoTs();

    // Atualiza imediatamente quando o admin salva em outra aba (sinal definido em sinalizarInvalidacaoPilulasShortsPublico)
    window.addEventListener('storage', function (e) {
      if (e.key === 'rom_pilulas_shorts_invalidate_ts') {
        verificarInvalidacaoPilulasShorts();
      }
    });

    // Re-verifica invalidação ao voltar para a aba
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        verificarInvalidacaoPilulasShorts();
      }
    });
  }

  window.initShortsCarousel = initShortsCarousel;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
