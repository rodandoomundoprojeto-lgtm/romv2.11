# Contrato de Integração Full-Stack: BUG-SHORTS-TRADUCAO-PT

## 1. Contexto e Objetivo
- **ID da Tarefa:** `BUG-SHORTS-TRADUCAO-PT`
- **Resumo:** Garantir que na seção **Pílulas & Shorts Geopolíticos** (`#rom-shorts-section` / `#rom-shorts-track`), todos os títulos de vídeos que vierem originalmente em outro idioma (ex.: inglês, espanhol, francês, etc., como de canais internacionais tipo *Drew Binsky* e *Promethean Overviews*) cheguem e sejam exibidos no frontend sempre em **português**.
- **Arquivos Alvo (Backend):** `scripts/youtube_feeder.py`, `data/noticias_youtube.json`, `data/feed_output.json`, `functions/api/radar.js`, `_worker.js`
- **Arquivos Alvo (Frontend):** `ui-v2-2.js`

---

## 2. Especificação de Dados e Backend

### 2.1. Coleta e Persistência (`scripts/youtube_feeder.py` & `data/noticias_youtube.json`)
- Ao coletar, normalizar ou aprovar um vídeo no `scripts/youtube_feeder.py`:
  - Detectar se `titulo` (e `resumo`, quando não for o fallback padrão em português) está em idioma estrangeiro (usando heurística robusta de detecção de português vs inglês/outros idiomas).
  - Quando não estiver em português, traduzir automaticamente para `pt` (via endpoint rápido do Google Translate `clients5.google.com` / `translate.googleapis.com` com timeout curto e fallback seguro).
  - Preservar o título original no campo opcional `"titulo_original"` caso tenha sido traduzido, gravando `"titulo"` sempre em português em `data/noticias_youtube.json` e sincronizando com `data/feed_output.json`.
- Higienizar imediatamente `data/noticias_youtube.json` e `data/feed_output.json` para que todos os itens atuais em idioma estrangeiro (ex.: *"Entering China's Ancient Home With 1,000 Family Members"*, *"Join My $1,000 Giveaway"*, *"Critical Context on THE BIG THREE: Trump Crushing London to Build the New World"*, *"Trump’s Trillion Dollar Rebuild: Fixing America’s Broken Systems"*, etc.) já fiquem persistidos com `"titulo"` em português.

### 2.2. API de Radar (`functions/api/radar.js` e `_worker.js`)
- Na montagem de `cardsYt` e `cardsFeed`, garantir que o campo `titulo` retornado priorize sempre a versão em português (`item.titulo_pt || item.titulo`), aplicando tradução rápida caso algum item em idioma estrangeiro seja detectado em tempo de execução.

---

## 3. Especificação do Frontend (`ui-v2-2.js`)

### 3.1. Vitrine de Pílulas & Shorts Geopolíticos (`#rom-shorts-section` / `#rom-shorts-track`)
- Em `initShortsCarousel()` e `renderShortsItems(items)` em `ui-v2-2.js`:
  - Ler `item.titulo_pt || item.titulo` ao montar cada `.rom-short-card`.
  - Incluir verificação defensiva no cliente (`parecePortuguesShorts(titulo)`): caso qualquer item carregado de `/data/noticias_youtube.json` ainda apresente título em idioma estrangeiro, traduzir automaticamente via `POST /api/traduzir` (`{ lang: 'pt', itens: { ... } }`) ou fallback direto antes/ao exibir na trilha `#rom-shorts-track`, atualizando também o atributo `title` e `.rom-short-title` do card.
  - Usar cache em memória/localStorage (`rom_shorts_pt_cache_v1`) para traduções de títulos no cliente, evitando requisições repetidas.

---

## 4. Elementos DOM e Contratos Visuais
- **Seção:** `#rom-shorts-section`
- **Container de Cards:** `#rom-shorts-track`
- **Card Individual:** `.rom-short-card` -> título interno `.rom-short-title`
