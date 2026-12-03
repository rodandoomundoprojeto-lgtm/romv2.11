#!/usr/bin/env python3
"""Normaliza o bloco de scripts canonico (app.js + ui-v2-2.js) em todas as paginas.

Fonte unica de verdade: config/seo.json. Uso:
  python scripts/build_seo.py           # normaliza (escreve) os arquivos
  python scripts/build_seo.py --check   # nao escreve; sai 1 se algum arquivo divergir
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config" / "seo.json"

EXCLUDE_DIRS = {
    ".git",
    ".github",
    ".agents",
    ".antigravity",
    ".pytest_cache",
    "node_modules",
    "_backups",
    "admin",
    "curadoria",
    "docs",
    "functions",
    "migrations",
    "redacao_v2",
    "src",
    "tests",
    "vendor",
    "workers",
}


def _read(path: Path) -> str:
    with open(path, "r", encoding="utf-8", newline="") as fh:
        return fh.read()


def _write(path: Path, text: str) -> None:
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    app_js = data["app_js"]
    ui_js = data["ui_js"]
    if not app_js.startswith("/app.js?"):
        raise ValueError(f"app_js invalido em config/seo.json: {app_js}")
    if not ui_js.startswith("/ui-v2-2.js?"):
        raise ValueError(f"ui_js invalido em config/seo.json: {ui_js}")
    return {"app_js": app_js, "ui_js": ui_js}


def discover_pages() -> list[Path]:
    pages: list[Path] = []
    for path in sorted(ROOT.rglob("*.html")):
        rel = path.relative_to(ROOT)
        if any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        pages.append(path)
    return pages


def _is_app_line(stripped: str) -> bool:
    return stripped.startswith('<script src="/app.js') and stripped.endswith("</script>")


def _is_ui_line(stripped: str) -> bool:
    return stripped.startswith('<script src="/ui-v2-2.js') and stripped.endswith("</script>")


def _split_ending(line: str) -> tuple[str, str]:
    body = line.rstrip("\r\n")
    return body, line[len(body):]


def normalize_text(text: str, app_js: str, ui_js: str) -> tuple[str, bool]:
    lines = text.splitlines(keepends=True)
    out: list[str] = []
    changed = False
    i = 0
    while i < len(lines):
        line = lines[i]
        body, ending = _split_ending(line)
        stripped = body.strip()
        if _is_app_line(stripped):
            indent = body[: len(body) - len(body.lstrip())]
            canonical_app = f'<script src="{app_js}" defer></script>'
            if stripped != canonical_app:
                changed = True
            out.append(f"{indent}{canonical_app}{ending}")
            nxt_body, nxt_ending = ("", "")
            has_ui = i + 1 < len(lines)
            if has_ui:
                nxt_body, nxt_ending = _split_ending(lines[i + 1])
                has_ui = _is_ui_line(nxt_body.strip())
            canonical_ui = f'<script src="{ui_js}" defer></script>'
            if has_ui:
                nindent = nxt_body[: len(nxt_body) - len(nxt_body.lstrip())]
                if nxt_body.strip() != canonical_ui:
                    changed = True
                out.append(f"{nindent}{canonical_ui}{nxt_ending}")
                i += 2
                continue
            out.append(f"{indent}{canonical_ui}{ending}")
            changed = True
            i += 1
            continue
        out.append(line)
        i += 1
    return "".join(out), changed


def process(check: bool) -> int:
    cfg = load_config()
    app_js = cfg["app_js"]
    ui_js = cfg["ui_js"]
    divergentes: list[str] = []
    for path in discover_pages():
        original = _read(path)
        if "/app.js" not in original:
            continue
        normalized, changed = normalize_text(original, app_js, ui_js)
        if not changed:
            continue
        divergentes.append(str(path.relative_to(ROOT)).replace("\\", "/"))
        if not check:
            _write(path, normalized)

    if not divergentes:
        print("OK: todos os scripts canonicos consistentes.")
        return 0

    verb = "divergente(s)" if check else "normalizado(s)"
    for rel in divergentes:
        print(f"  {verb}: {rel}")
    if check:
        print("\nExecute 'python scripts/build_seo.py' para normalizar e refaca o deploy.")
        return 1
    print(f"\n{len(divergentes)} arquivo(s) normalizado(s).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Normaliza scripts canonicos das paginas.")
    parser.add_argument("--check", action="store_true", help="Apenas verifica, nao escreve.")
    args = parser.parse_args()
    return process(check=args.check)


if __name__ == "__main__":
    sys.exit(main())