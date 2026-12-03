"""Testes de Validação da Automação de Pílulas e Shorts — Rodando o Mundo."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from fastapi import FastAPI
from fastapi.testclient import TestClient

import scripts.atualizar_pilulas_shorts as ps_auto
from api.routes_v2 import (
    _ROTAS_INTERNAS_PILULAS_VALIDAS,
    get_db,
    router,
    validar_href_pilula_faixa,
    verificar_admin_token,
)


class TestPilulasShortsAutomacao(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router)
        self.app.dependency_overrides[get_db] = lambda: None
        self.app.dependency_overrides[verificar_admin_token] = lambda: None
        self.client = TestClient(self.app)

    def test_atualizar_pilulas_shorts_execucao(self):
        """Testa se a execução da automação gera um payload válido e completo."""
        payload = ps_auto.atualizar_pilulas_shorts(dry_run=True, verbose=False)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["modo"], "100%_automatico")
        self.assertIn("atualizado_em", payload)
        self.assertGreaterEqual(len(payload["shorts"]), 5)
        self.assertGreaterEqual(len(payload["pilulas_faixa"]), 4)

        # Testa se os shorts possuem campos essenciais e não repetem canal
        canais = []
        for s in payload["shorts"]:
            self.assertTrue(s["video_id"], f"Short sem video_id: {s}")
            self.assertTrue(s["titulo"], f"Short sem título: {s}")
            self.assertTrue(s["url"].startswith("http"), f"URL inválida: {s}")
            self.assertTrue(s["thumbnail"].startswith("http"), f"Thumbnail inválida: {s}")
            canal_norm = str(s.get("canal") or "").strip().lower()
            if canal_norm:
                canais.append(canal_norm)
        self.assertEqual(len(canais), len(set(canais)), f"Canais repetidos nos shorts: {canais}")

    def test_pilulas_faixa_rotas_validas_regra_11(self):
        """Testa se todas as pílulas geradas apontam para rotas internas comprovadamente válidas (Regra 11)."""
        pilulas = ps_auto.gerar_pilulas_faixa_dinamicas()
        self.assertGreaterEqual(len(pilulas), 4)

        # A primeira deve ser a permanente de Ucrânia
        self.assertIn("UCRÂNIA", pilulas[0]["texto"].upper())
        self.assertEqual(pilulas[0]["href"], "/guerra-ucrania")

        # Todas as rotas devem passar na validação estrita sem levantar exceção
        for p in pilulas:
            href = p["href"]
            self.assertTrue(href.startswith("/"), f"Rota não inicia com barra: {href}")
            rota_limpa = href.split("?")[0].rstrip("/") or "/"
            self.assertIn(
                rota_limpa,
                _ROTAS_INTERNAS_PILULAS_VALIDAS,
                f"Rota interna '{href}' viola a Regra 11 do GEMINI.md!"
            )

    def test_endpoint_publico_pilulas_shorts(self):
        """Testa o endpoint público /v2/pilulas-shorts do FastAPI."""
        resp = self.client.get("/v2/pilulas-shorts")
        self.assertEqual(resp.status_code, 200)
        dados = resp.json()
        self.assertTrue(dados["ok"])
        self.assertIn("shorts", dados)
        self.assertIn("pilulas_faixa", dados)
        self.assertGreaterEqual(len(dados["shorts"]), 5)
        canais = [
            str(s.get("canal") or "").strip().lower()
            for s in dados["shorts"]
            if str(s.get("canal") or "").strip()
        ]
        self.assertEqual(len(canais), len(set(canais)), f"Canais repetidos em /v2/pilulas-shorts: {canais}")

    def test_paridade_html_shorts(self):
        """Verifica a paridade de elementos de pílulas e shorts entre index.html e 200.html."""
        index_txt = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
        spa_txt = (ROOT_DIR / "200.html").read_text(encoding="utf-8")

        self.assertIn('id="rom-shorts-section"', index_txt)
        self.assertIn('id="rom-shorts-section"', spa_txt)
        self.assertIn('id="v22-shorts-showcase"', index_txt)
        self.assertIn('id="v22-shorts-showcase"', spa_txt)


if __name__ == "__main__":
    unittest.main()
