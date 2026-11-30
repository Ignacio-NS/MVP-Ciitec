"""HU-003: autor declarado en los metadatos del documento."""
from __future__ import annotations

import io
import zipfile

import docx
from openpyxl import Workbook
from pypdf import PdfWriter

from app.pipeline.ingesta import extraer_autor


def _bytes(guardar) -> bytes:
    buf = io.BytesIO()
    guardar(buf)
    return buf.getvalue()


def _word(autor: str, modificado: str = "") -> bytes:
    d = docx.Document()
    d.core_properties.author = autor
    d.core_properties.last_modified_by = modificado
    return _bytes(d.save)


def test_word_autor_y_respaldo_en_ultima_modificacion():
    assert extraer_autor(_word("Cap. Rojas"), "WORD", "a.docx") == {"autor": "Cap. Rojas", "origen": "Word: autor"}
    assert extraer_autor(_word("", "Sgto. Díaz"), "WORD", "a.docx")["origen"] == "Word: última modificación por"
    assert extraer_autor(_word(""), "WORD", "a.docx") is None


def test_excel_creador():
    wb = Workbook()
    wb.properties.creator = "Tte. Soto"
    assert extraer_autor(_bytes(wb.save), "EXCEL", "a.xlsx") == {"autor": "Tte. Soto", "origen": "Excel: autor"}


def test_excel_sin_metadatos_no_inventa_autor():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml", "<x/>")
    assert extraer_autor(buf.getvalue(), "EXCEL", "a.xlsx") is None


def test_pdf_author():
    w = PdfWriter()
    w.add_blank_page(width=72, height=72)
    w.add_metadata({"/Author": "May. Pérez"})
    assert extraer_autor(_bytes(w.write), "PDF", "a.pdf") == {"autor": "May. Pérez", "origen": "PDF: /Author"}


def test_correo_remitente():
    eml = b"From: Oficial COG <cog@ejemplo.cl>\nSubject: parte\n\nDe: otro@ejemplo.cl\n"
    r = extraer_autor(eml, "CORREO", "a.eml")
    assert r == {"autor": "Oficial COG <cog@ejemplo.cl>", "origen": "Correo: remitente (From)"}


def test_formatos_sin_autor_y_archivos_dañados_no_fallan():
    assert extraer_autor(b"Autor: alguien", "BITACORA", "a.txt") is None
    for nombre, tipo in (("a.docx", "WORD"), ("a.pdf", "PDF"), ("a.xlsx", "EXCEL"), ("a.msg", "CORREO")):
        assert extraer_autor(b"basura", tipo, nombre) is None
