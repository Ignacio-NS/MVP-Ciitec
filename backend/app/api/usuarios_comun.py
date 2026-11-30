"""Nombres legibles de usuarios, para mostrar autoría y procedencia (HU-002/003/004)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Usuario


def nombres_usuarios(db: Session, ids: list) -> dict[str, str]:
    """{id: nombre} de los usuarios indicados, en UNA consulta."""
    validos = {i for i in ids if i}
    if not validos:
        return {}
    filas = db.execute(
        select(Usuario.id, Usuario.nombre, Usuario.username).where(Usuario.id.in_(validos))
    ).all()
    return {str(f.id): f.nombre or f.username for f in filas}
