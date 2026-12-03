"""
Orquestrador Principal: Radar de NotÃ­cias & Briefing Editorial + API FastAPI (Motor V2)
Fluxo CLI: Coleta -> Filtro -> AnÃ¡lise IA -> PublicaÃ§Ã£o -> HistÃ³rico
Fluxo API: uvicorn main:app --reload --port 8000 (inclui rotas V1/V2 de api.routes_v2)
"""
import sys
import time
from dotenv import load_dotenv

# Carrega variÃ¡veis do arquivo .env local se existir
load_dotenv()

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response

from api.routes_v2 import router as router_v2
from api.routes_dossies import router as router_dossies
from redacao_v2.pulso_noticias_quentes import registrar_auditoria_execucao
from src.collector import collect_new_items
from src.analyst import analyze_item
from src.estado_db import obter_database_url
from src.publisher import publish_cards, update_history
import psycopg
try:
    from sinal_agente import agente_ativo
except ImportError:
    from contextlib import nullcontext as agente_ativo

app = FastAPI(
    title="API Rodando o Mundo â€” Motor Editorial V2 & Pulso 30m",
    version="2.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://www.rodandoomundo.com.br",
        "https://rodandoomundo.com.br",
        "http://localhost:3000",
        "http://localhost:5500",
        "http://localhost:8000",
        "http://localhost:8080",
        "http://127.0.0.1:5500",
        "http://127.0.0.1:8000",
        "null",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    allow_private_network=True,
)

app.include_router(router_v2)
app.include_router(router_dossies)


@app.api_route("/health", methods=["GET", "HEAD"])
def health():
    return {"ok": True, "motor": "v2.2"}


@app.get("/", include_in_schema=False)
def root_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/admin")


@app.get("/styles.css", include_in_schema=False)
def serve_styles_css():
    css_file = Path(__file__).resolve().parent / "styles.css"
    if css_file.is_file():
        return FileResponse(css_file, media_type="text/css", headers={"Cache-Control": "no-cache, must-revalidate"})
    return Response(status_code=404)


@app.get("/favicon.svg", include_in_schema=False)
def serve_favicon_svg():
    fav_file = Path(__file__).resolve().parent / "favicon.svg"
    if fav_file.is_file():
        return FileResponse(fav_file, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
    return Response(status_code=404)


@app.get("/admin", include_in_schema=False)
@app.get("/admin/", include_in_schema=False)
def admin_lite_page():
    admin_html = Path(__file__).resolve().parent / "admin" / "index.html"
    if admin_html.is_file():
        return FileResponse(admin_html, headers={"Cache-Control": "no-cache, must-revalidate"})
    return Response(status_code=404)


def _registrar_falha_auditoria_ciclo(db_url: str, erro: str) -> None:
    """Auditoria obrigatÃ³ria em falhas do ciclo editorial (pipeline nunca silencioso)."""
    if not db_url:
        return
    try:
        with psycopg.connect(db_url, connect_timeout=5, prepare_threshold=None) as conn:
            registrar_auditoria_execucao(
                conn,
                job_nome="ciclo_completo_radar",
                recurso_chave="ciclo_completo_radar",
                status="falha",
                erro_detalhe=str(erro)[:500],
            )
    except Exception:
        pass


def run_pipeline():
    with agente_ativo("pipeline_principal"):
        _run_pipeline_impl()


def _run_pipeline_impl():
    print("=" * 65)
    print("ðŸš€ INICIANDO RADAR DE NOTÃCIAS & BRIEFING EDITORIAL")
    print("=" * 65)

    start_time = time.time()
    db_url = obter_database_url()

    try:
        # 1. Coleta
        print("\n[1/4] Coletando feeds RSS e canais do YouTube...")
        new_items = collect_new_items()
        print(f"      -> {len(new_items)} novo(s) item(ns) encontrado(s) para anÃ¡lise.")

        if not new_items:
            print("\nâœ… Nenhum item inÃ©dito para processar. Pipeline finalizado com economia de API.")
            return

        # 2. AnÃ¡lise com Gemini
        print("\n[2/4] Enviando conteÃºdos para inteligÃªncia editorial (Gemini)...")
        valid_cards = []
        processed_ids = []

        for idx, item in enumerate(new_items, start=1):
            fonte = item.get("fonte_nome")
            cat = item.get("categoria")
            print(f"      [{idx}/{len(new_items)}] Analisando: {fonte} [{cat}]...")

            result = analyze_item(item)

            if not result:
                print("          âš ï¸ Falha ou erro na resposta da IA. Pulando sem marcar no histÃ³rico.")
                time.sleep(4)
                continue

            processed_ids.append(item.get("item_id"))

            if result.get("duplicado") is True:
                print("          ðŸ” Descartado por duplicaÃ§Ã£o semÃ¢ntica recente.")
                time.sleep(4)
                continue

            valid_cards.append(result)
            print(f"          âœ¨ Aprovado: \"{result.get('titulo')}\"")
            time.sleep(4)  # Respeita o limite do Free Tier (15 req/min = 1 a cada 4s)

        # 3. PublicaÃ§Ã£o e Webhook
        print(f"\n[3/4] Publicando {len(valid_cards)} card(s) aprovado(s)...")
        novos_publicados = publish_cards(valid_cards)
        print(f"      -> {novos_publicados} card(s) gravado(s) em data/feed_output.json.")

        # 4. AtualizaÃ§Ã£o de HistÃ³rico
        print("\n[4/4] Atualizando histÃ³rico de IDs processados...")
        update_history(processed_ids)
        print(f"      -> {len(processed_ids)} ID(s) marcado(s) como visto(s).")

        elapsed = round(time.time() - start_time, 2)
        print("\n" + "=" * 65)
        print(f"ðŸŽ‰ CICLO CONCLUÃDO EM {elapsed}s | Publicados: {novos_publicados} | Ignorados: {len(processed_ids) - len(valid_cards)}")
        print("=" * 65)
    except Exception as exc:
        _registrar_falha_auditoria_ciclo(db_url, str(exc))
        try:
            from src.notifier import send_discord_system_alert

            send_discord_system_alert(
                "ðŸš¨ Falha CrÃ­tica no Pipeline do Radar",
                f"O ciclo do Radar encontrou um erro inesperado:\n`{str(exc)[:800]}`",
                nivel="critico",
            )
        except Exception:
            pass
        raise


if __name__ == "__main__":
    run_pipeline()
