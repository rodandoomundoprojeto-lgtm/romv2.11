# Contrato de Integração Full-Stack: FEAT-PILULAS-SHORTS-AUTOMACAO

## 1. Contexto e Objetivo
- **ID da Tarefa:** `FEAT-PILULAS-SHORTS-AUTOMACAO`
- **Resumo:** Automatizar integralmente a atualização periódica (cadência de 30m) da vitrine **"Pílulas & Shorts Geopolíticos"** (`#rom-shorts-section`) e da faixa tática **"Pulso dos Shorts RoM"** (`#v22-shorts-showcase`):
  1. **Vitrine 100% Automática:** A vitrine consumirá sempre os Shorts/Vídeos mais recentes coletados pelo robô RSS do YouTube (`data/noticias_youtube.json`), com identificação refinada de Shorts e ordenação por recência.
  2. **Pílulas Táticas Vivas:** A faixa exibirá 1 pílula permanente prioritária de dossiê + 3 pílulas dinâmicas extraídas automaticamente dos tópicos com maior urgência/relevância das últimas 2 horas de `data/feed_output.json` e `ai_noticias_quentes`, com validação estrita de rotas internas (Regra 11 do `GEMINI.md`).
  3. **Script de Geração e Sincronização:** Script dedicado `scripts/atualizar_pilulas_shorts.py` acionado no pipeline de 30m (`.github/workflows/radar.yml`), incluído no `sync_generated_data.sh` e em `export_db_to_assets.py`.
  4. **Frontend com Invalidação de Cache:** `ui-v2-2.js` consome o feed dinâmico sem travar em listas estáticas obsoletas, com suporte a cache-busting `_t=Date.now()`.
- **Arquivos Alvo (Backend):**
  - `scripts/atualizar_pilulas_shorts.py` [NEW]
  - `scripts/sync_generated_data.sh` [MODIFY]
  - `scripts/export_db_to_assets.py` [MODIFY]
  - `.github/workflows/radar.yml` [MODIFY]
  - `functions/api/pilulas-shorts.js` [MODIFY]
  - `api/routes_v2.py` [MODIFY]
- **Arquivos Alvo (Frontend):**
  - `ui-v2-2.js` [MODIFY]
  - `index.html` e `200.html` [MODIFY se necessário para paridade]
- **Arquivos Alvo (QA):**
  - `tests/test_pilulas_shorts_automacao.py` [NEW]

---

## 2. Estrutura do Payload (`data/pilulas_shorts.json`)
```json
{
  "ok": true,
  "modo": "100%_automatico",
  "atualizado_em": "2026-11-29T13:50:00Z",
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
      "id": "ps-mU5deDu9FXU",
      "video_id": "mU5deDu9FXU",
      "titulo": "COP31 TERMINA EM FRACASSO HISTÓRICO...",
      "canal": "Parabólica",
      "categoria": "GEOPOLÍTICA",
      "url": "https://www.youtube.com/watch?v=mU5deDu9FXU",
      "thumbnail": "https://i.ytimg.com/vi/mU5deDu9FXU/hqdefault.jpg",
      "ordem": 1,
      "destaque": false,
      "ativo": true,
      "criado_em": "2026-11-29T13:40:00Z"
    }
  ],
  "pilulas_faixa": [
    {
      "id": "pf-permanente-1",
      "texto": "🇺🇦 GUERRA NA UCRÂNIA • DOSSIÊ PERMANENTE ⚠️",
      "href": "/guerra-ucrania",
      "estilo": "default",
      "icone": "",
      "ordem": 1,
      "ativo": true
    },
    {
      "id": "pf-dinamica-2",
      "texto": "🇧🇷 BANCO CENTRAL & SELIC • PULSO QUENTE 🔥",
      "href": "/economia",
      "estilo": "emerald",
      "icone": "",
      "ordem": 2,
      "ativo": true
    }
  ]
}
```

---

## 3. Critérios de Aceite
1. Executar `python scripts/atualizar_pilulas_shorts.py` atualiza `data/pilulas_shorts.json` com data ISO recente (`atualizado_em` atual).
2. Os 8 a 10 shorts na lista `shorts` são os mais recentes de `data/noticias_youtube.json`, sem vídeos estáticos obsoletos.
3. As `pilulas_faixa` contêm 1 item permanente e 3 itens dinâmicos derivados de `data/feed_output.json`, com todas as rotas internas testadas e válidas (sem 404).
4. `ui-v2-2.js` renderiza os itens novos na vitrine `#rom-shorts-section` e as pílulas novas na faixa `#v22-shorts-showcase`.
5. `radar.yml` e `sync_generated_data.sh` incluem `data/pilulas_shorts.json` para que o Netlify CDN receba a versão gerada a cada 30 minutos.
