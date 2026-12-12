# Third-party software

Folio PDF bundles these libraries locally so conversion can run offline. No library is fetched from a CDN at runtime. This project does not claim ownership of their code. Each license is included in `vendor/licenses/`; existing distribution copyright/license comments are retained.

| Library | Pinned version | Role | License / project |
| --- | --- | --- | --- |
| jsPDF | 4.2.1 | Create PDF pages, text, and images | MIT · <https://github.com/parallax/jsPDF> |
| pdf-lib | 1.17.1 | Read and merge existing PDF pages | MIT · <https://github.com/Hopding/pdf-lib> |
| JSZip | 3.10.1 | Read Office/EPUB archives and create result ZIPs | Used under MIT · <https://github.com/Stuk/jszip> |
| Mammoth | 1.13.1 | Read DOCX content | BSD-2-Clause · <https://github.com/mwilliamson/mammoth.js> |
| SheetJS Community Edition | 0.20.3 | Read spreadsheet values | Apache-2.0 · <https://docs.sheetjs.com/> |
| Marked | 17.0.5 | Parse Markdown | MIT · <https://github.com/markedjs/marked> |
| DOMPurify | 3.5.1 | Sanitize document markup | Used under Apache-2.0 · <https://github.com/cure53/DOMPurify> |
| Pako | 1.0.11 | TIFF decompression support | MIT / Zlib · <https://github.com/nodeca/pako> |
| UTIF.js | 3.1.0 | Decode TIFF pages | MIT · <https://github.com/photopea/UTIF.js> |

The distribution bundles may themselves contain third-party components with notices embedded in their source. Keep the bundled distribution files and accompanying licenses together when redistributing the app.

The source URLs and SHA-256 checksums of the exact bundled runtime files are in `vendor/manifest.json`. SheetJS was obtained from its official distribution CDN, not the older npm package.
