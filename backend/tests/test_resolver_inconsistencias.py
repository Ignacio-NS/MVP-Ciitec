"""HU-002: quién puede resolver inconsistencias, la nota obligatoria y el bloqueo de aprobación.

No requiere Postgres: la sesión de BD se reemplaza por dobles.
"""
from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.api import briefings
from app.auth.tokens import crear_token
from app.db import get_db
from app.main import app

client = TestClient(app)
URL = f"/briefings/inconsistencias/{uuid.uuid4()}/resolver"


def _token(*roles: str) -> dict[str, str]:
    t = crear_token(sub="u", uid="00000000-0000-0000-0000-000000000001", nivel="SECRETO",
                    roles=list(roles), unidad="TI")
    return {"Authorization": f"Bearer {t}"}


class _Resultado:
    def __init__(self, valor=0, rowcount=1):
        self.valor, self.rowcount = valor, rowcount

    def scalar_one(self):
        return self.valor


class _BD:
    def __init__(self, resultado: _Resultado, objeto):
        self.resultado, self.objeto, self.confirmado = resultado, objeto, False

    def get(self, *_):
        return self.objeto

    def execute(self, *_, **__):
        return self.resultado

    def commit(self):
        self.confirmado = True

    def rollback(self):
        pass


@pytest.fixture
def preparar(monkeypatch):
    registros: list[dict] = []
    monkeypatch.setattr(briefings, "exigir_nivel", lambda *a, **k: None)
    monkeypatch.setattr(briefings.audit, "registrar", lambda db, **k: registros.append(k))

    def _con(resultado: _Resultado):
        objeto = SimpleNamespace(id=uuid.uuid4(), briefing_id=uuid.uuid4(), tipo="DUPLICADO",
                                 nivel_clasificacion="RESERVADO", unidad="TI", numero_version=1,
                                 aprobado_por=None, aprobado_en=None, estado="BORRADOR")
        bd = _BD(resultado, objeto)
        app.dependency_overrides[get_db] = lambda: bd
        return bd, objeto, registros

    yield _con
    app.dependency_overrides.clear()


@pytest.mark.parametrize("rol", ["Oficial de Operaciones", "Auditor", "Administrador del Sistema"])
def test_solo_el_comandante_resuelve(preparar, rol):
    preparar(_Resultado())
    assert client.post(URL, headers=_token(rol), json={"nota": "revisado"}).status_code == 403


@pytest.mark.parametrize("cuerpo", [{}, {"nota": ""}, {"nota": "  a  "}, {"nota": "x" * 1001}])
def test_la_nota_es_obligatoria(preparar, cuerpo):
    preparar(_Resultado())
    assert client.post(URL, headers=_token("Comandante"), json=cuerpo).status_code == 422


def test_resolver_deja_registro_de_auditoria(preparar):
    bd, _, registros = preparar(_Resultado(rowcount=1))
    r = client.post(URL, headers=_token("Comandante"), json={"nota": "  Dato confirmado  "})
    assert r.status_code == 200 and bd.confirmado
    assert registros[0]["accion"] == "RESOLUCION_INCONSISTENCIA"
    assert registros[0]["detalle"]["nota"] == "Dato confirmado" and registros[0]["commit"] is False


def test_no_se_puede_reescribir_una_resolucion(preparar):
    _, _, registros = preparar(_Resultado(rowcount=0))
    assert client.post(URL, headers=_token("Comandante"), json={"nota": "otra"}).status_code == 409
    assert registros == []


def test_pendientes_bloquean_la_aprobacion(preparar):
    bd, objeto, registros = preparar(_Resultado(valor=2))
    r = client.post(f"/briefings/versiones/{uuid.uuid4()}/aprobar", headers=_token("Comandante"))
    assert r.status_code == 409 and "2 inconsistencia" in r.text
    assert objeto.aprobado_por is None and not bd.confirmado and registros == []


def test_sin_pendientes_se_aprueba(preparar):
    bd, objeto, _ = preparar(_Resultado(valor=0))
    r = client.post(f"/briefings/versiones/{uuid.uuid4()}/aprobar", headers=_token("Comandante"))
    assert r.status_code == 200 and bd.confirmado and objeto.estado == "APROBADO"
