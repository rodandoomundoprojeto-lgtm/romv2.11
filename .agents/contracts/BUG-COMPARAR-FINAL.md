# Contrato de Integração Full-Stack: BUG-COMPARAR-FINAL

> **Status:** Aprovado para execução (Contract-First — `GEMINI.md` Regra 8 + R3).
> **Estende:** `.agents/contracts/COMPARAR-V2.md` e segue `.agents/contracts/TEMPLATE_CONTRACT.md`.
> **Backups Preventivos (`GEMINI.md` Regra 6):** `_backups/BUG-COMPARAR-FINAL/`

---

## 1. Contexto e Objetivo
- **ID da Tarefa:** `BUG-COMPARAR-FINAL` (Requisitos R1, R2 e R3)
- **Resumo:** Corrigir definitivamente a busca e os assuntos sugeridos na aba **"Comparar notícias"** (`/comparar` e painel compartilhado do país) para que nenhuma pesquisa ou chip sugerido retorne vazio indevidamente (**R1**), e fazer a aba `/comparar` abrir imediatamente com um **comparador lado a lado preenchido com 2 matérias distintas já curadas** sobre o mesmo assunto em destaque/do momento, mantendo a barra de pesquisa e os assuntos sugeridos visíveis e funcionais (**R2**).
- **Arquivos Alvo (Backend — posse exclusiva `backend-logic`):**
  - `functions/api/comparar-destaque.js` *(novo)*
  - `functions/api/busca-assunto.js`
  - `functions/api/vitrine-em-alta.js`
  - `_worker.js`
  - `api/routes_v2.py`
- **Arquivos Alvo (Frontend — posse exclusiva `frontend-ui`):**
  - `app.js`
  - `styles.css`
  - `data/editorial.js`
  - `index.html`
  - `200.html`
  - `comparar/index.html`

---

## 2. Diagnóstico de Causa Raiz (R1 & R2) e Plano Arquitetural (R3)

### 2.1. Causas Raiz — R1 (Buscas e Assuntos Sugeridos Vazios)
1. **Estouro do limite de 50 subrequests do Cloudflare Workers (`functions/api/busca-assunto.js:2656-2852, 3639-3789`):** `/comparar` envia até 24 veículos (`app.js:10623`), disparando 53–202 chamadas `fetch()` externas (Google/Bing RSS + tradução + tentativas `24h -> 7d -> all`). Acima de 50 subrequests o runtime lança erro e `fetchXml` silencia retornando `''`, zerando `grupos`.
2. **Corte rígido multi-conceito (`AND`) em `avaliarArtigoContraPlano` (`functions/api/busca-assunto.js:2510-2517`):** quando `listaCoreRef.length >= 2` e `headlineContext` está vazio, `aprovado = coreCombo >= 2 || (coreCombo >= 1 && auxCombo >= 1)` exige 2+ conceitos literais na manchete curta do RSS, violando a Regra 7 do `GEMINI.md` e eliminando sugestões como `"Taxa Selic e Copom"`, `"Wall Street economia"`, `"Tarifas comerciais EUA"` e `"Federal Reserve juros"`. Faltam também sinônimos/stopwords (`taxa`, `fed`/`federal reserve`/`fomc`/`powell`, `trade`/`comercio`, `wall street`, `copom`, `bce`/`ecb`, `imigracao`/`immigration`).
3. **Saída precoce sem `outlets` e ausência de fallback curado local (`functions/api/busca-assunto.js:3471-3499, 2898`):** países != `BR` sem `outlets` retornam `grupos: []` na linha `3484` antes de checar `isTrendingMode` (`L3538`); `extrairTopicosEmAlta` falha em scripts não-latinos (`/^[A-ZÀ-Ý]/`); e não há fallback para `data/vitrine_ia.json`, `data/feed_output.json`, `data/noticias_x.json` e `data/noticias_ddg.json`.
4. **Sugestões estáticas e falta de pipeline de fallback no Frontend (`app.js:10669-10994`):** `getCompareHubTrending` usa strings estáticas sem hidratação do acervo/backend; `runHubCompareSearch` não expande período automaticamente (`7d -> 30d -> all`), não extrai termo central (`extrairTermoAssuntoBusca`) e não possui fallback RSS client-side (`E`/`I`/`D`) nem fallback no acervo curado local.
5. **Falhas compartilhadas no Proxy `/v2/*` e Painel do País (`_worker.js:1045`, `functions/api/vitrine-em-alta.js:333,359`, `api/routes_v2.py:5662-5681`, `app.js:6148, 7385, 8595`, `data/editorial.js:1905-1919`):** `/v2/sugestoes-contextuais` e `/v2/artigos-por-assunto` retornam 503 sem fallback quando `CURADORIA_BACKEND_URL` está offline; `vitrine-em-alta.js` consulta rotas inexistentes `v1/busca/expansao` e `v1/vitrine/em-alta`; `routes_v2.py` usa `ILIKE`/tag exata sem acento-folding/pontuação ponderada; `refreshQuickSuggestionsUI` aponta para `#quick-tags-list` inexistente (o container real é `#contextual-chips-track`); `executeContextualChipSearch` não cai para `executeTopicSearch`; `clientSideRssFallback` não balanceia `E`/`I`/`D`; `vincularMateria` descarta `image`, `thumbnail`, `aderencia` e `enfoque`.
6. **Shell estático desatualizado (`comparar/index.html:1928`):** `_worker.js:1081-1086` entrega `comparar/index.html` diretamente em `/comparar`, carregando `app.js?v=2.1.5-freshness` sem `ui-v2-2.js`.

### 2.2. Causas Raiz — R2 (Abertura Sem Comparador Lado a Lado)
1. `showCompareHubPage` (`app.js:10791, 11078-11080`) deixa `#hub-compare-results` vazio quando `!hubCompareState.query`, exibindo apenas barra de pesquisa, chips e links `.compare-curated-card` para `/comparar/<slug>`.
2. `showComparisonPage(slug)` (`app.js:11083-11631`) oculta a barra de pesquisa e os assuntos sugeridos.
3. No PostgreSQL, `ai_coberturas_por_veiculo` tem `0` linhas, mas pares curados sobre assuntos quentes existem em `data/vitrine_ia.json` + `data/feed_output.json` (e `data/noticias_x.json` + `data/editorial.js` `COMPARACOES` + `data/entenda_v2.json`), permitindo um endpoint dedicado determinístico `GET /api/comparar-destaque` com fallback offline imediato.

### 2.3. Plano Arquitetural
- **Camada Backend:** Criar `GET /api/comparar-destaque`, blindar `busca-assunto.js` com teto <= 40 subrequests + pontuação ponderada (`GEMINI.md` Regra 7) + `mode=trending` universal + fallback curado local, adicionar fallbacks `/v2/*` em `_worker.js`, limpar rotas 404 em `vitrine-em-alta.js` e evoluir `api/routes_v2.py` para busca ponderada tolerante a acentos + fallback local.
- **Camada Frontend:** Renderizar imediatamente em `#hub-compare-results` o comparador lado a lado curado com 2 matérias distintas (`.compare-curated-sbs` / `.compare-curated-sbs-grid`) na abertura inicial e ao limpar a busca, hidratar `#hub-compare-trending` dinamicamente, aplicar busca em 4 estágios em `runHubCompareSearch`, corrigir os fluxos compartilhados do painel de país e `vincularMateria`, e sincronizar `index.html`, `200.html` e `comparar/index.html` com `?v=2.2.3-comparar-fix`.

---

## 3. Especificação HTTP — `GET /api/comparar-destaque` (Novo)

- **Arquivo:** `functions/api/comparar-destaque.js`
- **Registro obrigatório no Edge:** adicionar `'/api/comparar-destaque': apiCompararDestaque` em `API_FUNCTION_ROUTES` (`_worker.js`).
- **Método HTTP:** `GET` (suportar `OPTIONS` 204 com `CORS_HEADERS`).

### 3.1. Parâmetros da Requisição (Query Params)
| Parâmetro | Tipo | Obrigatório | Descrição |
| :--- | :--- | :--- | :--- |
| `pais` | `string` | Não (padrão `BR`) | Escopo ou código ISO: `BR`, `US`, `EU`, `GLOBAL` (case-insensitive) |
| `_t` | `number` | Quando Refresh | Timestamp (`Date.now()`) para cache-busting |
| `refresh` | `string` | Não | `'1'` ou `'true'` força invalidação de cache |

### 3.2. Headers Obrigatórios
- `Content-Type: application/json; charset=utf-8`
- `Cache-Control: no-store, no-cache, must-revalidate` (sempre emitir `no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0` via `newsResponseHeaders({ isRefresh: true, isFallback: true, corsHeaders: CORS_HEADERS })` ou equivalente).

### 3.3. Payload de Sucesso (HTTP 200)
Deve retornar **exatamente 2** matérias distintas (`materias.length === 2`) de veículos distintos (`materias[0].veiculo !== materias[1].veiculo`, comparação case-insensitive) sobre o mesmo `assunto` em destaque:
```json
{
  "ok": true,
  "assunto": "string (título curto do assunto em destaque)",
  "slug": "string (slug do evento/tema ou comparação editorial)",
  "resumo": "string (síntese neutra do assunto em destaque)",
  "consenso": [
    "string (ponto factual comum 1)",
    "string (ponto factual comum 2)"
  ],
  "fonte": "vitrine_feed | feed_output | vitrine_ia | editorial",
  "atualizadoEm": "2026-11-29T14:00:00.000Z",
  "materias": [
    {
      "titulo": "string",
      "resumo": "string",
      "enfoque": "string",
      "veiculo": "string",
      "dominio": "string",
      "vies": "E | I | D",
      "pais": "BR | US | GB | FR | DE | ...",
      "url": "https://...",
      "publicadoEm": "ISO-8601",
      "imagem": "string | null"
    },
    {
      "titulo": "string (segunda matéria curada, veículo distinto)",
      "resumo": "string",
      "enfoque": "string",
      "veiculo": "string (distinto de materias[0].veiculo)",
      "dominio": "string",
      "vies": "E | I | D",
      "pais": "string",
      "url": "https://...",
      "publicadoEm": "ISO-8601",
      "imagem": "string | null"
    }
  ]
}
```
- **Regras de Integridade dos Campos:**
  - `materias` DEVE conter exatamente 2 itens (`length === 2`), ambos com `titulo` não-vazio, `veiculo` não-vazio e distinto entre si, `vies` em `{'E','I','D'}`, `url` `http(s)://` válida, e `publicadoEm` em ISO-8601 válida.
  - Links internos eventualmente incluídos devem obedecer à Regra 11 do `GEMINI.md` (rotas reais em `sitemap.xml` / `/comparar/<slug>` válido).

### 3.4. Cascata Determinística de Resolução (`fonte`)
Ao receber `pais` (`BR` | `US` | `EU` | `GLOBAL`), carregar via `env.ASSETS.fetch` (com fallback local/relativo) os snapshots `data/vitrine_ia.json`, `data/feed_output.json`, `data/noticias_x.json`, `data/entenda_v2.json` e `data/editorial.js` (ou índice curado embutido equivalente ao de `COMPARACOES`/`entenda_v2.json`):
1. **Estágio 1 — `vitrine_feed` (`vitrine_ia.json` + `feed_output.json`):** Ordenar `temas_ativos` compatíveis com `pais` (priorizando escopo solicitado, depois globais) por `urgencia_score`/`relevancia_score` descendente. Para o tema candidato, buscar no `feed_output.json` (e `noticias_x.json`) cards com match ponderado (`>= 2` tokens centrais ou sobreposição de URL/veículo), selecionando **2 artigos de veículos distintos** (preferindo contraste de viés `E` vs `D` ou `I` vs `E`/`D` usando mapa de veículos de `data/data.js` / lookup editorial).
2. **Estágio 2 — `feed_output` (`feed_output.json` / `noticias_x.json`):** Se nenhum tema da vitrine atingir 2 cards no `feed_output.json`, agrupar cards recentes de `feed_output.json` (+ `noticias_x.json`) por similaridade de tokens centrais (`>= 3` tokens não-stopwords em comum, veículos distintos) e escolher o par mais recente/urgente compatível com `pais`.
3. **Estágio 3 — `vitrine_ia` (item multi-fonte de `vitrine_ia.json`):** Selecionar tema ativo com `fontes_urls.length >= 2` e `veiculos_origem.length >= 2`, pareando o card principal curado com a segunda fonte curada (`fontes_urls[1]` + `veiculos_origem[1]` + `impacto_pratico`/`resumo_pulso`) com `veiculo` e `dominio` distintos.
4. **Estágio 4 — `editorial` (`editorial.js` `COMPARACOES` / `entenda_v2.json`):** Garantir fallback curado offline inquebrável por escopo (`BR` -> `orcamento-brasil-fiscal` / `banco-central-selic`; `US`/`GLOBAL` -> `transicao-eua-tarifas`; `EU` -> `guerra-ucrania-europa`), escolhendo 2 `veiculosComparados` distintos (preferindo contraste `E`/`D` ou `I`/`D`) ou 2 `fontes_referencia` de `entenda_v2.json`.

### 3.5. Payload de Erro Controlado
Se todos os assets estiverem ausentes em ambiente corrompido, retornar HTTP 200 com `editorial` embutido mínimo válido (`ok: true`, `fonte: 'editorial'`, `materias.length === 2`) ou HTTP 500 JSON `{ "ok": false, "error": "...", "materias": [] }` apenas em erro fatal de runtime.

---

## 4. Especificação HTTP & Motor de Busca — `/api/busca-assunto`

Estende `COMPARAR-V2.md` §1–§3 mantendo retrocompatibilidade total do schema de resposta (`{ termo, termoCorrigido, periodo, periodoSolicitado, contexto, grupos, resultados, coberturaEspectro, consensoFactual, juizSemantico, qualidadeComparacao, topicosEmAlta, totalArtigos, fallback, atualizadoEm }`).

### 4.1. Orçamento Rígido de Subrequests (`<= 40` `fetch()` por Requisição)
- **Problema:** Cloudflare Workers aborta após 50 subrequests externos por invocação.
- **Regras Obrigatórias (`functions/api/busca-assunto.js`):**
  1. Instanciar um contador/rastreador de orçamento por requisição (`MAX_SUBREQUESTS_POR_REQUISICAO = 40`, mantendo margem segura de 10 subrequests abaixo de 50 — reservando 1–2 slots para tradução e 1 slot para o Juiz Semântico Gemini 3.5).
  2. **Priorizar consultas agrupadas por lote de domínios (`buscarArtigosAgregadosPais`):** agrupar até **9 domínios por request** (`site:d1 OR site:d2 ...`), executando Google News RSS + Bing News RSS por idioma/lote dentro do orçamento.
  3. **Limitar `buscarPorVeiculo` individual:** disparar buscas individuais **somente** para veículos prioritários/faltantes ainda não cobertos pelos lotes agregados (respeitando E/I/D balanceado) e **abortar novas chamadas externas** assim que o contador atingir o teto (`<= 40`, incluindo eventuais retries `24h -> 7d -> all`).
  4. Nunca deixar o estouro de orçamento derrubar ou silenciar tudo sem resultado: se o orçamento se esgotar ou RSS falhar, acionar o **Fallback Curado Local** (§4.4).

### 4.2. Pontuação Ponderada de Relevância & Preservação de Precisão (`GEMINI.md` Regra 7)
- **Em `avaliarArtigoContraPlano` (`functions/api/busca-assunto.js:2452-2550+`):**
  - Substituir o corte eliminador rígido `aprovado = coreCombo >= 2 || (coreCombo >= 1 && auxCombo >= 1)` (`L2516`) por aprovação ponderada conforme `GEMINI.md` Regra 7:
    - Quando `listaCoreRef.length >= 2`, aprovar candidatos que casem **`coreCombo >= 1`** (desde que não bloqueados pelas guardas de ambiguidade), atribuindo pontuação crescente:
      - Frase exata no título (`fraseExataNoTitulo`, `+90` pts) -> `aderencia = 'exato'`
      - Todos os conceitos centrais casados (`coreTit === listaCoreRef.length` -> `'exato'`; `coreCombo === listaCoreRef.length` -> `'alto'`)
      - Parcial (`coreCombo >= 1 && auxCombo >= 1` -> `'alto'` se `coreTit >= 1`, senão `'relacionado'`; `coreCombo === 1` isolado -> `'relacionado'` com peso menor)
      - Bônus de recência para desempate.
  - **Preservação Obrigatória de Guardas de Precisão (`tests/test_comparar_precisao.mjs`):**
    - Manter intactos `ehUrlIndiceOuTagRuido`, `bucketCasaEmTexto` (`L2391-2436`), `TERMOS_TANKER_AMBIGUOS` + `TERMOS_NAVAIS_PETROLEIRO_RE`, `TERMOS_FIRE_AMBIGUOS` + `EXPRESSOES_TIRO_OU_METAFORA_FIRE_RE`, `TERMOS_IA_AMBIGUOS` + `CONTEXTO_TECNOLOGIA_IA_RE`, e fronteiras de tokens curtos/acrônimos (`IA`, `AI`, etc.).
    - Se o **único** conceito casado (`coreCombo === 1` sem `auxCombo`) for um termo polissêmico/genérico marcado como ambíguo (ou `isModifier === true`), rejeitar para não reintroduzir falsos positivos.
- **Expansão de Stopwords & Sinônimos Universais:**
  - `STOPWORDS_BUSCA` / tratamento de modificadores: incluir `'taxa'`, `'taxas'` (ou mapear `'taxa selic'` / `'taxa de juros'` para `interest_rates` sem exigir match literal de `'taxa'` separado de `'selic'`).
  - `GRUPOS_SINONIMOS_UNIVERSAIS` & `DICIONARIO_SIGLAS_TERMOS`:
    - Novo/ampliado grupo `federal_reserve`: `'federal reserve'`, `'fed'`, `'fomc'`, `'jerome powell'`, `'powell'`.
    - Ampliar/incluir aliases bilíngues: `'copom'` <-> `'banco central'` / `'central bank'`; `'bce'` <-> `'ecb'` / `'banco central europeu'` / `'european central bank'`; `'comercio'` / `'comerciais'` <-> `'trade'` / `'tarifas'` / `'tariffs'`; `'wall street'` <-> `'nyse'` / `'nasdaq'` / `'dow jones'` / `'s&p 500'` / `'mercados'`; `'imigracao'` <-> `'immigration'` / `'border'` / `'fronteira'`.

### 4.3. `GET /api/busca-assunto?mode=trending`, Defaults de `outlets` & Scripts Não-Latinos
- **Ordem de execução (`L3471-3570`):**
  1. Avaliar `if (isTrendingMode)` **antes** da verificação de saída precoce `!listaVeiculos.length` (`L3484`), garantindo que `GET /api/busca-assunto?mode=trending&country=US|JP|EG|DE|EU|GLOBAL` nunca retorne vazio por ausência de `outlets`.
  2. Fornecer listas padrão de `outlets` no backend quando `outlets` vier vazio não apenas para `BR`, mas também para `US`, `EU`, `GLOBAL` e principais países (`GB`, `FR`, `DE`, `ES`, `IT`, `PT`, `JP`, `EG`, `AR`, `CN`, etc.).
- **Qualidade de `topicosEmAlta` (`extrairTopicosEmAlta` & `buscarTopicosEmAltaPais`):**
  - Remover exigência exclusiva `/^[A-ZÀ-Ý]/` (`L2898`) para aceitar scripts não-latinos (CJK, Árabe, Cirílico, Hebraico — tokens >= 2 chars fora de stopwords) e filtrar ruído publicitário/celebridade.
  - Priorizar tópicos validados de `data/vitrine_ia.json` (filtrados por `paises_envolvidos` / escopo) + `data/noticias_x.json` (`topicosEmAltaPorPais`) combinados com Google News RSS, garantindo que cada tópico retornado em `topicosEmAlta` gere `>= 1` resultado quando buscado.

### 4.4. Fallback Curado Local em `busca-assunto.js`
- Quando a coleta RSS externa retornar `grupos.length === 0` ou falhar (rede offline / rate-limit / orçamento), consultar assets locais via `env.ASSETS.fetch` (com fallback HTTP/local):
  - `data/vitrine_ia.json`
  - `data/feed_output.json`
  - `data/noticias_x.json`
  - `data/noticias_ddg.json`
- Pontuar os itens locais com o mesmo motor ponderado (`avaliarArtigoContraPlano` / fallback lexical ponderado frase > todos os tokens > tokens centrais > recência), agrupar por veículo (`fonte_nome` / `veiculos_origem`), mapear viés (`E`/`I`/`D`) a partir de `outlets` ou mapa de referência, calcular `coberturaEspectro` + `consensoFactual`, e responder com `newsResponseHeaders({ isRefresh, isFallback: true, corsHeaders: CORS_HEADERS })` (`Cache-Control: no-store, no-cache, must-revalidate`).

---

## 5. Especificação Edge Proxy (`_worker.js`), `vitrine-em-alta.js` e FastAPI (`api/routes_v2.py`)

### 5.1. `_worker.js` — Fallbacks Resilientes para `/v2/sugestoes-contextuais` e `/v2/artigos-por-assunto`
- Em `fetch` (`_worker.js:1045`), antes ou dentro do tratamento de `/v2/sugestoes-contextuais` e `/v2/artigos-por-assunto`:
  - Se `resolverBackendUrl(env, request)` for `null` (offline / loopback `127.0.0.1`) OU o proxy para `CURADORIA_BACKEND_URL` falhar / responder `status >= 500` / timeout:
    - **`GET /v2/sugestoes-contextuais`:** ler `data/vitrine_ia.json` + `data/feed_output.json` via `carregarAssetWorker`, extrair 3 a 6 sugestões limpas filtradas por `pais` (ou `EU` / `GLOBAL`), garantindo que cada sugestão possua `count > 0` em `artigos-por-assunto` ou `/api/busca-assunto`. Responder HTTP 200 `{ ok: true, cached: false, fallback: true, source: 'edge_snapshot', pais, total, sugestoes: [{ termo, termo_busca, prioridade, count, score, ultima_atualizacao }] }` com `Cache-Control: no-store, no-cache, must-revalidate`.
    - **`GET /v2/artigos-por-assunto`:** ler `data/vitrine_ia.json` + `data/feed_output.json` via `carregarAssetWorker`, filtrar e ranquear por pontuação ponderada (frase > todos os tokens > tokens centrais > recência, tolerante a acentos) contra `termo`/`q` e `pais`, retornando HTTP 200 `{ ok: true, fallback: true, source: 'edge_snapshot', termo, pais, escopo, total, artigos }` no formato esperado por `executeContextualChipSearch` (`slug`, `titulo`, `resumo`, `impacto_pratico`, `categoria`, `paises_envolvidos`, `veiculos_origem`, `fontes_urls`, `palavras_chave`, `urgencia_score`, `relevancia_score`, `data_publicacao`, `atualizado_em`, `updated_at`) com `Cache-Control: no-store, no-cache, must-revalidate`.

### 5.2. `functions/api/vitrine-em-alta.js`
- Remover/evitar chamadas 404 para rotas inexistentes no FastAPI (`v1/busca/expansao` na linha `333` e `v1/vitrine/em-alta` na linha `359`):
  - Para `acao === 'expansao'`, expandir localmente a partir de `v1/estado/vitrine_ia` (quando `backendUrl` ativo) ou diretamente de `data/vitrine_ia.json` (`carregarSnapshotEstatico`) sem gerar HTTP 404 no backend.
  - Para listagem padrão, consultar `v1/noticias-quentes` / `v1/estado/vitrine_ia` ou snapshot estático `data/vitrine_ia.json` diretamente, preservando `Cache-Control: no-store` quando `isRefresh` ou `isFallback`.

### 5.3. `api/routes_v2.py`
- Atualizar `_construir_where_artigos_assunto` (`L5662`), `obter_sugestoes_contextuais` (`L5751`) e `listar_artigos_por_assunto` (`L5841`):
  - Substituir o filtro literal `LOWER(TRIM(kw)) = LOWER(TRIM(%s)) OR titulo_curto ILIKE %s` por normalização tolerante a acentos (normalização Unicode/`translate` ou `unaccent` em Python/SQL) e quebra em tokens significativos, pontuando por relevância ponderada (`GEMINI.md` Regra 7: frase exata > todos os tokens > tokens centrais > recência).
  - Quando `conn is None` ou o banco retornar `0` linhas em `/v2/sugestoes-contextuais` ou `/v2/artigos-por-assunto`, aplicar fallback automático sobre `data/vitrine_ia.json` e `data/feed_output.json` em disco, garantindo `COUNT > 0` para todas as sugestões retornadas e mantendo `aplicar_no_cache_headers(response)`.

---

## 6. Especificação de Frontend & Elementos DOM (`app.js`, `styles.css`, `data/editorial.js`, HTMLs)

### 6.1. R2 — Comparador Inicial Lado a Lado em `/comparar` (`app.js`, `styles.css`)
- **Containers preservados em `showCompareHubPage` (`app.js:10697+`):**
  - `#comparison-view` -> `.compare-hub-container` -> `.compare-hub-hero` contendo `#hub-compare-form` (`#hub-compare-input`, `#hub-compare-clear`, `#hub-compare-submit`), `.compare-hub-scopes` (`[data-compare-scope="BR"|"US"|"EU"|"GLOBAL"]`), e `#hub-compare-trending` **sempre visíveis e ativos**.
  - `#hub-compare-results` (abaixo do hero) e `.compare-hub-curated` (grade abaixo).
- **Comportamento quando `!hubCompareState.query` (abertura inicial de `/comparar`, troca de escopo sem query ativa, ou clique em `#hub-compare-clear`):**
  1. **Pintura Instantânea (0ms):** Renderizar imediatamente em `#hub-compare-results` o **Comparador Lado a Lado Curado** com 2 matérias distintas curadas sobre o assunto em destaque correspondente a `hubCompareState.scope`, usando o snapshot local imediato (`EDITORIAL.comparacoes` — ex.: `BR` -> `orcamento-brasil-fiscal` / `banco-central-selic`; `US`/`GLOBAL` -> `transicao-eua-tarifas`; `EU` -> `guerra-ucrania-europa` — escolhendo 2 matérias distintas com contraste editorial `E`/`I`/`D`).
  2. **Upgrade Assíncrono ao Vivo:** Disparar imediatamente `GET /api/comparar-destaque?pais=<scope>&_t=<ts>` (`cache: 'no-store'`). Se o usuário **não** iniciou uma busca manual/chip nesse intervalo (`!hubCompareState.query` e mesmo `scope`), atualizar `#hub-compare-results` suavemente com as **2 matérias curadas mais recentes** retornadas por `/api/comparar-destaque`.
  3. **Estrutura DOM Obrigatória do Comparador Inicial Curado:**
     - Wrapper raiz: `<article class="compare-curated-sbs" data-curated-slug="..." data-curated-scope="...">`
     - Cabeçalho do assunto em destaque: selo `DESTAQUE CURADO DO MOMENTO`, título `assunto`, resumo neutro `resumo`, e lista de pontos de consenso `consenso` (quando houver).
     - Grid de 2 colunas lado a lado: `<div class="compare-curated-sbs-grid">` contendo **exatamente 2** cards `<article class="compare-curated-sbs-card">`, exibindo em cada card:
       - Veículo (`veiculo`), favicon, bandeira (`pais`), badge de viés (`Esquerda` / `Imparcial` / `Direita` com `data-dica="vies"`), data/hora (`publicadoEm`)
       - Manchete (`titulo`) clicável (`target="_blank" rel="noopener noreferrer"`)
       - Enfoque/resumo curado (`enfoque` / `resumo`)
       - Link direto para leitura (`url`, `"Ler matéria em <Veículo> →"`)
     - Ação integrada no rodapé/cabeçalho do destaque: botão `"Comparar cobertura completa deste assunto"` (`data-curated-search-topic`) que preenche `#hub-compare-input` e aciona `runHubCompareSearch(assunto, { refresh: false })`.
  4. **Estilos (`styles.css`):** Adicionar estilos responsivos para `.compare-curated-sbs`, `.compare-curated-sbs-head`, `.compare-curated-sbs-grid` (2 colunas lado a lado em desktop `grid-template-columns: repeat(2, minmax(0, 1fr))`, empilhamento limpo em mobile), `.compare-curated-sbs-card`, `.compare-curated-sbs-consenso` e `.compare-curated-sbs-actions`, compatíveis com os temas `dark` e `light`.
- **Sub-rota `/comparar/<slug>` (`showComparisonPage(slug)`):** manter botão/barra de acesso rápido para voltar ao Hub com busca/sugestões (`/comparar` via `data-spa-link`) ou busca integrada visível.

### 6.2. R1 — Hidratação de Assuntos Sugeridos & Busca em 4 Estágios (`app.js`)
- **Hidratação Dinâmica de `#hub-compare-trending` (`loadCompareHubTrending` + `getCompareHubTrending`):**
  1. Povoamento imediato com termos limpos, testados e sem multi-conceito restritivo por escopo:
     - `BR`: `['Selic', 'Reforma tributária', 'Lula', 'Inflação', 'STF', 'Petrobras']`
     - `US`: `['Tarifas EUA', 'Federal Reserve', 'Trump', 'Inteligência Artificial', 'Imigração', 'Wall Street']`
     - `EU`: `['União Europeia', 'Ucrânia', 'Banco Central Europeu', 'Energia', 'Imigração', 'Eleições']`
     - `GLOBAL`: `['Ucrânia', 'Oriente Médio', 'Tarifas China', 'Inteligência Artificial', 'Clima', 'Juros']`
  2. Hidratação assíncrona (`loadCompareHubTrending(scope)`) consultando `/v2/sugestoes-contextuais`, `/api/vitrine-em-alta`, `/api/busca-assunto?mode=trending`, e snapshots `data/vitrine_ia.json` / `data/feed_output.json`, atualizando `#hub-compare-trending` apenas se o usuário ainda estiver no mesmo `scope`. Cada chip suporta `{ label, query }` (`data-hub-trend` e `data-hub-query`).
  3. **Garantia R1:** Todo chip exibido em `#hub-compare-trending` (`BR`, `US`, `EU`, `GLOBAL`) deve retornar `>= 1` resultado válido ao ser clicado.
- **Pipeline de Busca Resiliente em 4 Estágios (`runHubCompareSearch`):**
  - **Estágio 1:** `POST /api/busca-assunto?_t=<ts>` (`cache: 'no-store'`, `timeout: 16000ms`, com fallback para produção apenas se `localhost`/`127.0.0.1` e `!r.ok`).
  - **Estágio 2 (Auto-Relaxamento):** Se `grupos.length === 0`, expandir automaticamente o período (`7d` -> `30d` -> `all`) e/ou extrair termo nuclear via `extrairTermoAssuntoBusca(q)` antes de exibir estado vazio.
  - **Estágio 3 (RSS Client-Side Balanceado):** Se `/api/busca-assunto` falhar (HTTP >= 400, erro de rede, timeout) OU retornar `grupos.length === 0` após Estágio 2, executar fallback RSS client-side com seleção balanceada (`E`/`I`/`D` intercalados) e pontuação ponderada (`GEMINI.md` Regra 7, sem corte eliminador multi-token).
  - **Estágio 4 (Fallback Curado Local):** Se mesmo o RSS client-side zerar (ex.: ambiente offline), buscar e ranquear no acervo curado local (`vitrineIaMemoryTemas`, `data/vitrine_ia.json`, `data/feed_output.json`, `EDITORIAL.comparacoes`, `EDITORIAL.resumoDoDia`), convertendo para o formato `grupos` consumido por `renderComparisonResultsUI`.
  - Sempre incluir `Cache-Control` / `cache: 'no-store'` em buscas com `refresh: true` e limpar `clientSearchCache[cacheKey]`.

### 6.3. Correções Compartilhadas (Painel do País + `data/editorial.js`)
- **`refreshQuickSuggestionsUI()` (`app.js:6147-6165`):** Corrigir o seletor morto `#quick-tags-list` para atualizar `#contextual-chips-track` (quando não houver sugestões contextuais da API já renderizadas ou complementando-as com `data-ctx-term` / `bindContextualChips`), tornando funcionais as atualizações de `buscarTopicosEmAltaAoVivo()`, `executeTopicSearch()` e `clientSideRssFallback()`.
- **`executeContextualChipSearch()` (`app.js:7347-7421`):** Enviar `&_t=` + `cache: 'no-store'` na chamada a `/v2/artigos-por-assunto` e, se a requisição falhar OU retornar `artigos.length === 0`, fazer fallback transparente para `executeTopicSearch(termoBusca)` (abrindo o comparador completo de veículos).
- **`clientSideRssFallback()` (`app.js:8553+`) e `combinaTextoFuzzy()` (`app.js:7167-7233`):** Balancear os `outlets` selecionados entre `E`, `I` e `D` (em vez de `outlets.slice(0, 5)` bruto) e trocar o filtro rígido `casados >= Math.max(2, Math.ceil(list.length * 0.5))` no fallback RSS por pontuação ponderada (`GEMINI.md` Regra 7), mantendo proteção contra tokens puramente numéricos ou stopwords.
- **`vincularMateria()` (`data/editorial.js:1889-1920`):** Preservar `image: artigo.image || artigo.imagem || ''`, `thumbnail: artigo.thumbnail || ''`, `aderencia: artigo.aderencia || ''` e `enfoque: artigo.enfoque || ''` no objeto retornado para não perder metadados em `renderSingleArticleCard`.

### 6.4. Paridade & Versionamento de Shells HTML (`index.html`, `200.html`, `comparar/index.html`)
- `index.html` e `200.html` DEVEM permanecer **byte-idênticos** (mesmo SHA-256).
- Atualizar a query string de cache-busting para `?v=2.2.3-comparar-fix` em `/styles.css` e `/app.js` em `index.html`, `200.html` e `comparar/index.html`.
- Sincronizar `comparar/index.html` com a estrutura V2.2 de `index.html` (tema `dark`, `.hud-telemetry-bar`, `#rom-breaking-ticker`, `#rom-shorts-section`, `#v22-shorts-showcase`, `/ui-v2-2.js`, `/app.js?v=2.2.3-comparar-fix`), preservando apenas o `<title>`, `<meta name="description">`, `<link rel="canonical">` e OpenGraph específicos da rota `/comparar`.
- Manter a versão `v2.2` intacta em `sobre.html` e `.footer-version` (`GEMINI.md` Regra 5) — nunca exibir versão no cabeçalho/topbar.

---

## 7. Critérios de Verificação e Checklist de Aceite

1. **Conformidade e Sintaxe (`qa_check.ps1` + Node/Python):**
   - `powershell -ExecutionPolicy Bypass -File .agents/skills/multi-agent-orchestrator/scripts/qa_check.ps1` -> exit `0`.
   - `node -c _worker.js`, `node -c functions/api/busca-assunto.js`, `node -c functions/api/comparar-destaque.js`, `node -c functions/api/vitrine-em-alta.js`, `node -c app.js`, `node -c ui-v2-2.js`, `node -c data/editorial.js` -> exit `0`.
   - `python -m py_compile main.py api/routes_v2.py` -> exit `0`.
   - `(Get-FileHash index.html).Hash -eq (Get-FileHash 200.html).Hash` -> `True`; `comparar/index.html` contém `app.js?v=2.2.3-comparar-fix` e `ui-v2-2.js`.
2. **Testes Unitários & Contrato Backend:**
   - `node tests/test_comparar_precisao.mjs` -> 6/6 PASS (exit `0`).
   - Probe com wrapper de `fetch` simulando teto de 50 subrequests do Cloudflare Workers: todas as buscas de chips em `BR`, `US`, `EU`, `GLOBAL` executam `<= 40` subrequests e retornam `totalArtigos >= 1`.
   - Probe offline (`fetch` bloqueado): `busca-assunto.js` retorna `totalArtigos >= 1` via acervo curado para tópicos curados; `GET /api/busca-assunto?mode=trending&country=BR|US|JP|EG|DE` sem `outlets` retorna `topicosEmAlta.length >= 3`.
   - `GET /api/comparar-destaque` (online e offline, para `BR|US|EU|GLOBAL`) retorna HTTP `200`, `Cache-Control: no-store, no-cache, must-revalidate`, `ok: true`, `assunto` preenchido e `materias.length === 2` com `veiculo`s distintos e `url`s válidas.
3. **Verificação E2E Live em Navegador Real (Playwright Chromium contra servidor Node `_worker.js`):**
   - Acesso direto a `/comparar` e navegação SPA `/` -> `#nav-comparar`:
     - **0** `console.error`, **0** `pageerror`, **0** respostas `/api/*` ou `/v2/*` com status `>= 400`.
     - **R2:** `#hub-compare-results` renderiza imediatamente `.compare-curated-sbs` com **2 cards distintos curados** (`.compare-curated-sbs-card`) sobre o mesmo assunto em destaque, enquanto `#hub-compare-input` e `#hub-compare-trending` permanecem visíveis e funcionais.
     - **R1 (Assuntos Sugeridos):** clicar em **todos** os chips exibidos em `#hub-compare-trending` nos escopos `BR`, `US`, `EU` e `GLOBAL` retorna `>= 1` resultado exibível (zero telas vazias).
     - **R1 (Busca Manual & Limpar):** buscar termos manuais (ex.: `"Selic"`, `"governo"`, `"inflação"`, `"Trump tarifas"`, `"Ucrânia"`) exibe cobertura comparada; clicar em `#hub-compare-clear` restaura o comparador lado a lado curado inicial.
