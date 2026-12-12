"""End-to-end multiselect, mixed batch, ZIP, merge, and error-isolation checks.

Run after generate_fixtures.py. Uses the same development dependencies and
CHROMIUM_EXECUTABLE option as integration.py.
"""
from __future__ import annotations

import io
import json
import os
from pathlib import Path
import threading
from http.server import ThreadingHTTPServer
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from pypdf import PdfReader

from integration import ROOT, FIXTURES, QuietHandler


def main():
    output = ROOT.parent / "test-output"
    output.mkdir(parents=True, exist_ok=True)
    results = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/{ROOT.name}/"

    def record(name, details):
        results.append({"test":name,"ok":True,"details":details})
        print(json.dumps(results[-1]), flush=True)

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"), args=["--no-sandbox"])
            context = browser.new_context(accept_downloads=True, viewport={"width":1440,"height":1000})
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            page.wait_for_function("window.FolioConvert && window.FolioCatalog", timeout=30000)

            page.locator("#type-tab").click()
            for query, format_id in [("PNG", "png"), ("DOCX", "docx")]:
                search = page.locator("#format-search")
                search.fill(query)
                search.press("ArrowDown")
                search.press("Enter")
                assert page.locator(f'.type-upload-card[data-format="{format_id}"]').count() == 1
            page.locator("#format-search").press("Escape")
            assert page.locator("#selected-chips .format-chip").count() == 2
            assert page.locator("#format-search").get_attribute("aria-expanded") == "false"
            record("ui:keyboard-searchable-multiselect", {"formats":["png","docx"]})

            page.locator('.type-upload-card[data-format="png"] input[type=file]').set_input_files(str(FIXTURES / "sample.txt"))
            assert page.locator("#queue-groups").inner_text().startswith("Plain text"), "Mismatched file was forced into its upload bucket"
            assert "sorted" in page.locator("#toast-region").inner_text()
            record("ui:mismatched-bucket-auto-sorts", {"file":"sample.txt","detected":"Plain text"})
            page.locator("#clear-button").click()
            page.locator("#auto-tab").click()

            filenames = ["sample.txt","sample.png","sample.xlsx","sample.docx","unsupported.blend"]
            page.locator("#mixed-input").set_input_files([str(FIXTURES / name) for name in filenames])
            assert page.locator("#file-count").inner_text() == "5"
            assert page.locator(".queue-group").count() == 5
            assert page.locator(".file-status.unsupported").count() == 1
            record("ui:mixed-batch-auto-groups", {"files":5,"groups":5,"unsupported":1})
            page.screenshot(path=str(output / "app-mixed-batch.png"), full_page=True)
            page.locator("#convert-button").click()
            page.locator("#download-batch").wait_for(state="visible", timeout=30000)
            assert page.locator(".file-status.done").count() == 4
            assert "left out" in page.locator("#result-banner").inner_text()
            with page.expect_download(timeout=10000) as event:
                page.locator("#download-batch").click()
            event.value.save_as(output / "ui-converted.zip")
            with ZipFile(output / "ui-converted.zip") as archive:
                names = [name for name in archive.namelist() if name.endswith(".pdf")]
                assert len(names) == 4, f"ZIP must include 4 PDFs, got {names}"
                assert len(set(name.lower() for name in names)) == 4, "Duplicate stems overwrote PDFs"
                total_pages = sum(len(PdfReader(io.BytesIO(archive.read(name))).pages) for name in names)
                notes = archive.read("_conversion-notes.txt").decode("utf-8")
                assert "unsupported.blend" in notes and "NOT INCLUDED" in notes
            record("ui:zip-unique-names-and-omissions", {"names":names,"totalPages":total_pages})
            page.screenshot(path=str(output / "app-converted.png"), full_page=True)

            page.locator('input[name="output"][value="merged"]').check()
            page.locator("#merge-order summary").click()
            for _ in range(3):
                page.get_by_role("button", name="Move sample.docx earlier", exact=True).click()
            assert page.locator("#merge-order-list .order-filename").first.inner_text() == "sample.docx"
            page.locator("#convert-button").click()
            page.locator("#download-batch").wait_for(state="visible", timeout=30000)
            with page.expect_download(timeout=10000) as event:
                page.locator("#download-batch").click()
            event.value.save_as(output / "ui-merged.pdf")
            merged = PdfReader(output / "ui-merged.pdf")
            assert len(merged.pages) == total_pages, f"Merged PDF has {len(merged.pages)} instead of {total_pages} pages"
            assert "DOCX_START_SENTINEL" in (merged.pages[0].extract_text() or ""), "Chosen merge order was ignored"
            record("ui:merged-pages-and-order", {"pages":len(merged.pages),"first":"sample.docx"})

            page.get_by_role("button", name="Preview sample.docx", exact=True).click()
            assert page.locator("#preview-dialog").is_visible()
            assert page.locator("#preview-frame").get_attribute("src").startswith("blob:")
            page.locator("#close-preview").click()
            record("ui:local-preview", {"urlScheme":"blob:"})

            page.locator("#clear-button").click()
            assert page.locator("#file-count").inner_text() == "0"
            assert page.locator("#queue-empty").is_visible()
            assert page.locator("#convert-button").is_disabled()
            assert not page.locator("#download-batch").is_visible()
            record("ui:clear-releases-queue", {"remaining":0})

            page.locator("#mixed-input").set_input_files([str(FIXTURES / "broken.docx"), str(FIXTURES / "sample.txt")])
            page.locator("#convert-button").click()
            page.locator("#download-batch").wait_for(state="visible", timeout=30000)
            assert page.locator(".file-status.error").count() == 1
            assert page.locator(".file-status.done").count() == 1
            assert page.get_by_role("button", name="Retry broken.docx", exact=True).is_visible()
            assert len(page.locator(".file-message").first.inner_text()) > 15
            record("ui:corrupt-file-does-not-block-batch", {"converted":1,"error":1})

            page.set_viewport_size({"width":390,"height":844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Mobile layout overflows horizontally"
            page.screenshot(path=str(output / "app-mobile-queue.png"), full_page=True)
            assert not errors, f"Uncaught browser errors: {errors}"
            record("ui:mobile-and-console", {"width":390,"uncaughtErrors":errors})
            browser.close()
    except Exception as exc:
        results.append({"test":"ui:failure","ok":False,"error":str(exc)})
        print(json.dumps(results[-1]), flush=True)
    finally:
        server.shutdown()
    report = {"passed":sum(r["ok"] for r in results),"failed":sum(not r["ok"] for r in results),"results":results}
    (output / "ui-report.json").write_text(json.dumps(report, indent=2))
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
