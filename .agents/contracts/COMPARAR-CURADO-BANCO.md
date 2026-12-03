# Contrato de Dados — COMPARAR-CURADO-BANCO

A página `/comparar` passa a listar/comparar **somente assuntos já apurados e curados no banco** com cobertura de **>= 2 veículos distintos**. A busca ao vivo em RSS (`/api/busca-assunto`) passa a ser opt-in (botão).

## Endpoint
`GET /v2/comparar-curados` (FastAPI; proxy `/v2/*` no `_worker.js`)

| Param | Tipo | Descrição |
|---|---|---|
| `q` | string opcional | Termo; busca ponderada (frase exata > todos os termos > termos parciais > nº veículos/recência). Sem filtro rígido `every`. |
| `pais` | `BR`/`US`/`EU`/`GLOBAL` (ou ISO-2) | Escopo (default `BR`). `GLOBAL` = sem filtro. |
| `limit` | int 1–50 (default 20) | |
| `_t` | string | cache-busting |

Headers: `Cache-Control: no-store, no-cache, must-revalidate`.

## Fontes
1. `ai_eventos` + `ai_coberturas_por_veiculo` (+ `ai_conteudos_gerados`, `ai_evidencias`) — status `ativo`, `publicado`, `aguardando_revisao`.
2. `ai_noticias_quentes` — mesmos status, com `>= 2` veículos distintos em `veiculos_origem`.
Respeita `ai_fontes_referencia.exibicao_permitida` (manchete original só se `manchete_sintese_e_link`; senão usa `enfoque_identificado`).

## Resposta
```json
{
  "ok": true, "fonte": "banco_curado", "query": "cni", "pais": "BR",
  "totalEventos": 1,
  "eventos": [{
    "slug": "...", "titulo": "...", "resumo": "...", "categoria": "...",
    "paises_envolvidos": ["BR"], "atualizado_em": "...", "origem_tabela": "ai_eventos|ai_noticias_quentes",
    "totalVeiculos": 3, "relevancia": 120,
    "consensoFactual": ["..."],
    "grupos": [{
      "veiculo": "G1", "dominio": "g1.globo.com", "urlVeiculo": "https://g1.globo.com", "vies": "I", "pais": "BR",
      "artigos": [{"titulo": "...", "resumo": "...", "enfoque": "...", "url": "https://...", "publicadoEm": "...", "aderencia": "exato"}]
    }]
  }]
}
```
`vies` é placeholder `I`; o frontend o resolve via base de veículos (`lookupOutletMetaByNameOrDomain`). Só URLs `http(s)` reais são retornadas.
