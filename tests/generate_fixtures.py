"""Create small, reproducible fixtures for browser/PDF integration checks.

Optional development dependencies: pillow, python-docx, openpyxl,
python-pptx, reportlab. These are not needed to run the app.
"""
from __future__ import annotations

import base64
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from PIL import Image, ImageDraw
from docx import Document
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parent / "fixtures"
ROOT.mkdir(parents=True, exist_ok=True)


def write(name: str, content: str) -> None:
    (ROOT / name).write_text(content, encoding="utf-8")


def archive(name: str, entries: dict[str, str]) -> None:
    with ZipFile(ROOT / name, "w", ZIP_DEFLATED) as output:
        for path, content in entries.items():
            output.writestr(path, content, compress_type=ZIP_STORED if path == "mimetype" else ZIP_DEFLATED)


image = Image.new("RGB", (800, 400), "#f8f6ef")
draw = ImageDraw.Draw(image)
draw.rectangle((0, 0, 399, 199), fill="#28695a")
draw.rectangle((400, 0, 799, 199), fill="#dc806a")
draw.rectangle((0, 200, 399, 399), fill="#cfb556")
draw.rectangle((400, 200, 799, 399), fill="#597caa")
draw.rectangle((4, 4, 795, 395), outline="black", width=8)
draw.text((340, 190), "RATIO 2:1", fill="white")
image.save(ROOT / "sample.png")
image.save(ROOT / "sample.jpg", quality=92)
image.save(ROOT / "sample.webp", quality=92)
image.save(ROOT / "sample.bmp")
image.save(ROOT / "sample.gif")
image.resize((128, 128)).save(ROOT / "sample.ico", sizes=[(128,128)])
image.save(ROOT / "sample.tiff", save_all=True, append_images=[Image.new("RGB", (400, 800), "#597caa")], compression="tiff_deflate")
data_image = "data:image/png;base64," + base64.b64encode((ROOT / "sample.png").read_bytes()).decode("ascii")

write("sample.txt", "TEXT_START_SENTINEL\r\n" + "\n".join(f"Line {i:03d}: Plain text is wrapped and paginated without disappearing." for i in range(180)) + "\nTEXT_END_SENTINEL\n")
write("unicode.txt", "Unicode rendering\nCafé déjà vu — naïve façade\nΕλληνικά: δοκιμή\nРусский: Привет мир\n中文：你好，世界\n日本語：こんにちは\nالعربية: مرحبا\nEmoji: 🚀 ⚡ ✅\nUNICODE_END_SENTINEL\n")
(ROOT / "utf16-le.txt").write_bytes(b"\xff\xfe" + "UTF16_LE_START\nCafé\nUTF16_LE_END".encode("utf-16-le"))
(ROOT / "utf16-be.txt").write_bytes(b"\xfe\xff" + "UTF16_BE_START\nCafé\nUTF16_BE_END".encode("utf-16-be"))
write("unbroken.txt", "LONG_START\n" + "unbroken_identifier_" * 300 + "\nLONG_END")
write("sample.md", "# Markdown report\n\nMARKDOWN_START_SENTINEL\n\nA **bold** word and *italic* phrase.\n\n- First bullet\n- Second bullet\n\n> A short quotation.\n\n| Material | Count |\n| --- | --- |\n| Copper | 12 |\n| Steel | 9 |\n\n```python\ndef solve(x):\n    return x * x\n```\n\nMARKDOWN_END_SENTINEL\n")
write("sample.html", '<!doctype html><html><head><title>HTML example</title></head><body><h1>HTML_START_SENTINEL</h1><p>Readable local document.</p><table><tr><th>Item</th><th>Count</th></tr><tr><td>Copper</td><td>12</td></tr></table><img alt="Local chart" src="' + data_image + '''"><pre>const src='example'; const href='link';</pre><pre>&lt;img src="example.png"&gt;</pre><p>HTML_END_SENTINEL</p></body></html>''')
write("hostile.html", '''<!doctype html><html><head><base href="https://folio-invalid.example/"><meta http-equiv="refresh" content="0;url=https://folio-invalid.example/refresh"><link rel="stylesheet" href="https://folio-invalid.example/a.css"><style>@import url("https://folio-invalid.example/b.css"); body { background-image:url("https://folio-invalid.example/style.png"); }</style></head><body background="https://folio-invalid.example/background.png"><h1>SAFE_START_SENTINEL</h1><script>window.__folioAttackExecuted = true; fetch("https://folio-invalid.example/script");</script><iframe src="https://folio-invalid.example/frame"></iframe><object data="https://folio-invalid.example/object"></object><img src="https://folio-invalid.example/image.png" srcset="https://folio-invalid.example/image-2x.png 2x" onerror="window.__folioAttackExecuted=true"><picture><source srcset="https://folio-invalid.example/source.png"></picture><svg><image href="https://folio-invalid.example/svg.png"/><foreignObject><iframe src="https://folio-invalid.example/nested"></iframe></foreignObject></svg><p style="background:url(https://folio-invalid.example/inline.png)">SAFE_END_SENTINEL</p><a href="javascript:window.__folioAttackExecuted=true">Unsafe link</a></body></html>''')
write("sample.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400"><rect width="800" height="400" fill="#f8f6ef"/><circle cx="200" cy="200" r="150" fill="#28695a"/><rect x="420" y="60" width="300" height="280" fill="#dc806a"/><text x="400" y="380" text-anchor="middle" font-size="24">LOCAL SVG CHART</text></svg>')
write("sample.csv", '\ufeffName,Description,Amount\r\nAlice,"first line\nsecond line",12.50\r\nBob,"quoted ""value""",99\r\nCSV_END_SENTINEL,"a,b,c",3\r\n')
write("sample.tsv", "Name\tQuantity\tNotes\nCopper\t12\tTab separated\nTSV_END_SENTINEL\t9\tLast row\n")
write("sample.json", '{"title":"JSON_START_SENTINEL","items":[{"name":"Copper","count":12}],"last":"JSON_END_SENTINEL"}')
write("sample.py", '# SOURCE_START_SENTINEL\nfrom math import sqrt\n\ndef hypotenuse(a, b):\n    """Preserve indentation in source listings."""\n    return sqrt(a ** 2 + b ** 2)\n\n# SOURCE_END_SENTINEL\n')
write("sample.ipynb", '{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[{"cell_type":"markdown","metadata":{},"source":["# Notebook title\\n","NOTEBOOK_START_SENTINEL"]},{"cell_type":"code","execution_count":1,"metadata":{},"source":["print(2 + 2)"],"outputs":[{"name":"stdout","output_type":"stream","text":["4\\n","NOTEBOOK_END_SENTINEL"]}]}]}')
write("sample.rtf", r"{\rtf1\ansi\ansicpg1252\uc1{\fonttbl{\f0 Times New Roman;}}{\colortbl;\red255\green0\blue0;}RTF_START_SENTINEL\par Bold \b words\b0\par Caf\'e9 costs \u8364?12.\par Unicode: \u20320?\u22909?\par{\*\generator DO_NOT_RENDER_GENERATOR;}RTF_END_SENTINEL}")
write("sample.eml", 'From: sender@example.test\r\nTo: reader@example.test\r\nSubject: Local email report\r\nDate: Fri, 11 Dec 2026 12:00:00 +0000\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\nEMAIL_START_SENTINEL\r\nThis message stays local.\r\nEMAIL_END_SENTINEL\r\n')
write("unsupported.blend", "This deliberately is not a Blender model.")
write("broken.docx", "This deliberately is not a Word document.")
write("broken.pdf", "This deliberately is not a PDF document.")

doc = Document()
doc.add_heading("DOCX_START_SENTINEL", 0)
doc.add_paragraph("A document with bold, italic, tables and an embedded image.")
doc.add_paragraph("The final row and paragraph must survive conversion.", style="List Bullet")
table = doc.add_table(rows=1, cols=3)
for cell, value in zip(table.rows[0].cells, ["Item", "Quantity", "Description"]):
    cell.text = value
for values in [("Copper", "12", "Conductor"), ("Glass", "9", "Insulator")]:
    for cell, value in zip(table.add_row().cells, values):
        cell.text = value
doc.add_picture(str(ROOT / "sample.png"), width=Inches(4))
for i in range(60):
    doc.add_paragraph(f"Paragraph {i + 1}: This is a document pagination fixture with enough text to span multiple pages.")
doc.add_paragraph("DOCX_END_SENTINEL")
doc.save(ROOT / "sample.docx")

workbook = Workbook()
sheet = workbook.active
sheet.title = "Wide data"
sheet.append([f"Column {i + 1}" for i in range(18)])
for row in range(70):
    sheet.append([f"Cell {row + 1}-{col + 1}" if (row, col) != (69, 17) else "SHEET1_END_SENTINEL" for col in range(18)])
summary = workbook.create_sheet("Summary")
summary.append(["Metric", "Value"])
summary.append(["Rows", 70])
summary.append(["Summary end", "SHEET2_END_SENTINEL"])
hidden = workbook.create_sheet("Hidden audit")
hidden.append(["HIDDEN_SHEET_MUST_NOT_PRINT"])
hidden.sheet_state = "hidden"
workbook.save(ROOT / "sample.xlsx")

odt_content = '''<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text><text:h text:outline-level="1">ODT_START_SENTINEL</text:h><text:p>OpenDocument paragraphs remain readable.</text:p><text:list><text:list-item><text:p>A useful list item</text:p></text:list-item></text:list><table:table><table:table-row><table:table-cell><text:p>Material</text:p></table:table-cell><table:table-cell><text:p>Count</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>Copper</text:p></table:table-cell><table:table-cell><text:p>12</text:p></table:table-cell></table:table-row></table:table><text:p>ODT_END_SENTINEL</text:p></office:text></office:body></office:document-content>'''
archive("sample.odt", {"mimetype":"application/vnd.oasis.opendocument.text", "content.xml":odt_content, "META-INF/manifest.xml":'<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/></manifest:manifest>'})

archive("sample.epub", {
    "mimetype":"application/epub+zip",
    "META-INF/container.xml":'<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    "EPUB/package.opf":'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">folio-test</dc:identifier><dc:title>EPUB example</dc:title><dc:language>en</dc:language></metadata><manifest><item id="ch2" href="chapter2.xhtml" media-type="application/xhtml+xml"/><item id="ch1" href="chapter1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/><itemref idref="ch2"/></spine></package>',
    "EPUB/chapter1.xhtml":'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter one</title></head><body><h1>EPUB_START_SENTINEL</h1><p>This chapter appears first despite manifest order.</p></body></html>',
    "EPUB/chapter2.xhtml":'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter two</title></head><body><h1>Chapter two</h1><p>EPUB_END_SENTINEL</p></body></html>',
})

presentation = Presentation()
for title, body in [("PPTX_START_SENTINEL", "Text from slide one."), ("Slide two", "PPTX_END_SENTINEL")]:
    slide = presentation.slides.add_slide(presentation.slide_layouts[1])
    slide.shapes.title.text = title
    slide.placeholders[1].text = body
presentation.save(ROOT / "sample.pptx")
archive("sample.odp", {"mimetype":"application/vnd.oasis.opendocument.presentation", "content.xml":'''<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:presentation><draw:page draw:name="First slide"><draw:frame><draw:text-box><text:p>ODP_START_SENTINEL</text:p><text:p>Text from the first slide.</text:p></draw:text-box></draw:frame></draw:page><draw:page draw:name="Last slide"><draw:frame><draw:text-box><text:p>ODP_END_SENTINEL</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document-content>'''})

pdf = canvas.Canvas(str(ROOT / "sample.pdf"), pagesize=(612, 792))
pdf.drawString(54, 738, "PDF_START_SENTINEL")
pdf.showPage()
pdf.drawString(54, 738, "PDF_END_SENTINEL")
pdf.save()

print(f"Created {len(list(ROOT.iterdir()))} fixtures in {ROOT}")
