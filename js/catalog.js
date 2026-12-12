/* Folio PDF — format capability registry. No format is advertised beyond its converter. */
(function () {
  'use strict';
  const formats = [];
  function add(id, label, category, extensions, kind, mode, note) {
    formats.push(Object.freeze({id, label, category, extensions: extensions.split(' '), kind, mode,
      note, supported: mode !== 'unsupported'}));
  }
  const imageNote = 'One image per page, with its aspect ratio preserved in Fit mode.';
  add('jpeg','JPEG image','Images','jpg jpeg jpe','image','direct',imageNote);
  add('png','PNG image','Images','png','image','direct',imageNote);
  add('webp','WebP image','Images','webp','image','direct',imageNote + ' Animated files use a single frame.');
  add('gif','GIF image','Images','gif','image','direct','A single still frame; animation is not included in a PDF.');
  add('bmp','Bitmap image','Images','bmp dib','image','direct',imageNote);
  add('avif','AVIF image','Images','avif','image','direct','Requires AVIF decoding in your browser. A single still frame is used.');
  add('ico','Icon image','Images','ico','image','direct','Uses the image size selected by your browser.');
  add('svg','SVG graphic','Images','svg','svg','direct','Rendered to a high-resolution image. Embedded scripts and external resources are removed.');
  add('tiff','TIFF image','Images','tif tiff','tiff','direct','All decodable pages are included. Unusual TIFF compression may be unsupported.');
  add('pdf','PDF document','Documents','pdf','pdf','direct','Keep the original PDF or include its pages in a merged PDF. Password-protected PDFs must be unlocked first.');
  add('docx','Word document','Documents','docx','docx','reflow','Readable reflow of text, headings, lists, tables, and embedded images. Original Word pagination and complex layout are not preserved.');
  add('odt','OpenDocument text','Documents','odt','odt','reflow','Readable content reflow. Advanced styling, positioned objects, and original pagination are not preserved.');
  add('rtf','Rich text document','Documents','rtf','rtf','extract','Text extraction with paragraph breaks. Fonts, tables, and embedded objects are not preserved.');
  add('txt','Plain text','Text & data','txt text','text','reflow','Text is wrapped onto pages. UTF-8 and BOM-marked UTF-16 text are supported.');
  add('markdown','Markdown','Documents','md markdown mdx','markdown','reflow','Headings, paragraphs, lists, tables, code, and embedded data images. JSX and executable content are not run.');
  add('html','HTML page','Documents','html htm xhtml','html','reflow','Readable document content, not a webpage screenshot. Scripts, styles, remote resources, and local file references are excluded.');
  add('epub','EPUB ebook','Documents','epub','epub','reflow','Unencrypted books in chapter order. Text and embedded images reflow; publisher layout is not reproduced.');
  add('xlsx','Excel workbook','Spreadsheets','xlsx','spreadsheet','reflow','All visible sheets as paginated tables. Wide sheets continue in column bands. Uses stored cell values; no formula recalculation, charts, or print-layout reproduction.');
  add('xls','Excel 97–2003 workbook','Spreadsheets','xls','spreadsheet','reflow','All visible sheets as paginated tables. Stored cell values only; original formatting and charts are not reproduced.');
  add('xlsm','Excel macro workbook','Spreadsheets','xlsm','spreadsheet','reflow','Stored cell values as tables. Macros never run; formulas are not recalculated.');
  add('xlsb','Excel binary workbook','Spreadsheets','xlsb','spreadsheet','reflow','Stored cell values as tables. Macros, charts, and original print layout are excluded.');
  add('ods','OpenDocument spreadsheet','Spreadsheets','ods','spreadsheet','reflow','All visible sheets as tables using stored cell values; original layout is not reproduced.');
  add('csv','CSV table','Spreadsheets','csv','csv','reflow','Comma-separated table. Quoted commas and multiline cells are supported.');
  add('tsv','TSV table','Spreadsheets','tsv tab','tsv','reflow','Tab-separated table, wrapped and paginated.');
  add('pptx','PowerPoint presentation','Presentations','pptx ppsx','pptx','extract','Slide text in presentation order, on separate PDF pages. Slide images, charts, animation, and original design are not rendered.');
  add('odp','OpenDocument presentation','Presentations','odp','odp','extract','Slide text in presentation order. Original slide layout, graphics, and animations are excluded.');
  add('json','JSON data','Text & data','json geojson','json','reflow','Formatted data listing. GeoJSON is displayed as data, not as a map.');
  add('xml','XML data','Text & data','xml xsl xslt xsd musicxml kml gpx','text','extract','Readable source listing, not a rendered map, score, or diagram.');
  add('yaml','YAML data','Text & data','yaml yml','text','reflow','Readable source listing with line breaks preserved.');
  add('toml','TOML / configuration','Text & data','toml ini cfg conf properties env','text','reflow','Readable source listing. No commands or configuration are executed.');
  add('log','Log file','Text & data','log','text','reflow','Readable, paginated text listing.');
  add('subtitles','Subtitle text','Text & data','srt vtt ass ssa','text','extract','Readable subtitle source with timestamps, not video frames.');
  add('calendar','Calendar / contact text','Text & data','ics vcf','text','extract','Readable source listing, not a calendar grid or contact-card design.');
  add('email','Email message','Documents','eml','email','extract','Message headers and readable body. Attachments and remote images are excluded.');
  add('notebook','Jupyter notebook','Code & notebooks','ipynb','notebook','reflow','Markdown, source cells, stored text output, and supported embedded images. No code is executed.');
  const codeNote = 'Paginated source-code listing. The code is not executed.';
  [
    ['python','Python','py pyw pyi'],['javascript','JavaScript / TypeScript','js mjs cjs jsx ts tsx'],
    ['c','C / C++','c h cc cpp cxx hpp hxx'],['csharp','C#','cs'],['java','Java','java'],
    ['rust','Rust','rs'],['go','Go','go'],['swift','Swift','swift'],['kotlin','Kotlin','kt kts'],
    ['ruby','Ruby','rb'],['php','PHP','php'],['lua','Lua','lua'],['r','R','r rmd'],
    ['shell','Shell / PowerShell','sh bash zsh fish bat cmd ps1'],['sql','SQL','sql'],
    ['css','CSS / Sass','css scss sass less'],['matlab','MATLAB / Octave source','m'],
    ['latex','LaTeX source','tex sty cls bib'],['other-code','Other source code','dart scala pl pm jl hs ex exs erl fs fsx vb vbs asm s pas f90 f95 for make cmake dockerfile']
  ].forEach(([id, label, ext]) => add(id,label,'Code & notebooks',ext,'text','extract',
    id === 'latex' ? 'Prints LaTeX source as text. Does not compile equations or a typeset document.' : codeNote));
  const unsupported = [
    ['legacy-office','Legacy Word / PowerPoint','doc dot wps wpd ppt pps pot','Open in Word, PowerPoint, LibreOffice, or the originating app and export to PDF. For text conversion here, save as DOCX or PPTX first.'],
    ['apple','Apple iWork','pages key numbers','Export to PDF in Pages, Keynote, or Numbers. Alternatively export DOCX, PPTX, or XLSX for a content-only conversion here.'],
    ['heic','HEIC / HEIF','heic heif','Export a JPEG or PNG in your photo app first. A HEIC decoder is not included.'],
    ['raw','Camera RAW / advanced images','raw cr2 cr3 nef arw dng raf orf rw2 exr hdr jxl tga psd psb xcf kra','Develop or export a JPEG, PNG, or TIFF from an app that reads this image format.'],
    ['design','Design & publishing files','ai indd idml afdesign afphoto afpub cdr fig sketch pub sla','Export a PDF from the design app. The native file format needs its original renderer.'],
    ['cad','CAD / 3D / engineering','dwg dxf step stp iges igs sldprt sldasm slddrw f3d fcstd blend obj stl fbx gltf glb 3mf skp rvt ifc','Export drawings to PDF or rendered views to PNG from your CAD or 3D app first.'],
    ['ebook-other','Other ebook / page formats','mobi azw azw3 djvu xps oxps ps eps','Use a reader or desktop converter that supports this format. Encrypted books require authorized access.'],
    ['archive','Archives & disk images','zip rar 7z tar gz bz2 xz iso img vhd','Extract the archive yourself, then add the supported files. This app does not recursively convert arbitrary archives.'],
    ['media','Audio / video','mp3 wav flac aac ogg m4a mp4 mov mkv webm avi','Export a transcript, still images, or a storyboard first; PDF cannot reproduce the original playback.'],
    ['binary-data','Binary & scientific data','parquet feather h5 hdf5 nc mat nb mlx ggb fits fit vtk vtu pdb cif mol sdf dcm db sqlite mdb accdb','Use the appropriate scientific or database software to export a table, image, report, or PDF first.'],
    ['misc-binary','Other specialist formats','msg mscz mscx mxl mid midi ttf otf woff woff2 shp kmz vsd vsdx drawio mhtml mht webarchive exe dll app enc','Export the visible content to PDF, HTML, plain text, or an image in the originating app first.']
  ];
  unsupported.forEach(([id,label,ext,note])=>add(id,label,'Needs another app',ext,'unsupported','unsupported',note));
  const byIdMap = new Map(formats.map(f=>[f.id,f]));
  const byExt = new Map();
  formats.forEach(f=>f.extensions.forEach(ext=>byExt.set(ext,f)));
  const unknown = Object.freeze({id:'unknown',label:'Unrecognized file',category:'Needs another app',extensions:[],kind:'unsupported',mode:'unsupported',supported:false,
    note:'No local converter is available for this extension. Export to PDF, DOCX, text, or an image in the originating app first.'});
  function extension(name) {
    const base = String(name || '').split(/[\\/]/).pop().toLowerCase();
    if (['dockerfile','makefile','cmakelists.txt','license','readme'].includes(base)) return ({makefile:'make','cmakelists.txt':'cmake',license:'txt',readme:'txt'})[base] || base;
    if (base === '.env') return 'env';
    const at = base.lastIndexOf('.');
    return at < 0 || at === base.length-1 ? '' : base.slice(at+1);
  }
  function detect(file) {
    const ext = extension(typeof file === 'string' ? file : file && file.name);
    // A known or unknown extension takes priority over an easily forged MIME hint.
    if (ext) return byExt.get(ext) || unknown;
    const mime = typeof file === 'object' ? String(file.type || '').toLowerCase() : '';
    const map = {'image/jpeg':'jpeg','image/png':'png','image/webp':'webp','image/gif':'gif','image/bmp':'bmp','image/avif':'avif','image/tiff':'tiff','image/svg+xml':'svg','application/pdf':'pdf','text/plain':'txt','text/markdown':'markdown','text/html':'html','text/csv':'csv','application/json':'json'};
    return byIdMap.get(map[mime]) || unknown;
  }
  window.FolioFormats = Object.freeze(formats);
  window.FolioCatalog = Object.freeze({formats: window.FolioFormats, byId:id=>byIdMap.get(id) || null,
    extension, detect, accepts:(file,format)=>detect(file).id === (typeof format === 'string' ? format : format.id),
    supportedExtensions:Object.freeze(formats.filter(f=>f.supported).flatMap(f=>f.extensions))});
})();
