# Contrato de Integração Full-Stack: FEAT-ADMIN-PILULAS-SHORTS

## 1. Contexto e Objetivo
- **ID da Tarefa:** `FEAT-ADMIN-PILULAS-SHORTS`
- **Resumo:** Adicionar ao painel Admin (`admin/index.html`) o gerenciamento completo da vitrine **"Pílulas & Shorts Geopolíticos"** (`#rom-shorts-section`) e da faixa tática **"Pulso dos Shorts RoM"** (`#v22-shorts-showcase`), com:
  1. Nova seção dedicada na barra lateral do Admin (**Conteúdo -> Pílulas & Shorts**, `#admin-section-pilulas-shorts`);
  2. Aba rápida dentro do Radar Editorial (`data-radar-tab="pilulas_shorts"`) com atalho/visão rápida e botão para abrir ou gerenciar as Pílulas & Shorts;
  3. Cadastro, edição, ordenação/destaque, ativação/desativação e exclusão manual de **Shorts / Vídeos em Pílula** (com extração automática de `video_id` e thumbnail a partir de links `youtube.com/shorts/...`, `youtu.be/...` ou `youtube.com/watch?v=...`, mais importação opcional rápida de itens já existentes em `data/noticias_youtube.json`) e das **Pílulas Táticas da Faixa "Pulso dos Shorts RoM"** (texto, link interno validado ou URL, estilo de cor e ordem).
- **Arquivos Alvo (Backend):** `api/routes_v2.py`, `functions/api/pilulas-shorts.js`, `data/pilulas_shorts.json`
- **Arquivos Alvo (Frontend):** `admin/index.html`, `ui-v2-2.js`, `index.html`, `200.html`

---

## 2. Especificação de Dados e Persistência (`data/pilulas_shorts.json`)

O arquivo `data/pilulas_shorts.json` (e espelho opcional na tabela `estado_pipeline` com `chave = "pilulas_shorts"` quando banco disponível) armazena a configuração:

```json
{
  "ok": true,
  "atualizado_em": "2026-11-28T16:15:00Z",
  "config": {
    "vitrine_ativa": true,
    "faixa_pulso_ativa": true,
    "usar_fallback_youtube": true,
    "titulo_vitrine": "Pílulas & Shorts Geopolíticos",
    "subtitulo_vitrine": "Análises de 60s do canal oficial RoM",
    "label_faixa_pulso": "PULSO DOS SHORTS RoM:"
  },
  "shorts": [
    {
      "id": "ps-1",
      "video_id": "Nxt_bW957tc",
      "titulo": "PÉ-DE-MEIA PARA TODO O ENSINO MÉDIO E PÉ-DE-MEIA UNIVERSITÁRIO",
      "canal": "Canal Gov / Planalto",
      "categoria": "POLÍTICA",
      "url": "https://www.youtube.com/shorts/Nxt_bW957tc",
      "thumbnail": "https://i.ytimg.com/vi/Nxt_bW957tc/hqdefault.jpg",
      "ordem": 1,
      "destaque": true,
      "ativo": true,
      "criado_em": "2026-11-28T16:00:00Z"
    }
  ],
  "pilulas_faixa": [
    {
      "id": "pf-1",
      "texto": "🇺🇦 GUERRA NA UCRÂNIA • DOSSIÊ PERMANENTE ⚠️",
      "href": "/guerra-ucrania",
      "estilo": "default",
      "icone": "",
      "ordem": 1,
      "ativo": true
    },
    {
      "id": "pf-2",
      "texto": "🇧🇷 ECONOMIA & SUPERÁVIT • PULSO DE MERCADO 📈",
      "href": "/economia",
      "estilo": "emerald",
      "icone": "",
      "ordem": 2,
      "ativo": true
    },
    {
      "id": "pf-3",
      "texto": "31+ VEÍCULOS • COMPARE VIÉS E / I / D",
      "href": "/radar",
      "estilo": "cyan",
      "icone": "/rodando-o-mundo-icones-512px/dossier.png",
      "ordem": 3,
      "ativo": true
    }
  ]
}
```

### Regras de Validação de Rotas Internas (Regra 11 do `GEMINI.md`)
- Em `pilulas_faixa`, todo `href` interno (iniciado por `/`) deve ser validado contra o catálogo de rotas válidas do site (`sitemap.xml` / rotas estáticas como `/guerra-ucrania`, `/economia`, `/radar`, `/dossies`, `/politica`, `/clima`, `/tecnologia`, `/eleicoes`, `/cultura`, `/saude`, `/esportes`, `/ultimas-noticias`, `/resumo-do-dia`, `/entenda`, `/comparar`, `/sobre`, `/clube`, `/parcerias`, `/curadoria` ou dossiês existentes em `data/dossies.json`).

---

## 3. Endpoints Backend (`api/routes_v2.py` e `functions/api/pilulas-shorts.js`)

### 3.1. Leitura Pública / Admin
- **Endpoints:**
  - `GET /v2/pilulas-shorts` (FastAPI público)
  - `GET /v2/admin/pilulas-shorts` (FastAPI admin com `Depends(verificar_admin_token)`)
  - `GET /api/pilulas-shorts` (Cloudflare/Netlify Function em `functions/api/pilulas-shorts.js` que lê `data/pilulas_shorts.json` e faz fallback seguro)
- **Query Params:** `_t` (timestamp opcional para cache-busting)
- **Headers Obrigatórios:**
  - `Content-Type: application/json; charset=utf-8`
  - `Cache-Control: no-store, no-cache, must-revalidate`
- **Response Schema (HTTP 200):**
  - Retorna o objeto completo (`ok`, `atualizado_em`, `config`, `shorts`, `pilulas_faixa`, além de `sugestoes_youtube` no endpoint admin contendo os últimos vídeos de `data/noticias_youtube.json` para importação rápida com 1 clique).

### 3.2. Salvar Configuração Completa ou Item (Admin FastAPI)
- **Endpoint:** `PUT /v2/admin/pilulas-shorts`
- **Auth:** `Depends(verificar_admin_token)`
- **Body Schema (Pydantic v2):**
  - Aceita `{ "config": {...}, "shorts": [...], "pilulas_faixa": [...] }`.
  - Normaliza URLs do YouTube (`youtube.com/shorts/<ID>`, `watch?v=<ID>`, `youtu.be/<ID>`), preenche `video_id` e `thumbnail` (`https://i.ytimg.com/vi/<ID>/hqdefault.jpg`) automaticamente caso `thumbnail` não seja enviado.
  - Valida links internos de `pilulas_faixa` conforme a Regra 11 do `GEMINI.md`.
  - Salva em `data/pilulas_shorts.json` (e no banco `estado_pipeline` se disponível).
- **Endpoint Auxiliar de Adição/Edição Rápida de Short:** `POST /v2/admin/pilulas-shorts/short`
  - Recebe um item de short (`id` opcional, `url`, `titulo`, `canal`, `categoria`, `thumbnail` opcional, `ordem`, `destaque`, `ativo`), insere ou atualiza em `data/pilulas_shorts.json` e retorna o payload atualizado.
- **Endpoint Auxiliar de Exclusão de Short:** `DELETE /v2/admin/pilulas-shorts/short/{short_id}`
  - Remove o item pelo `id` ou `video_id` e retorna o payload atualizado.

---

## 4. Elementos DOM e Comportamento no Frontend

### 4.1. Painel Admin (`admin/index.html`)
1. **Menu Lateral (`#admin-nav` -> grupo `Conteúdo`):**
   - Novo link:
     ```html
     <a class="admin-nav-link" href="#admin-section-pilulas-shorts" data-nav-target="admin-section-pilulas-shorts">
       <span>Pílulas &amp; Shorts</span><span class="admin-nav-count" id="nav-count-pilulas-shorts" title="Shorts e pílulas ativos">0</span>
     </a>
     ```
2. **Aba Rápida no Radar Editorial (`#radar-tabs`):**
   - Novo botão de aba ao lado de `🎬 Vídeos`:
     ```html
     <button class="admin-tab" type="button" role="tab" aria-selected="false" data-radar-tab="pilulas_shorts">
       ⚡ Pílulas &amp; Shorts <span id="radar-count-tab-pilulas-shorts">0</span>
     </button>
     ```
   - Ao clicar nessa aba no Radar Editorial, exibe uma barra/painel rápido (`#radar-pilulas-shorts-box`) mostrando os Shorts e Pílulas ativos com botões para adicionar rapidamente, importar um vídeo do feed para Pílulas & Shorts ou ir direto para a seção completa `#admin-section-pilulas-shorts`.
3. **Seção Dedicada `#admin-section-pilulas-shorts` (dentro de `#admin-group-conteudo`):**
   - **Sub-abas internas:**
     1. `🎬 Vitrine de Shorts (60s)` (`#tab-ps-shorts`):
        - Formulário para cadastrar/editar manualmente um Short/Pílula em vídeo:
          - Link do YouTube Short/Vídeo (`#ps-short-url`) com auto-preenchimento de ID e miniatura
          - Título (`#ps-short-titulo`)
          - Tag / Categoria (`#ps-short-categoria`, ex: `GEOPOLÍTICA`, `ANÁLISE`, `ECONOMIA`, `DEFESA`, `URGENTE`)
          - Canal (`#ps-short-canal`, default `Canal RoM`)
          - URL da Thumbnail opcional (`#ps-short-thumb`)
          - Ordem (`#ps-short-ordem`)
          - Checkboxes: `Destaque` (`#ps-short-destaque`) e `Ativo` (`#ps-short-ativo`)
          - Botões: `Salvar Short na Vitrine` e `Limpar`
        - Seletor rápido "Importar do Feed YouTube": lista vídeos recentes de `noticias_youtube.json` para transformar em Short da vitrine com 1 clique.
        - Tabela/Grid dos Shorts cadastrados com preview da miniatura, título, tag, canal, ordem, switch ativo/inativo, botão Editar, Subir/Descer ordem e Excluir.
     2. `💊 Faixa "Pulso dos Shorts RoM"` (`#tab-ps-faixa`):
        - Formulário e lista editável das pílulas táticas (`#v22-shorts-showcase`):
          - Texto da pílula (ex: `🇺🇦 GUERRA NA UCRÂNIA • DOSSIÊ PERMANENTE ⚠️`)
          - Link de destino (`href`, com seletor de rotas internas válidas como `/guerra-ucrania`, `/economia`, `/radar`, `/dossies`, etc.)
          - Cor/Estilo (`default` âmbar/vermelho, `emerald` verde, `cyan` azul)
          - Ordem e status `Ativo`
          - Botões para Adicionar, Editar, Reordenar, Ativar/Desativar e Excluir.
     3. `⚙️ Configurações da Vitrine` (`#tab-ps-config`):
        - Switches: Exibir vitrine `Pílulas & Shorts Geopolíticos` (`vitrine_ativa`), Exibir faixa `Pulso dos Shorts RoM` (`faixa_pulso_ativa`), Usar fallback automático do YouTube quando não houver shorts manuais (`usar_fallback_youtube`), Título e Subtítulo customizáveis.
   - Botão global `💾 Salvar e Publicar Pílulas & Shorts` que persiste via `PUT /v2/admin/pilulas-shorts` (e salva espelho em `localStorage.setItem('rom_pilulas_shorts_cache', ...)` com invalidação de cache).

### 4.2. Site Público (`ui-v2-2.js`, `index.html`, `200.html`)
- Em `ui-v2-2.js`:
  - `initShortsCarousel()` passa a consultar primeiro `/v2/pilulas-shorts?_t=...` (com fallback para `/data/pilulas_shorts.json` e depois `/data/noticias_youtube.json`).
  - Renderiza os Shorts ativos ordenados por `destaque` e `ordem` na vitrine `#rom-shorts-section` (respeitando `config.vitrine_ativa`, `config.titulo_vitrine` e `config.subtitulo_vitrine`).
  - Atualiza dinamicamente a faixa `#v22-shorts-showcase` (`.v22-shorts-tags-list`) com as `pilulas_faixa` ativas ordenadas por `ordem` (respeitando `config.faixa_pulso_ativa` e `config.label_faixa_pulso`).
