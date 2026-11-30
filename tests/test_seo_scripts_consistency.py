import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_seo  # noqa: E402


def _read(path: Path) -> str:
    return build_seo._read(path)


def test_paginas_com_app_js_carregam_scripts_canonicos():
    cfg = build_seo.load_config()
    app_js = cfg["app_js"]
    ui_js = cfg["ui_js"]
    pages = [p for p in build_seo.discover_pages() if "/app.js" in _read(p)]
    assert pages, "Nenhuma pagina que carrega app.js encontrada."
    faltando: list[str] = []
    for path in pages:
        text = _read(path)
        rel = str(path.relative_to(ROOT)).replace("\\", "/")
        if f'<script src="{app_js}"></script>' not in text:
            faltando.append(f"{rel}: app.js canonico ausente")
        if f'<script src="{ui_js}" defer></script>' not in text:
            faltando.append(f"{rel}: ui-v2-2.js canonico ausente")
    assert not faltando, "\n".join(faltando)


def test_nenhuma_pagina_usa_versao_stale_de_app_js():
    cfg = build_seo.load_config()
    app_js = cfg["app_js"]
    stale: list[str] = []
    for path in build_seo.discover_pages():
        text = _read(path)
        if "/app.js" not in text:
            continue
        rel = str(path.relative_to(ROOT)).replace("\\", "/")
        for line in text.splitlines():
            s = line.strip()
            if s.startswith('<script src="/app.js') and s != f'<script src="{app_js}"></script>':
                stale.append(f"{rel}: {s}")
    assert not stale, "\n".join(stale)


def test_gerador_e_idempotente():
    cfg = build_seo.load_config()
    app_js = cfg["app_js"]
    ui_js = cfg["ui_js"]
    for path in build_seo.discover_pages():
        text = _read(path)
        if "/app.js" not in text:
            continue
        normalized, changed = build_seo.normalize_text(text, app_js, ui_js)
        rel = str(path.relative_to(ROOT)).replace("\\", "/")
        assert not changed, f"{rel}: divergente do bloco canonico (rode build_seo.py)"


def test_radar_tem_markup_de_pilulas_e_shorts():
    radar = ROOT / "radar" / "index.html"
    text = _read(radar)
    faltando = []
    if 'id="rom-shorts-track"' not in text:
        faltando.append('radar/index.html: #rom-shorts-track ausente (initShortsCarousel aborta)')
    if 'id="v22-shorts-showcase"' not in text:
        faltando.append('radar/index.html: #v22-shorts-showcase ausente (pilulas nao renderizam)')
    assert not faltando, "\n".join(faltando)