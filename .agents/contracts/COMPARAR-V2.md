# Contrato de Dados — COMPARAR-V2 (Comparar Coberturas + Juiz Semântico Gemini 3.5)

## 1. Endpoint e Parâmetros

- **URL:** `/api/busca-assunto`
- **Métodos:** `POST` (principal) e `GET`
- **Cache-Busting obrigatório em refresh/busca ativa:** query param `_t=<timestamp_ms>` + `cache: 'no-store'` no cliente.
- **Headers de resposta:** `Cache-Control: no-store, no-cache, must-revalidate` em refresh/fallback (via `newsResponseHeaders`).

### Payload `POST` (retrocompatível)
```json
{
  "q": "Taxa Selic e decisão do Copom",
  "headlineContext": "Opcional: manchete completa clicada em 'Comparar'",
  "fromHotCompare": false,
  "cont": "sul",
  "country": "BR", // ou "GLOBAL" para comparação multi-país (cada outlet traz o seu campo `pais`)
  "countryName": "Brasil",
  "topic": "",
  "topicTerm": "",
  "periodo": "24h", // "24h" | "7d" | "30d" | "all"
  "lang": "pt",
  "outlets": [
    { "n": "g1", "u": "https://g1.globo.com", "d": "g1.globo.com", "b": "I", "ind": false, "st": false, "pais": "BR" }
  ],
  "termosTurbinados": [],
  "usarJuiz": true, // default true quando !isEnrich && !isTrendingMode
  "refresh": false
}
```

---

## 2. Schema JSON de Resposta (Retrocompatível)

```json
{
  "termo": "Taxa Selic e decisão do Copom",
  "termoCorrigido": "",
  "periodo": "24h",
  "periodoSolicitado": "24h",
  "contexto": { "cont": "sul", "country": "BR", "countryName": "Brasil", "topic": "" },
  "grupos": [
    {
      "veiculo": "g1",
      "dominio": "g1.globo.com",
      "urlVeiculo": "https://g1.globo.com",
      "vies": "I",
      "independente": false,
      "estatal": false,
      "pais": "BR",
      "bandeira": "https://flagcdn.com/w80/br.png",
      "melhorAderencia": "exato",
      "artigos": [
        {
          "titulo": "...",
          "resumo": "...",
          "url": "https://...",
          "publicadoEm": "2026-11-28T18:00:00.000Z",
          "imagem": "https://...",
          "image": "https://...",
          "pais": "BR",
          "bandeira": "https://flagcdn.com/w80/br.png",
          "relevancia": 185,
          "rel": 185,
          "aderencia": "exato", // "exato" | "alto" | "relacionado"
          "enfoque": "Opcional: síntese curta (1 frase) do ângulo editorial gerada pelo Juiz Semântico",
          "juizAvaliado": true
        }
      ]
    }
  ],
  "resultados": [], // espelho de grupos
  "coberturaEspectro": {
    "E": 2,
    "I": 3,
    "D": 2,
    "totalVeiculos": 7,
    "pctE": 29,
    "pctI": 42,
    "pctD": 29,
    "pontoCego": null // ou { "lado": "E"|"I"|"D", "rotulo": "Esquerda"|"Imparcial"|"Direita", "pct": 14, "descricao": "..." }
  },
  "consensoFactual": [
    "Ponto factual em comum 1",
    "Ponto factual em comum 2"
  ],
  "juizSemantico": {
    "ativo": true,
    "modelo": "gemini-3.5-flash",
    "avaliados": 18,
    "removidos": 3
  },
  "qualidadeComparacao": "alta", // "alta" | "media" | "ampla"
  "topicosEmAlta": [],
  "totalArtigos": 15,
  "fallback": false,
  "atualizadoEm": "2026-11-28T21:35:00.000Z"
}
```

---

## 3. Regras do Juiz Semântico (Gemini 3.5)

- **Modelo padrão obrigatório:** `env.GEMINI_JUIZ_MODEL || env.GEMINI_MODEL || 'gemini-3.5-flash'` (NUNCA usar `gemini-2.5-*` como padrão).
- **Conexão:**
  1. Preferencialmente API REST oficial do Google Gemini (`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`) com `responseMimeType: "application/json"`, `temperature: 0.0` e timeout rigoroso (`3500ms`) para nunca travar a UX.
  2. Se não houver `GEMINI_API_KEY`, mas houver `OPENROUTER_API_KEY` / `OPENAI_API_KEY`, usa `chat()` com `google/gemini-3.5-flash`.
  3. Se nenhuma chave estiver configurada ou ocorrer erro/timeout, faz fallback transparente para a classificação determinística (coesão inter-veículos + plano semântico) retornando `juizSemantico.ativo = false`.
- **Função do Juiz Semântico:**
  - Recebe o termo/manchete buscado + até 24 artigos top candidatos (1-2 por veículo) com índice `id`, `veiculo`, `vies`, `titulo` e `resumo`.
  - Classifica cada `id` em:
    - `"exato"` (cobre diretamente o mesmo fato/evento),
    - `"alto"` (cobre o mesmo tema central com foco direto),
    - `"relacionado"` (contexto periférico ou análise genérica),
    - `"descartar"` (falso positivo, pauta completamente alheia ou homônimo).
  - Retorna opcionalmente `enfoque` (1 frase neutra e curta explicando o ângulo da manchete) e `consenso` (2 a 3 pontos factuais comuns entre os veículos aprovados).
  - **Segurança contra perda de cobertura:** Se o Juiz marcar tudo como `"descartar"`, não zera os resultados — degrada os itens originais para `"relacionado"`.

---

## 4. Contrato de UI / DOM (`frontend-ui`)

- **Navegação Principal (`index.html`, `200.html`, `comparar/index.html`):**
  - Novo link `<a class="header-nav-link" href="/comparar" data-spa-link id="nav-comparar">Comparar</a>` entre `Explorar Mapa` e `Radar`.
- **Rota `/comparar` (sem slug ou com `?q=...&pais=...`):**
  - Renderiza o **Hub Interativo Comparar Coberturas** dentro de `#comparison-view`:
    - Input `#hub-compare-input` + form `#hub-compare-form`
    - Botões de escopo `[data-compare-scope="BR"|"US"|"EU"|"GLOBAL"]`
    - Chips em alta `#hub-compare-trending`
    - Container de resultados `#hub-compare-results` (reutilizando o mesmo renderizador comparativo do painel do país!)
    - Grade de Comparações Editoriais Curadas abaixo (`EDITORIAL.comparacoes`).
- **Painel do País (`#busca-assunto-wrap`):**
  - Formulário `#topic-search-form` **sempre visível** (sem `hidden` atrás da lupa).
  - Botão rápido `data-atlas-compare` ("⚖️ Comparar") nos itens de `#atlas-live-news-list`.
- **Renderizador Comparativo Unificado (usado no Painel do País e no Hub `/comparar`):**
  - Exibe **sempre** os selos de espectro (`Esquerda` / `Imparcial` / `Direita`) nos resultados de comparação, independente de `state.topic`.
  - Exibe **Termômetro de Cobertura (E · I · D)** com barras proporcionais + **Alerta de Ponto Cego** quando `coberturaEspectro.pontoCego` existir.
  - Exibe **Pontos em Comum (`consensoFactual`)** quando presente + selo discreto `✨ Juiz Gemini 3.5` quando `juizSemantico.ativo === true`.
  - Alternância de modo: `Lado a Lado (E·I·D)` (padrão) vs `Por Veículo` (carrosséis), persistido em `localStorage` (`rom_compare_view_mode`).
  - Filtro `Só mesmo fato` (oculta `aderencia === 'relacionado'` quando há matérias `exato`/`alto`).
  - Botão **Atualizar** (força `_t=Date.now()` + `refresh: true` limpando `clientSearchCache`).
