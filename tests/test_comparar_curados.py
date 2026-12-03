"""Testes do endpoint /v2/comparar-curados (regra >= 2 veículos distintos e busca ponderada)."""
import contextlib
from datetime import datetime, timezone

from fastapi import Response

from api import routes_v2 as rv

NOW = datetime(2026, 12, 2, tzinfo=timezone.utc)


class FakeCur:
    def __init__(self, script):
        self.script = script
        self.rows = []

    def execute(self, sql, params=None):
        for chave, linhas in self.script:
            if chave in sql:
                self.rows = linhas
                return
        self.rows = []

    def fetchall(self):
        return self.rows

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeConn:
    def __init__(self, script):
        self.script = script

    def cursor(self, *a, **k):
        return FakeCur(self.script)

    def rollback(self):
        pass


def _conn():
    eventos = [
        {"id": 1, "slug": "cni-industria", "titulo_evento": "CNI projeta alta da indústria", "categoria": "Economia",
         "paises_envolvidos": ["BR"], "updated_at": NOW, "sintese": "Confederação revisa projeção"},
        {"id": 2, "slug": "so-um-veiculo", "titulo_evento": "CNI e outro tema", "categoria": "Economia",
         "paises_envolvidos": ["BR"], "updated_at": NOW, "sintese": "x"},
    ]
    cob = [
        {"event_id": 1, "veiculo_nome": "G1", "pais_veiculo": "BR", "manchete_original": "M1", "enfoque_identificado": "e1",
         "url_original": "https://g1.globo.com/a", "published_at": NOW, "exibicao_permitida": "manchete_sintese_e_link"},
        {"event_id": 1, "veiculo_nome": "Gazeta do Povo", "pais_veiculo": "BR", "manchete_original": "M2", "enfoque_identificado": "e2",
         "url_original": "https://gazetadopovo.com.br/b", "published_at": NOW, "exibicao_permitida": "sintese_e_link"},
        {"event_id": 2, "veiculo_nome": "G1", "pais_veiculo": "BR", "manchete_original": "M3", "enfoque_identificado": "e3",
         "url_original": "https://g1.globo.com/c", "published_at": NOW, "exibicao_permitida": "sintese_e_link"},
    ]
    return FakeConn([("FROM ai_eventos", eventos), ("FROM ai_coberturas_por_veiculo", cob)])


def test_somente_eventos_com_2_veiculos_e_exibicao():
    r = rv.listar_comparar_curados(Response(), q="cni", pais="BR", limit=20, _t=None, conn=_conn())
    assert r["totalEventos"] == 1
    ev = r["eventos"][0]
    assert ev["slug"] == "cni-industria" and ev["totalVeiculos"] == 2
    titulos = {g["veiculo"]: g["artigos"][0]["titulo"] for g in ev["grupos"]}
    assert titulos["G1"] == "M1"          # manchete permitida
    assert titulos["Gazeta do Povo"] == "e2"  # só síntese/enfoque


def test_busca_nao_casa_substring_no_meio_da_palavra():
    assert rv._comparar_pontuar("cni", ["cni"], "Avanço técnico", "tecnica", 2) == 0
    assert rv._comparar_pontuar("cni", ["cni"], "CNI projeta", "", 2) > 100


def test_sem_conexao_retorna_vazio():
    r = rv.listar_comparar_curados(Response(), q=None, pais="BR", limit=5, _t=None, conn=None)
    assert r["ok"] and r["eventos"] == []


def test_camada2_acervo_quando_nada_curado():
    docs = [
        {"canonical_url": "https://g1.globo.com/selic", "titulo_original": "Copom mantém Selic em 15%", "trecho_utilizado": "",
         "published_at": NOW, "fetched_at": NOW, "veiculo": "G1", "pais_iso": "BR", "exibicao": "manchete_sintese_e_link"},
        {"canonical_url": "https://valor.globo.com/x", "titulo_original": "Selic: o que esperar", "trecho_utilizado": "analistas",
         "published_at": NOW, "fetched_at": NOW, "veiculo": "Valor", "pais_iso": "BR", "exibicao": "sintese_e_link"},
        {"canonical_url": "https://g1.globo.com/y", "titulo_original": "Taxa sem relação", "trecho_utilizado": "",
         "published_at": NOW, "fetched_at": NOW, "veiculo": "G1", "pais_iso": "BR", "exibicao": "sintese_e_link"},
    ]
    conn = FakeConn([("FROM ai_documentos_coletados", docs)])
    r = rv.listar_comparar_curados(Response(), q="Selic", pais="BR", limit=20, _t=None, conn=conn)
    assert r["totalEventos"] == 1
    ev = r["eventos"][0]
    assert ev["origem_tabela"] == "ai_documentos_coletados" and ev["totalVeiculos"] == 2


def test_camada2_um_veiculo_nao_gera_evento():
    docs = [{"canonical_url": "https://g1.globo.com/selic", "titulo_original": "Selic", "trecho_utilizado": "",
             "published_at": NOW, "fetched_at": NOW, "veiculo": "G1", "pais_iso": "BR", "exibicao": "sintese_e_link"}]
    conn = FakeConn([("FROM ai_documentos_coletados", docs)])
    r = rv.listar_comparar_curados(Response(), q="Selic", pais="BR", limit=20, _t=None, conn=conn)
    assert r["totalEventos"] == 0
