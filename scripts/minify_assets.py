#!/usr/bin/env python3
"""Gera versões minificadas (.min.js / .min.css) dos assets principais usando esbuild."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ASSETS = [
    ("app.js", "app.min.js"),
    ("ui-v2-2.js", "ui-v2-2.min.js"),
    ("styles.css", "styles.min.css"),
    ("design-system-v2_2.css", "design-system-v2_2.min.css"),
]


def _npx_cmd() -> list[str]:
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if npx:
        return [npx, "--yes", "esbuild"]
    return ["npx", "--yes", "esbuild"]


def minify_all(root: Path | None = None) -> list[tuple[str, int, int]]:
    base = Path(root) if root else Path(__file__).resolve().parent.parent
    cmd_base = _npx_cmd()
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    results: list[tuple[str, int, int]] = []

    for src_name, dst_name in ASSETS:
        src = base / src_name
        dst = base / dst_name
        if not src.exists():
            continue
        cmd = [*cmd_base, str(src), "--minify", f"--outfile={dst}"]
        proc = subprocess.run(
            cmd,
            cwd=str(base),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=flags,
            timeout=60,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Falha ao minificar {src_name}: {proc.stderr or proc.stdout}")
        results.append((dst_name, src.stat().st_size, dst.stat().st_size))
    return results


if __name__ == "__main__":
    for name, before, after in minify_all():
        pct = ((before - after) / before * 100) if before else 0.0
        print(f"[OK] {name}: {before:,} B -> {after:,} B (-{pct:.1f}%)")
