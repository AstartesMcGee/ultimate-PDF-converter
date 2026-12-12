"""Exercise real browser conversions, PDFs, local-file mode and offline caching.

Run from the project folder:
    python tests/generate_fixtures.py
    python tests/integration.py --output ../test-output

Development dependencies: playwright, pypdf, pymupdf and a Chromium binary.
Set CHROMIUM_EXECUTABLE to select the browser. No dependency is needed by the app.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
from pathlib import Path
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import fitz
from playwright.sync_api import sync_playwright
from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
SETTINGS = {"pageSize":"a4", "orientation":"portrait", "margin":36, "imageFit":"contain", "fontSize":11, "includeFileName":True}


class QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT.parent), **kwargs)

    def log_message(self, *args):
        pass


def convert(page, filename, settings=None):
    data = (FIXTURES / filename).read_bytes()
    return page.evaluate("""async ({filename,base64,settings}) => {
        const source = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        const file = new File([source], filename);
        const format = window.FolioCatalog.detect(file);
        if (!format) throw new Error('No detected format for ' + filename);
        const result = await window.FolioConvert.convert(file, format, settings, () => {});
        const bytes = result.bytes instanceof Uint8Array ? result.bytes : new Uint8Array(result.bytes);
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 32768) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        }
        return {base64:btoa(binary),warnings:result.warnings || [],format:format.id};
    }""", {"filename":filename,"base64":base64.b64encode(data).decode("ascii"),"settings":settings or SETTINGS})


CASES = [
    ("sample.txt", ["TEXT_START_SENTINEL", "TEXT_END_SENTINEL"], 2),
    ("unicode.txt", ["UNICODE_END_SENTINEL"], 1),
    ("utf16-le.txt", ["UTF16_LE_START", "UTF16_LE_END"], 1),
    ("utf16-be.txt", ["UTF16_BE_START", "UTF16_BE_END"], 1),
    ("unbroken.txt", ["LONG_START", "LONG_END"], 2),
    ("sample.md", ["MARKDOWN_START_SENTINEL", "MARKDOWN_END_SENTINEL", "Copper"], 1),
    ("sample.html", ["HTML_START_SENTINEL", "HTML_END_SENTINEL", "const src='example'; const href='link';", '<img src="example.png">'], 1),
    ("hostile.html", ["SAFE_START_SENTINEL", "SAFE_END_SENTINEL"], 1),
    ("sample.json", ["JSON_START_SENTINEL", "JSON_END_SENTINEL"], 1),
    ("sample.csv", ["CSV_END_SENTINEL", "first line", "second line", 'quoted "value"'], 1),
    ("sample.tsv", ["TSV_END_SENTINEL", "Copper"], 1),
    ("sample.py", ["SOURCE_START_SENTINEL", "SOURCE_END_SENTINEL", "hypotenuse"], 1),
    ("sample.ipynb", ["NOTEBOOK_START_SENTINEL", "NOTEBOOK_END_SENTINEL"], 1),
    ("sample.rtf", ["RTF_START_SENTINEL", "RTF_END_SENTINEL"], 1),
    ("sample.eml", ["EMAIL_START_SENTINEL", "EMAIL_END_SENTINEL"], 1),
    ("sample.docx", ["DOCX_START_SENTINEL", "DOCX_END_SENTINEL", "Conductor"], 2),
    ("sample.xlsx", ["SHEET1_END_SENTINEL", "SHEET2_END_SENTINEL"], 2),
    ("sample.odt", ["ODT_START_SENTINEL", "ODT_END_SENTINEL", "Copper"], 1),
    ("sample.epub", ["EPUB_START_SENTINEL", "EPUB_END_SENTINEL"], 1),
    ("sample.pptx", ["PPTX_START_SENTINEL", "PPTX_END_SENTINEL"], 2),
    ("sample.odp", ["ODP_START_SENTINEL", "ODP_END_SENTINEL"], 2),
    ("sample.pdf", ["PDF_START_SENTINEL", "PDF_END_SENTINEL"], 2),
    ("sample.png", [], 1),
    ("sample.jpg", [], 1),
    ("sample.webp", [], 1),
    ("sample.bmp", [], 1),
    ("sample.gif", [], 1),
    ("sample.ico", [], 1),
    ("sample.svg", [], 1),
    ("sample.tiff", [], 2),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=ROOT.parent / "test-output")
    parser.add_argument("--case", action="append", default=[], help="Run only these fixture filenames")
    parser.add_argument("--skip-offline", action="store_true")
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    results = []

    def record(name, operation):
        start = time.monotonic()
        try:
            details = operation()
            entry = {"test":name,"ok":True,"seconds":round(time.monotonic()-start,3),"details":details}
        except Exception as exc:
            entry = {"test":name,"ok":False,"seconds":round(time.monotonic()-start,3),"error":str(exc)}
        results.append(entry)
        print(json.dumps(entry), flush=True)
        return entry

    server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/{ROOT.name}/"

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"), args=["--no-sandbox"])
        context = browser.new_context(accept_downloads=True, viewport={"width":1440,"height":1000})
        remote_requests = []
        context.on("request", lambda request: remote_requests.append(request.url) if urlparse(request.url).scheme in ("http", "https") and urlparse(request.url).hostname not in ("127.0.0.1", "localhost") else None)
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(url)
        page.wait_for_function("window.FolioConvert && window.FolioCatalog && window.FolioFormats", timeout=30000)
        page.screenshot(path=str(output / "app-desktop.png"), full_page=True)

        def engine_case(filename, expected, minimum_pages):
            response = convert(page, filename)
            data = base64.b64decode(response["base64"])
            assert data.startswith(b"%PDF-"), "Result is not a PDF"
            target = output / (filename.replace(".", "_") + ".pdf")
            target.write_bytes(data)
            reader = PdfReader(io.BytesIO(data))
            assert len(reader.pages) >= minimum_pages, f"Expected at least {minimum_pages} pages, got {len(reader.pages)}"
            text = "\n".join(pdf_page.extract_text() or "" for pdf_page in reader.pages)
            (output / (filename.replace(".", "_") + ".txt")).write_text(text)
            # Table wrapping can split a long value at a column boundary.
            collapsed = "".join(text.split())
            for phrase in expected:
                assert "".join(phrase.split()) in collapsed, f"Missing content: {phrase!r}"
            if filename == "sample.rtf":
                assert "DO_NOT_RENDER_GENERATOR" not in text, "RTF metadata leaked into content"
            if filename == "sample.xlsx":
                assert "HIDDEN_SHEET_MUST_NOT_PRINT" not in text, "Hidden spreadsheet was included despite visible-sheets-only support"
            if filename == "sample.epub":
                assert text.index("EPUB_START_SENTINEL") < text.index("EPUB_END_SENTINEL"), "EPUB spine order was lost"
            if filename == "hostile.html":
                assert not page.evaluate("Boolean(window.__folioAttackExecuted)"), "Source script executed"
                assert not remote_requests, f"Source document made external requests: {remote_requests}"
            if filename == "sample.pdf":
                assert data == (FIXTURES / filename).read_bytes(), "Existing PDF passthrough changed original bytes"
            elif filename != "sample.pptx" and filename != "sample.odp":
                width, height = float(reader.pages[0].mediabox.width), float(reader.pages[0].mediabox.height)
                assert abs(width - 595.28) < 1 and abs(height - 841.89) < 1, f"Wrong A4 page dimensions: {width} x {height}"
            if filename in ("sample.docx", "sample.xlsx", "unicode.txt", "sample.png", "sample.rtf", "sample.tiff", "sample.md"):
                document = fitz.open(stream=data, filetype="pdf")
                document[0].get_pixmap(matrix=fitz.Matrix(1.3, 1.3)).save(output / (filename.replace(".", "_") + "-first.png"))
                if len(document) > 1:
                    document[-1].get_pixmap(matrix=fitz.Matrix(1.3, 1.3)).save(output / (filename.replace(".", "_") + "-last.png"))
            return {"pages":len(reader.pages),"bytes":len(data),"warnings":response["warnings"],"format":response["format"]}

        for filename, expected, minimum_pages in CASES:
            if not args.case or filename in args.case:
                record("convert:" + filename, lambda f=filename,e=expected,m=minimum_pages: engine_case(f,e,m))

        def rejected(filename):
            try:
                convert(page, filename)
            except Exception as exc:
                assert len(str(exc)) > 10, "Error needs a human-readable explanation"
                return {"error":str(exc).splitlines()[0]}
            raise AssertionError(f"Invalid file {filename} was accepted")

        if not args.case:
            for filename in ("broken.docx", "broken.pdf"):
                record("reject:" + filename, lambda f=filename: rejected(f))

            def landscape():
                response = convert(page, "sample.txt", {**SETTINGS,"pageSize":"letter","orientation":"landscape","margin":54})
                reader = PdfReader(io.BytesIO(base64.b64decode(response["base64"])))
                width, height = float(reader.pages[0].mediabox.width), float(reader.pages[0].mediabox.height)
                assert abs(width-792)<1 and abs(height-612)<1, f"Wrong landscape Letter size: {width} x {height}"
                return {"width":width,"height":height,"pages":len(reader.pages)}
            record("settings:landscape-letter", landscape)

            def font_sizes():
                details = []
                for filename, marker in [("sample.txt", "Line"), ("sample.csv", "Alice")]:
                    measured = []
                    for size in (11,14):
                        response = convert(page, filename, {**SETTINGS,"fontSize":size,"includeFileName":False})
                        reader = PdfReader(io.BytesIO(base64.b64decode(response["base64"])))
                        sizes = []
                        def visitor(text, cm, tm, font, font_size):
                            if marker in text:
                                sizes.append(float(font_size))
                        for pdf_page in reader.pages:
                            pdf_page.extract_text(visitor_text=visitor)
                        assert sizes, f"Could not find marker {marker!r} in {filename}"
                        measured.append({"requested":size,"rendered":max(sizes),"pages":len(reader.pages)})
                    assert measured[1]["rendered"] > measured[0]["rendered"], f"Font-size setting ignored for {filename}: {measured}"
                    assert measured[1]["pages"] >= measured[0]["pages"], f"Larger font unexpectedly produced fewer pages: {filename}"
                    details.append({"file":filename,"measurements":measured})
                return details
            record("settings:font-size-affects-text-and-tables", font_sizes)

            def detection():
                data = page.evaluate("""() => ['PHOTO.JPG','notes.md','data.xlsx','draft.docx','model.blend','file.unknown','report.PDF'].map(name=>{const f=FolioCatalog.detect(new File(['test'],name));return {name,id:f?.id,mode:f?.mode};})""")
                assert all(item.get("id") for item in data[:4]), "Common file format was not detected"
                assert data[4].get("mode") == "unsupported", "Blender should be explicitly unsupported"
                assert data[-1].get("id"), "Uppercase PDF extension not detected"
                return data
            record("catalog:mixed-detection", detection)

            def no_network():
                assert not remote_requests, f"Unexpected external requests: {remote_requests}"
                assert not page_errors, f"Uncaught page errors: {page_errors}"
                return {"externalRequests":remote_requests,"uncaughtErrors":page_errors}
            record("privacy:no-external-requests", no_network)

        if not args.skip_offline and not args.case:
            def cached_offline():
                page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller", timeout=30000)
                page.evaluate("async () => { const r = await navigator.serviceWorker.ready; return Boolean(r.active); }")
                context.set_offline(True)
                page.reload(wait_until="load")
                page.wait_for_function("window.FolioConvert && window.FolioCatalog", timeout=10000)
                result = convert(page, "sample.docx")
                reader = PdfReader(io.BytesIO(base64.b64decode(result["base64"])))
                assert any("DOCX_END_SENTINEL" in (p.extract_text() or "") for p in reader.pages), "Cached conversion incomplete"
                context.set_offline(False)
                return {"subpath":f"/{ROOT.name}/","offlinePages":len(reader.pages)}
            record("offline:cached-subpath", cached_offline)
            context.set_offline(False)

            def local_file():
                local_context = browser.new_context(offline=True)
                local_page = local_context.new_page()
                local_page.goto((ROOT / "index.html").as_uri())
                local_page.wait_for_function("window.FolioConvert && window.FolioCatalog", timeout=10000)
                result = convert(local_page, "sample.xlsx")
                reader = PdfReader(io.BytesIO(base64.b64decode(result["base64"])))
                text = "".join("".join((p.extract_text() or "").split()) for p in reader.pages)
                assert "SHEET2_END_SENTINEL" in text, "Direct-file conversion incomplete"
                local_page.screenshot(path=str(output / "app-local-offline.png"), full_page=True)
                local_context.close()
                return {"scheme":"file:","offlinePages":len(reader.pages)}
            record("offline:direct-file", local_file)

        page.set_viewport_size({"width":390,"height":844})
        page.screenshot(path=str(output / "app-mobile.png"), full_page=True)
        browser.close()
    server.shutdown()
    report = {"passed":sum(r["ok"] for r in results),"failed":sum(not r["ok"] for r in results),"results":results}
    (output / "integration-report.json").write_text(json.dumps(report,indent=2))
    print(json.dumps({"passed":report["passed"],"failed":report["failed"],"report":str(output / "integration-report.json")}))
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
