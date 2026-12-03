#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Atualizador Automático de Pílulas & Shorts (Cadência de 30m) — Rodando o Mundo.

Responsabilidades:
  1. Carregar os vídeos e shorts mais recentes de data/noticias_youtube.json.
  2. Filtrar e ordenar os 10 melhores itens (priorizando Shorts reais / vídeos curtos e recência).
  3. Gerar as 4 pílulas táticas da faixa:
       - Pílula 1: Permanente / Dossiê Estratégico (Guerra na Ucrânia ou Dossiê ativo).
       - Pílulas 2, 3 e 4: Dinâmicas, extraídas dos temas mais quentes e urgentes de data/feed_output.json.
  4. Validar estritamente todas as rotas internas conforme a Regra 11 do GEMINI.md.
  5. Gravar atomicamente em data/pilulas_shorts.json e sincronizar no PostgreSQL (ai_pipeline_state) se disponível.
"""
import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

try:
    from dotenv import load_dotenv
    load_dotenv(ROOT_DIR / ".env")
except ImportError:
    pass

NOTICIAS_YT_PATH = ROOT_DIR / "data" / "noticias_youtube.json"
FEED_OUTPUT_PATH = ROOT_DIR / "data" / "feed_output.json"
PILULAS_SHORTS_PATH = ROOT_DIR / "data" / "pilulas_shorts.json"

ROTAS_OFICIAIS_VALIDAS = {
    "/",
    "/guerra-ucrania",
    "/economia",
    "/radar",
    "/dossies",
    "/politica",
    "/politica/brasil",
    "/geopolitica",
    "/clima",
    "/tecnologia",
    "/eleicoes",
    "/cultura",
    "/saude",
    "/esportes",
    "/ultimas-noticias",
    "/resumo-do-dia",
    "/entenda",
    "/comparar",
    "/sobre",
    "/clube",
    "/parcerias",
    "/curadoria",
    "/tarifas-eua",
    "/crise-oriente-medio",
}

_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_YOUTUBE_URL_PATTERNS = (
    re.compile(r"(?:youtube\.com/shorts/|youtu\.be/|youtube\.com/embed/|youtube\.com/v/)([A-Za-z0-9_-]{11})"),
    re.compile(r"[?&]v=([A-Za-z0-9_-]{11})"),
)


def extrair_video_id(valor: Any) -> str:
    """Extrai video_id de 11 caracteres de qualquer URL ou ID direto."""
    s = str(valor or "").strip()
    if not s:
        return ""
    if _YOUTUBE_ID_RE.match(s):
        return s
    for pat in _YOUTUBE_URL_PATTERNS:
        m = pat.search(s)
        if m:
            return m.group(1)
    return ""


def eh_short(item: Dict[str, Any]) -> bool:
    """Detecta se o item tem indícios claros de formato Short."""
    url = str(item.get("url") or item.get("fonte_url") or "").lower()
    titulo = str(item.get("titulo") or "").lower()
    resumo = str(item.get("resumo") or "").lower()
    if "/shorts/" in url:
        return True
    if "#shorts" in titulo or "#short" in titulo or "#shorts" in resumo or "#short" in resumo:
        return True
    return False


def validar_rota_interna(href: str) -> str:
    """Valida a rota interna conforme a Regra 11 do GEMINI.md, com fallback seguro para /radar."""
    h = str(href or "").strip()
    if not h:
        return "/radar"
    if h.startswith(("http://", "https://")):
        return h
    if not h.startswith("/"):
        h = "/" + h
    sem_query = h.split("?", 1)[0].split("#", 1)[0].rstrip("/") or "/"
    if sem_query in ROTAS_OFICIAIS_VALIDAS:
        return h
    # Prefixo de dossiês ou entenda
    if any(sem_query.startswith(pref) for pref in ("/dossies/", "/entenda/", "/pais/")):
        return h
    return "/radar"


def carregar_shorts_automaticos(limite: int = 10) -> List[Dict[str, Any]]:
    """Carrega os vídeos/shorts mais recentes de data/noticias_youtube.json ordenados por recência."""
    if not NOTICIAS_YT_PATH.is_file():
        return []

    try:
        dados = json.loads(NOTICIAS_YT_PATH.read_text(encoding="utf-8"))
        items = dados.get("items") if isinstance(dados, dict) else []
        if not isinstance(items, list):
            return []
    except Exception as exc:
        print(f"[!] Erro ao ler {NOTICIAS_YT_PATH}: {exc}", file=sys.stderr)
        return []

    candidatos_shorts: List[Dict[str, Any]] = []
    candidatos_videos: List[Dict[str, Any]] = []
    vistos: Set[str] = set()

    for it in items:
        if not isinstance(it, dict):
            continue
        vid = extrair_video_id(it.get("video_id")) or extrair_video_id(it.get("url") or it.get("fonte_url"))
        titulo = str(it.get("titulo") or "").strip()
        if not vid or not titulo or vid in vistos:
            continue
        vistos.add(vid)

        canal = str(it.get("canal") or it.get("fonte_nome") or "Canal RoM").strip()
        cat = str(it.get("categoria") or "GEOPOLÍTICA").strip().upper()
        pub = str(it.get("data_publicacao") or it.get("published_at") or it.get("publicado_em") or "")
        url = str(it.get("url") or it.get("fonte_url") or f"https://www.youtube.com/shorts/{vid}").strip()
        thumb = str(it.get("thumbnail") or it.get("imagem_url") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg").strip()

        obj = {
            "id": f"ps-{vid}",
            "video_id": vid,
            "titulo": titulo,
            "canal": canal,
            "categoria": cat if cat else "GEOPOLÍTICA",
            "url": url,
            "thumbnail": thumb,
            "ordem": 1,
            "destaque": False,
            "ativo": True,
            "criado_em": pub or datetime.now(timezone.utc).isoformat(),
            "_eh_short": eh_short(it),
            "_pub": pub,
        }

        if obj["_eh_short"]:
            candidatos_shorts.append(obj)
        else:
            candidatos_videos.append(obj)

    # Ordenar por data de publicação decrescente
    def _chave_ordem(item: Dict[str, Any]) -> str:
        return str(item.get("_pub") or "")

    candidatos_shorts.sort(key=_chave_ordem, reverse=True)
    candidatos_videos.sort(key=_chave_ordem, reverse=True)

    # Prioriza shorts comprovados e completa com vídeos recentes,
    # garantindo no máximo 1 vídeo por canal enquanto houver diversidade suficiente.
    pool_ordenado = candidatos_shorts + candidatos_videos
    selecionados: List[Dict[str, Any]] = []
    sobras: List[Dict[str, Any]] = []
    canais_vistos: Set[str] = set()

    for item in pool_ordenado:
        canal_norm = str(item.get("canal") or "").strip().lower()
        if canal_norm and canal_norm in canais_vistos:
            sobras.append(item)
            continue
        if canal_norm:
            canais_vistos.add(canal_norm)
        selecionados.append(item)
        if len(selecionados) >= limite:
            break

    # Só completa com vídeos de canais repetidos caso não existam canais distintos suficientes
    if len(selecionados) < limite and sobras:
        for item in sobras:
            selecionados.append(item)
            if len(selecionados) >= limite:
                break

    # Reatribuir a ordem sequencial 1..N
    resultado: List[Dict[str, Any]] = []
    for idx, s in enumerate(selecionados, start=1):
        s_copia = dict(s)
        s_copia["ordem"] = idx
        s_copia.pop("_eh_short", None)
        s_copia.pop("_pub", None)
        resultado.append(s_copia)

    return resultado


def gerar_pilulas_faixa_dinamicas() -> List[Dict[str, Any]]:
    """Gera 1 pílula permanente + 3 pílulas dinâmicas extraídas de feed_output.json."""
    pilulas: List[Dict[str, Any]] = [
        {
            "id": "pf-permanente-1",
            "texto": "🇺🇦 GUERRA NA UCRÂNIA • DOSSIÊ PERMANENTE ⚠️",
            "href": "/guerra-ucrania",
            "estilo": "default",
            "icone": "",
            "ordem": 1,
            "ativo": True,
        }
    ]

    # Carregar notícias do feed para identificar os temas do momento
    cards: List[Dict[str, Any]] = []
    if FEED_OUTPUT_PATH.is_file():
        try:
            raw = json.loads(FEED_OUTPUT_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                cards = raw
        except Exception:
            cards = []

    categorias_vistas: Set[str] = {"guerra"}
    ordem_atual = 2

    # Mapa de templates dinâmicos por categoria com rotas internas oficiais
    templates = {
        "economia": {
            "texto": "🇧🇷 ECONOMIA & MERCADO • PULSO DE HOJE 📈",
            "href": "/economia",
            "estilo": "emerald",
        },
        "politica": {
            "texto": "🏛️ POLÍTICA NACIONAL & PODER • RADAR ⚖️",
            "href": "/politica/brasil",
            "estilo": "cyan",
        },
        "clima": {
            "texto": "🌿 CLIMA & MEIO AMBIENTE • ALERTA VERDE ⚠️",
            "href": "/clima",
            "estilo": "default",
        },
        "geopolitica": {
            "texto": "🌐 GEOPOLÍTICA GLOBAL • 31+ VEÍCULOS 🌍",
            "href": "/radar",
            "estilo": "cyan",
        },
        "tecnologia": {
            "texto": "⚡ TECNOLOGIA & IA • INOVAÇÃO GLOBAL 💡",
            "href": "/tecnologia",
            "estilo": "emerald",
        },
    }

    # Analisar os primeiros 20 cards recentes para detectar tópicos quentes
    for c in cards[:20]:
        cat = str(c.get("categoria") or "").lower().strip()
        if cat in templates and cat not in categorias_vistas:
            info = templates[cat]
            pilulas.append({
                "id": f"pf-dinamica-{cat}",
                "texto": info["texto"],
                "href": validar_rota_interna(info["href"]),
                "estilo": info["estilo"],
                "icone": "",
                "ordem": ordem_atual,
                "ativo": True,
            })
            categorias_vistas.add(cat)
            ordem_atual += 1
            if len(pilulas) >= 4:
                break

    # Fallback se não encontrar categorias suficientes no feed
    fallbacks = [
        {"texto": "🇧🇷 ECONOMIA & MERCADO • PULSO DE HOJE 📈", "href": "/economia", "estilo": "emerald"},
        {"texto": "🌐 31+ VEÍCULOS • COMPARE VIÉS E / I / D", "href": "/radar", "estilo": "cyan"},
        {"texto": "🏛️ POLÍTICA & PODER • ATUALIZAÇÃO AO VIVO ⚖️", "href": "/politica/brasil", "estilo": "default"},
    ]
    for fb in fallbacks:
        if len(pilulas) >= 4:
            break
        pilulas.append({
            "id": f"pf-fallback-{ordem_atual}",
            "texto": fb["texto"],
            "href": validar_rota_interna(fb["href"]),
            "estilo": fb["estilo"],
            "icone": "",
            "ordem": ordem_atual,
            "ativo": True,
        })
        ordem_atual += 1

    return pilulas


def persistir_banco_se_disponivel(payload: Dict[str, Any]) -> bool:
    """Tenta persistir o payload em ai_pipeline_state / estado_pipeline no PostgreSQL."""
    db_url = os.getenv("DATABASE_URL") or os.getenv("CURADORIA_DATABASE_URL")
    if not db_url:
        return False

    try:
        import psycopg
        with psycopg.connect(db_url) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO ai_pipeline_state (chave, payload, updated_at)
                    VALUES ('pilulas_shorts', %s, NOW())
                    ON CONFLICT (chave) DO UPDATE SET
                        payload = EXCLUDED.payload,
                        updated_at = NOW();
                """, (json.dumps(payload, ensure_ascii=False),))
                conn.commit()
                print("[OK] Sincronizado no banco ai_pipeline_state (chave: pilulas_shorts)")
                return True
    except Exception as exc:
        print(f"[AVISO] Falha ao gravar no PostgreSQL (não bloqueante): {exc}", file=sys.stderr)
        return False


def atualizar_pilulas_shorts(dry_run: bool = False, verbose: bool = False) -> Dict[str, Any]:
    """Executa a atualização 100% automática de Pílulas e Shorts."""
    agora_iso = datetime.now(timezone.utc).isoformat()
    shorts = carregar_shorts_automaticos(limite=10)
    pilulas = gerar_pilulas_faixa_dinamicas()

    payload = {
        "ok": True,
        "modo": "100%_automatico",
        "atualizado_em": agora_iso,
        "config": {
            "vitrine_ativa": True,
            "faixa_pulso_ativa": True,
            "usar_fallback_youtube": True,
            "titulo_vitrine": "Pílulas & Shorts Geopolíticos",
            "subtitulo_vitrine": "Análises de 60s do canal oficial RoM",
            "label_faixa_pulso": "PULSO DOS SHORTS RoM:",
        },
        "shorts": shorts,
        "pilulas_faixa": pilulas,
    }

    if verbose or dry_run:
        print(f"[i] Gerados {len(shorts)} shorts e {len(pilulas)} pílulas táticas.")
        for s in shorts:
            print(f"  - [{s['categoria']}] {s['titulo'][:60]} ({s['canal']}) -> {s['url']}")
        for p in pilulas:
            print(f"  * {p['texto']} -> {p['href']}")

    if not dry_run:
        # Gravação atômica em disco
        PILULAS_SHORTS_PATH.parent.mkdir(parents=True, exist_ok=True)
        texto = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=str(PILULAS_SHORTS_PATH.parent), delete=False) as tf:
            tf.write(texto)
            tmp_name = tf.name
        os.replace(tmp_name, PILULAS_SHORTS_PATH)
        print(f"[OK] {PILULAS_SHORTS_PATH} atualizado atomicamente ({len(shorts)} shorts, {len(pilulas)} pílulas).")

        persistir_banco_se_disponivel(payload)

    return payload


def main():
    parser = argparse.ArgumentParser(description="Atualiza Pílulas & Shorts de forma 100% automática.")
    parser.add_argument("--dry-run", action="store_true", help="Apenas simula sem gravar em disco ou banco.")
    parser.add_argument("--verbose", "-v", action="store_true", help="Exibe detalhes da execução.")
    args = parser.parse_args()

    atualizar_pilulas_shorts(dry_run=args.dry_run, verbose=args.verbose)


if __name__ == "__main__":
    main()
