# Folio PDF

A personal file-to-PDF converter that runs entirely in your browser. Upload this folder to GitHub Pages or open `index.html` directly from your computer. The app is already built; you do **not** need Node, npm, an API key, an account, or a conversion server.

## Start locally — including completely offline

1. Extract the downloaded ZIP completely.
2. Open `index.html` in a current Chrome, Edge, Firefox, or Safari browser. Chrome or Edge is recommended for the most consistent downloads and offline installation.
3. Keep `index.html`, `styles.css`, `js/`, `vendor/`, and `assets/` together. Do not open the HTML from inside the ZIP or copy only the HTML file.

All conversion libraries are included in `vendor/`. The local folder does not need an initial online visit and does not fetch code from a CDN. Some browser features, such as installing a web app, are available only on HTTPS or localhost; conversion itself also works from a local `file://` address.

If your browser restricts opening local files, an optional local server works without internet:

```bash
python -m http.server 8000
```

Run this inside the app folder, then open <http://localhost:8000/>. The server only serves the app; conversion still happens in the browser. Python is optional and is not needed for normal double-click use.

## Put it on GitHub Pages

1. Create a repository, for example `folio-pdf`.
2. Upload **the contents of this folder** into the repository root. `index.html` should appear beside `README.md`, not inside an extra nested `folio-pdf` directory. Include the `vendor` folder and `.nojekyll`.
3. Open the repository's **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**.
5. Select **main** and **/ (root)**, then **Save**.
6. Wait for GitHub's deployment to complete. Open the address shown on the Pages settings screen, typically `https://YOUR-USERNAME.github.io/folio-pdf/`.

All paths are relative, so a project site in a repository subdirectory works. There is no build command and no custom GitHub Action to configure.

Official instructions: <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.

### Use the hosted app offline

Visit the site while online and wait until it says **Ready for offline use**. The service worker downloads the app and its conversion libraries, then the same URL can reopen without a connection. You can also use **Install app** when your browser offers it; installation is optional.

Offline caching is specific to that browser, profile, and site address. Clearing site data, private-browsing restrictions, or automatic browser storage eviction can remove the cache. The extracted local folder remains the independent offline option. The app does not claim to be offline-ready until its complete runtime cache has been checked.

## Convert files

### Automatically sort a mixed batch

Use **Auto-sort a batch**. Drop several files together, or click the drop area to select them. For example, a `.docx`, three `.png` images, a `.csv`, and an existing `.pdf` are automatically grouped into their actual formats. Detection primarily uses each filename's extension, case-insensitively. Recognized MIME types are a fallback for extensionless files; a renamed file is not magically converted into a different format.

### Choose several file types

Use **Choose file types**. Search by name or extension, such as `Word`, `docx`, `png`, or `Excel`. Select as many types as you need. Each selection has its own upload area, and you can add multiple files to each. A file placed in the wrong area is sorted according to its actual detected type.

The picker supports keyboard navigation, including arrow keys, Enter, and Escape. Unsupported formats are identified with an explanation instead of being treated as successful conversions.

### Save your results

- **Separate PDFs:** each source becomes a PDF. Download files individually, or download the completed results together in one ZIP.
- **One combined PDF:** converts the sources and joins their PDF pages. Expand **Arrange the merged PDF** and use the arrows to change file order.
- Preview individual PDFs before downloading.
- Choose A4 or US Letter, portrait or landscape, margins, text size, optional filename labels, and fit-versus-crop for images.
- Existing PDFs retain their original page sizes, orientations, and content. New-page settings do not resize existing PDF pages.
- Stop a batch after the current file. A failed file does not prevent the remaining files from being attempted.

Changing page settings invalidates older conversions so the next run reflects those settings. Download results you want to keep before clearing the workspace or closing the tab. File contents and generated PDFs remain only in browser memory; only format selections and preferences are saved locally.

## Format support and fidelity

This is a practical browser converter, not a replacement for every native desktop renderer. The app labels each capability:

| Mode | Meaning |
| --- | --- |
| **Direct** | Image-to-page rendering, or existing PDF passthrough / page merging. SVG is rasterized. Image output is not an editable vector or layered document. |
| **Reflow** | Readable text, headings, tables, or images are laid out on new pages. The original application's exact page layout is not reproduced. |
| **Text only** | Extracted content or a source listing; original graphics and rich layout are excluded. |
| **Needs another app** | An explanation tells you which intermediate export to make. No placeholder or fake converted PDF is created. |

### Included converters

| Family | Formats | What to expect |
| --- | --- | --- |
| Images | JPG/JPEG, PNG, WebP, GIF, BMP, AVIF, ICO, SVG, TIFF | Image pages with optional fit or crop. GIF and other animated images use a single still frame. All decodable TIFF pages are included. AVIF depends on browser decoding support. |
| Documents | DOCX, ODT, Markdown, HTML/XHTML, plain text | Content reflow. DOCX tables and embedded images are supported. HTML is treated as readable content rather than as a screenshot of a website. |
| Rich text / ebook | RTF, EPUB | RTF text extraction. Unencrypted EPUB chapters follow the book's reading order and reflow. |
| Spreadsheets | XLSX, XLS, XLSM, XLSB, ODS, CSV, TSV | Tables from visible sheets; hidden rows and columns are omitted. Wide sheets continue in column bands. Stored values are used. Charts, conditional formatting, original print layout, and formula recalculation are excluded. Macros never run. |
| Presentations | PPTX/PPSX, ODP | Slide text in presentation order, with a new PDF page for each slide. Original slide artwork, charts, image arrangements, animation, and presenter notes are not reproduced. |
| Code & data | JSON, XML, YAML, TOML, logs, Python, JavaScript, TypeScript, C/C++, C#, Java, Rust, Go, R, SQL, CSS, shell scripts, LaTeX source, and more | Paginated text or source listings. No code is executed. LaTeX is printed as source, not compiled into equations. XML-based map and music files are printed as XML source. |
| Notebooks | IPYNB | Markdown, code, stored text outputs, and supported embedded images. No cells are executed. |
| Email / other text | EML, SRT/VTT subtitles, ICS calendar data, VCF contact data | Readable message text or source listing. Email attachments are excluded. |
| PDFs | PDF | Original bytes are retained for individual downloads. The merge option copies pages into a new PDF. Password-protected files must first be unlocked. |

The complete extension list and per-format notes live in the app's Help dialog and `js/catalog.js`.

### Limits you should know

- **Exact Office layouts:** use Word, Excel, PowerPoint, or LibreOffice's own PDF export for exact pagination, equations, drawings, charts, fonts, headers/footers, complex positioned objects, or publication-quality fidelity.
- **Unsupported native formats:** legacy `.doc`/`.ppt`, Apple `.pages`/`.key`/`.numbers`, HEIC, camera RAW, Adobe/other design documents, Blender/CAD files, audio/video, arbitrary archives, and specialist binary datasets need a suitable native export first. The app recognizes many of these extensions and explains the next step.
- **External resources:** scripts never execute. Remote images, external stylesheets/fonts, and sibling files referenced by uploaded HTML or SVG are not fetched. Use embedded images or upload images separately. This prevents source files from silently making network requests.
- **Text and fonts:** common Latin text is selectable in the PDF. Characters outside the built-in PDF font coverage use browser-rendered image lines; those lines are not selectable/searchable. They depend on a matching font installed on your device. Install a suitable font if an uncommon script appears as boxes. This app does not bundle every world's writing system or an OCR engine.
- **Text encoding:** UTF-8 and UTF-16 LE/BE are supported. Invalid UTF-8 falls back to Windows-1252 with an explicit notice. If a legacy encoding looks wrong, resave the source as UTF-8. RTF has its own encoding handling.
- **Size:** the interface accepts at most 200 files and 64 MiB per file. Individual converters also enforce practical limits on decompressed archives, image pixels, tables, and document length. Large or unusually complex documents may need a smaller batch or desktop conversion. Cancellation happens between files; it cannot interrupt a synchronous parser halfway through a file.
- **PDF merging:** page content is copied. Document-level features such as bookmarks, form behavior, portfolios, signatures, and embedded attachments may not be retained. Keep the original PDF if those features matter.

## Privacy

File selection uses the browser's local File API. Selected files are never posted to a server. There are no analytics, advertisements, accounts, API calls, or external runtime dependencies. The service worker caches only the app's known static files. It never caches your selected source files or generated PDFs.

Visiting a hosted site still requests the application files from its host, as any website does. Those requests contain no uploaded document contents. The downloaded folder can run with no network at all.

## Project layout

| Path | Purpose |
| --- | --- |
| `index.html`, `styles.css` | Interface, accessible controls, and responsive styling |
| `js/app.js` | Queue, type picker, progress, downloads, preview, and PDF merging |
| `js/catalog.js` | Supported extensions, detection, and honest capability notes |
| `js/converters.js` | Browser conversion engines |
| `js/offline.js`, `sw.js` | Offline readiness and complete app caching |
| `manifest.webmanifest`, `assets/` | Installable app metadata and icons |
| `vendor/` | Pinned, bundled libraries and license files |
| `tools/build-offline.py` | Regenerates the cache version after code changes |
| `tests/` | Reproducible fixtures and development-only browser tests |

## Change or extend the app

Edit the static files directly. To add a converter, add a capability record in `js/catalog.js` and its implementation in `js/converters.js`.

After changing **any runtime file or vendor library**, regenerate the service worker:

```bash
python tools/build-offline.py
```

Commit the regenerated `sw.js` with the changed files. Its version is derived from the runtime files' contents, so the next online visit installs the updated complete cache. Close/reopen or reload the page after the update to use the new app code. An update does not intentionally clear the current tab's file queue.

Run the optional browser verification suite after converter changes:

```bash
python -m pip install playwright pypdf pymupdf pillow python-docx openpyxl reportlab
python -m playwright install chromium
python tests/generate_fixtures.py
python tests/integration.py --output ../test-output
python tests/ui_integration.py
```

Set `CHROMIUM_EXECUTABLE` to your browser's executable path if needed. These are developer test dependencies only; they are not required to run or publish the app.

## License and dependencies

The application code is MIT licensed. Bundled dependencies keep their own licenses; see `THIRD_PARTY_NOTICES.md` and `vendor/licenses/`. Versions, source URLs, file sizes, and SHA-256 checksums are recorded in `vendor/manifest.json`.
