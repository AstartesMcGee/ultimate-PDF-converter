# Verification report

Verified on December 11, 2026 with headless **Chromium 158.0.8127.0** on Linux, Python Playwright, pypdf, and PyMuPDF. Tests used the delivered static application files, including the bundled conversion libraries. No conversion service or internet API was involved.

**Final result: 47 checks passed, 0 failed.**

| Suite | Passed | Failed |
| --- | ---: | ---: |
| Conversion, PDF content, settings, and offline integration | 38 | 0 |
| User interface, batch download, and merge integration | 9 | 0 |

## Conversion coverage

Thirty fixture conversions exercised plain text, UTF-16 little/big endian text, long unbroken text, multilingual text, Markdown, HTML, JSON, CSV, TSV, Python source, Jupyter notebooks, RTF, EML, DOCX, XLSX, ODT, EPUB, PPTX, ODP, existing PDF, PNG, JPEG, WebP, BMP, GIF, ICO, SVG, and multipage TIFF.

The checks opened the results with an independent PDF reader and verified the following:

- Beginning and ending content remained present across pagination.
- CSV quoted commas, escaped quotes, and multiline cells survived.
- All columns in an 18-column workbook, all visible sheets, and the final data rows survived. A hidden worksheet was excluded.
- EPUB chapter order followed the spine, despite a deliberately different manifest order.
- PPTX/ODP text extracts and a two-page TIFF produced multiple PDF pages.
- Existing PDF passthrough preserved the original bytes.
- Corrupt DOCX/PDF input produced readable errors.
- A4 portrait and US Letter landscape settings produced the corresponding PDF page dimensions.
- Selecting 11 pt and 14 pt produced actual 11 pt and 14 pt text in both plain-text and CSV output. The larger plain-text font increased page count as expected.
- RTF destination metadata did not leak into content.
- Literal `src`/`href` code samples in HTML survived sanitization unchanged.

Representative PDF pages were also rendered and visually inspected for readable text, table boundaries, intact images, pagination, footer separation, and multilingual rendering.

## Interface coverage

- Searchable format multiselect worked with keyboard navigation.
- A TXT file placed in a PNG upload area was sorted into its detected text group.
- A mixed five-file batch formed five format groups and identified its unsupported file.
- Four input files sharing the stem `sample` produced four uniquely named PDFs in a ZIP, with notes identifying the omitted unsupported file.
- Reordering the batch changed the first document in the combined PDF. The merged PDF contained the sum of all source PDF pages.
- PDF preview used a local blob URL.
- Clearing the workspace removed the queue and disabled conversion/download actions.
- A corrupt document did not prevent a valid file in the same batch from converting.
- The 390-pixel mobile layout had no horizontal overflow. No uncaught JavaScript errors occurred.

## Offline and privacy coverage

The application was served under a repository-style `/folio-pdf/` subpath. After its service worker installed, the browser was placed offline, the page was reloaded, and a DOCX file was converted successfully. A separate browser context started offline, opened `index.html` with `file://`, and converted an XLSX workbook successfully.

A hostile HTML fixture contained scripts, remote stylesheets, CSS URLs, remote images, `srcset`, an iframe, an object, a meta refresh, and nested SVG resources. Its visible text converted without executing the script or making an external request. The full conversion suite observed zero external requests.

## Scope

This is representative integration coverage, not a claim of perfect fidelity for every possible file. Complex Office layouts are reflowed; presentations are text extracts. Browser codecs and installed fonts affect some images and scripts. Rasterized Unicode lines are not searchable/selectable in the PDF. AVIF, legacy XLS/XLSB/XLSM, ODS, unusual TIFF encodings, every source-code extension, Safari, and Firefox were not independently covered by this fixture run.

## Reproduce

Install the development tools listed in the project README, including a Playwright Chromium installation. Then run from the project directory:

```sh
python tests/generate_fixtures.py
python tests/integration.py --output ../test-output
python tests/ui_integration.py
```

Use `CHROMIUM_EXECUTABLE` to select an existing Chromium binary. Leaving it unset uses Playwright's managed browser. Test fixtures are synthetic and contain no personal data. Generated PDFs, screenshots, ZIP downloads, and machine-readable reports are written outside the application folder.
