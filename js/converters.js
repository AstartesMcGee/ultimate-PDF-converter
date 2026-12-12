/* Folio PDF — local, offline conversion engines. No network requests. */
(function (global) {
  'use strict';

  const MAX_INPUT = 64 * 1024 * 1024;
  const MAX_EXPANDED = 128 * 1024 * 1024;
  const MAX_TEXT = 2 * 1024 * 1024;
  const MAX_HTML = 32 * 1024 * 1024;
  const MAX_PAGES = 1000;
  const MAX_CELLS = 250000;
  const MAX_PIXELS = 48000000;
  const SAFE_IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|x-icon);base64,/i;
  const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DT', 'DD']);

  function warn(list, message) { if (!list.includes(message)) list.push(message); }
  function fail(message) { throw new Error(message); }
  function nextFrame() { return new Promise(resolve => setTimeout(resolve, 0)); }
  function safeText(value) { return String(value == null ? '' : value).replace(/\u0000/g, '').replace(/\r\n?/g, '\n'); }
  function extension(name) { return String(name).toLowerCase().split('.').pop(); }
  function b64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(binary);
  }
  function mimeFor(name) {
    return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon', svg: 'image/svg+xml' })[extension(name)] || 'application/octet-stream';
  }
  function textLimit(text) {
    if (text.length > MAX_TEXT) fail('This file contains more than 2 million text characters. Split it into smaller files before converting.');
    return text;
  }
  async function readText(file, warnings) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let encoding = 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
    else {
      const sample = bytes.subarray(0, Math.min(400, bytes.length));
      let evenZero = 0, oddZero = 0;
      for (let i = 0; i < sample.length; i++) if (!sample[i]) { if (i % 2) oddZero++; else evenZero++; }
      if (oddZero > sample.length * 0.2 && evenZero < sample.length * 0.05) encoding = 'utf-16le';
      else if (evenZero > sample.length * 0.2 && oddZero < sample.length * 0.05) encoding = 'utf-16be';
    }
    let text;
    try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
    catch (_) {
      if (encoding !== 'utf-8') fail('This text file has invalid Unicode encoding. Save it as UTF-8 in a text editor and try again.');
      text = new TextDecoder('windows-1252').decode(bytes);
      warn(warnings, 'This file was not valid UTF-8 and was decoded as Windows-1252. If characters look wrong, save the source as UTF-8 and convert it again.');
    }
    if ((text.match(/\u0000/g) || []).length > Math.max(3, text.length * 0.01)) fail('This appears to be binary data, not a text document. Select its actual file format instead.');
    return text.replace(/^\uFEFF/, '');
  }
  function nativeText(text) { return /^[\t\x20-\x7e\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2020\u2021\u2022\u2026\u2030\u2039\u203a\u20ac]*$/.test(text); }
  function cleanControls(text) { return safeText(text).replace(/[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ''); }
  function need(name) { if (!global[name]) fail('A bundled conversion library is missing (' + name + '). Extract the entire app folder before opening it.'); return global[name]; }

  class Renderer {
    constructor(name, settings, warnings) {
      const jsPDF = need('jspdf').jsPDF;
      this.settings = settings;
      this.warnings = warnings;
      this.name = name;
      this.doc = new jsPDF({ unit: 'pt', format: settings.pageSize === 'letter' ? 'letter' : 'a4', orientation: settings.orientation === 'landscape' ? 'landscape' : 'portrait', compress: true, putOnlyUsedFonts: true });
      this.doc.setProperties({ title: name, creator: 'Folio PDF', subject: 'Converted locally in your browser' });
      this.w = this.doc.internal.pageSize.getWidth();
      this.h = this.doc.internal.pageSize.getHeight();
      this.margin = Math.max(18, Math.min(72, Number(settings.margin) || 36));
      this.width = this.w - 2 * this.margin;
      this.fontSize = Math.max(8, Math.min(20, Number(settings.fontSize) || 11));
      this.top = this.margin + (settings.includeFileName ? 22 : 0);
      this.bottom = this.h - this.margin - 14;
      this.y = this.top;
      this.measureCanvas = document.createElement('canvas');
      this.measureContext = this.measureCanvas.getContext('2d');
      this.pageHeader();
    }
    pageHeader() {
      if (!this.settings.includeFileName) return;
      let text = this.name;
      while (text.length > 3 && this.measure(text, 9, 'normal', 'sans') > this.width) text = text.slice(0, -4) + '...';
      this.drawLine(text, this.margin, this.margin - 2, 9, 'normal', 'sans', [101, 111, 126]);
      this.doc.setDrawColor(219, 224, 231);
      this.doc.setLineWidth(0.5);
      this.doc.line(this.margin, this.margin + 11, this.w - this.margin, this.margin + 11);
    }
    newPage() {
      if (this.doc.getNumberOfPages() >= MAX_PAGES) fail('This conversion would exceed 1,000 pages. Split the source file or choose a smaller font.');
      this.doc.addPage(); this.y = this.top; this.pageHeader();
    }
    ensure(height) { if (this.y + height > this.bottom && this.y > this.top + 0.1) this.newPage(); }
    font(size, style, family) {
      this.doc.setFont(family === 'mono' ? 'courier' : 'helvetica', style || 'normal');
      this.doc.setFontSize(size);
      this.measureContext.font = (style === 'bold' ? 'bold ' : style === 'italic' ? 'italic ' : '') + size + 'px ' + (family === 'mono' ? 'monospace' : 'system-ui, sans-serif');
    }
    measure(text, size, style, family) {
      this.font(size, style, family);
      return nativeText(text) ? this.doc.getTextWidth(text) : this.measureContext.measureText(text).width;
    }
    wrap(text, width, size, style, family, preserve) {
      const output = [];
      for (const sourceLine of cleanControls(text).replace(/\t/g, '    ').split('\n')) {
        const line = preserve ? sourceLine : sourceLine.replace(/\s+/g, ' ').trim();
        if (!line) { output.push(''); continue; }
        const tokens = line.match(/\S+\s*|\s+/g) || [''];
        let current = '';
        for (let token of tokens) {
          if (this.measure(current + token, size, style, family) <= width) { current += token; continue; }
          if (current.trim()) { output.push(current.trimEnd()); current = ''; }
          if (!preserve) token = token.trimStart();
          if (this.measure(token, size, style, family) <= width) { current = token; continue; }
          for (const char of Array.from(token)) {
            if (current && this.measure(current + char, size, style, family) > width) { output.push(current); current = ''; }
            current += char;
          }
        }
        if (current || !output.length) output.push(current.trimEnd());
      }
      return output;
    }
    drawLine(text, x, y, size, style, family, color) {
      if (!text) return;
      color = color || [34, 43, 56];
      this.font(size, style, family);
      if (nativeText(text)) {
        this.doc.setTextColor.apply(this.doc, color);
        this.doc.text(text, x, y + size, { baseline: 'alphabetic' });
      } else {
        warn(this.warnings, 'Some Unicode text is rendered as crisp images using your installed fonts. Those lines are not selectable or searchable in the PDF.');
        const width = Math.max(1, Math.ceil(this.measureContext.measureText(text).width + 4));
        const height = Math.ceil(size * 1.55 + 4);
        const scale = 3;
        const canvas = document.createElement('canvas');
        canvas.width = width * scale; canvas.height = height * scale;
        const ctx = canvas.getContext('2d'); ctx.scale(scale, scale);
        ctx.font = this.measureContext.font; ctx.fillStyle = 'rgb(' + color.join(',') + ')'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(text, 0, size);
        this.doc.addImage(canvas, 'PNG', x, y, width, height, undefined, 'FAST');
        canvas.width = canvas.height = 1;
      }
    }
    paragraph(text, options) {
      const o = options || {};
      const size = o.size || this.fontSize;
      const lineHeight = size * (o.family === 'mono' ? 1.35 : 1.4);
      const indent = o.indent || 0;
      const lines = this.wrap(text, this.width - indent, size, o.style || 'normal', o.family || 'sans', !!o.preserve);
      if (o.before) { this.ensure(o.before + lineHeight); this.y += o.before; }
      if (o.heading) this.ensure(Math.min(lines.length, 2) * lineHeight + this.fontSize * 1.4);
      for (const line of lines) {
        this.ensure(lineHeight);
        this.drawLine(line, this.margin + indent, this.y, size, o.style || 'normal', o.family || 'sans', o.color);
        this.y += lineHeight;
      }
      this.y += o.after === undefined ? size * 0.5 : o.after;
    }
    heading(text, level) {
      const sizes = [22, 18, 15, 13, 12, 11];
      this.paragraph(text, { size: sizes[Math.min(5, Math.max(0, level - 1))], style: 'bold', before: this.y > this.top ? 10 : 0, after: 7, heading: true });
    }
    rule() {
      this.ensure(18); this.y += 6; this.doc.setDrawColor(205, 212, 222); this.doc.line(this.margin, this.y, this.w - this.margin, this.y); this.y += 12;
    }
    async image(source, options) {
      const o = options || {};
      const loaded = source instanceof HTMLCanvasElement ? { canvas: source, width: source.width, height: source.height } : await imageCanvas(source);
      const maxHeight = this.bottom - this.top;
      let width = this.width;
      let height = loaded.height / loaded.width * width;
      if (!o.fillPage) {
        width = Math.min(width, loaded.width * 0.75);
        height = loaded.height / loaded.width * width;
      }
      if (height > maxHeight) { width *= maxHeight / height; height = maxHeight; }
      this.ensure(height + (o.fillPage ? 0 : 8));
      if (o.fillPage && this.settings.imageFit === 'cover') {
        const scale = Math.max(this.width / loaded.width, maxHeight / loaded.height);
        const coverW = loaded.width * scale, coverH = loaded.height * scale;
        this.doc.saveGraphicsState();
        this.doc.rect(this.margin, this.top, this.width, maxHeight); this.doc.clip(); this.doc.discardPath();
        this.doc.addImage(loaded.canvas, 'PNG', this.margin + (this.width - coverW) / 2, this.top + (maxHeight - coverH) / 2, coverW, coverH, undefined, 'FAST');
        this.doc.restoreGraphicsState(); this.y = this.bottom;
      } else {
        const y = o.fillPage ? this.top + (maxHeight - height) / 2 : this.y;
        this.doc.addImage(loaded.canvas, 'PNG', this.margin + (this.width - width) / 2, y, width, height, undefined, 'FAST');
        this.y = y + height + (o.fillPage ? 0 : 10);
      }
      if (!(source instanceof HTMLCanvasElement)) loaded.canvas.width = loaded.canvas.height = 1;
    }
    table(rows, caption) {
      if (!rows.length) { this.paragraph('(Empty table)'); return; }
      const columns = rows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
      if (!columns) return;
      if (rows.length * columns > MAX_CELLS) fail('This table exceeds 250,000 cells. Export a smaller range and try again.');
      const size = this.fontSize;
      const lineHeight = size * 1.35;
      const widths = Array.from({ length: columns }, (_, c) => {
        let desired = 62;
        for (let r = 0; r < Math.min(rows.length, 40); r++) {
          const value = safeText(rows[r][c]);
          desired = Math.max(desired, Math.min(155, this.measure(value.slice(0, 28), size, 'normal', 'sans') + 14));
        }
        return Math.min(this.width, desired);
      });
      const bands = [];
      for (let start = 0; start < columns;) {
        let total = 0, end = start;
        while (end < columns && (total + widths[end] <= this.width + 0.01 || end === start)) { total += widths[end]; end++; }
        bands.push({ start, end, widths: widths.slice(start, end), total }); start = end;
      }
      const letters = n => { let out = ''; do { out = String.fromCharCode(65 + n % 26) + out; n = Math.floor(n / 26) - 1; } while (n >= 0); return out; };
      if (bands.length > 1) warn(this.warnings, 'Wide tables are split into labeled column bands so no columns are clipped.');
      bands.forEach((band, bandIndex) => {
        if (bandIndex) this.newPage();
        if (caption || bands.length > 1) this.paragraph((caption || 'Table') + (bands.length > 1 ? ' · columns ' + letters(band.start) + '–' + letters(band.end - 1) : ''), { style: 'bold', before: 6, after: 6 });
        const bandWidths = band.widths.map(w => w * Math.min(1.4, this.width / band.total));
        const head = () => {
          this.ensure(lineHeight + 13);
          let x = this.margin;
          bandWidths.forEach((width, i) => {
            this.doc.setFillColor(39, 51, 70); this.doc.rect(x, this.y, width, lineHeight + 10, 'F');
            this.drawLine(letters(band.start + i), x + 6, this.y + 5, size, 'bold', 'sans', [255, 255, 255]); x += width;
          }); this.y += lineHeight + 10;
        };
        head();
        rows.forEach((row, rowIndex) => {
          const wrapped = bandWidths.map((width, i) => this.wrap(safeText(row[band.start + i]), width - 12, size, rowIndex === 0 ? 'bold' : 'normal', 'sans', true));
          const length = Math.max(1, ...wrapped.map(lines => lines.length));
          let offset = 0;
          while (offset < length) {
            let fit = Math.floor((this.bottom - this.y - 10) / lineHeight);
            if (fit < 1) { this.newPage(); head(); fit = Math.floor((this.bottom - this.y - 10) / lineHeight); }
            const take = Math.min(length - offset, Math.max(1, fit));
            const height = take * lineHeight + 10;
            let x = this.margin;
            bandWidths.forEach((width, i) => {
              this.doc.setFillColor(...(rowIndex === 0 ? [232, 237, 244] : rowIndex % 2 ? [248, 249, 252] : [255, 255, 255]));
              this.doc.setDrawColor(218, 223, 231); this.doc.setLineWidth(0.35); this.doc.rect(x, this.y, width, height, 'FD');
              for (let line = 0; line < take; line++) this.drawLine(wrapped[i][offset + line] || '', x + 6, this.y + 5 + line * lineHeight, size, rowIndex === 0 ? 'bold' : 'normal', 'sans');
              x += width;
            });
            this.y += height; offset += take;
            if (offset < length) { this.newPage(); head(); }
          }
        });
        this.y += 12;
      });
    }
    finish() {
      const count = this.doc.getNumberOfPages();
      for (let page = 1; page <= count; page++) {
        this.doc.setPage(page); this.doc.setFont('helvetica', 'normal'); this.doc.setFontSize(8); this.doc.setTextColor(122, 131, 145);
        this.doc.text(page + ' / ' + count, this.w - this.margin, this.h - Math.max(12, this.margin / 2), { align: 'right' });
      }
      return new Uint8Array(this.doc.output('arraybuffer'));
    }
  }

  async function imageCanvas(source) {
    const isBlob = source instanceof Blob;
    const url = isBlob ? URL.createObjectURL(source) : source;
    const img = new Image();
    try {
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('Your browser could not decode this image. The file may be damaged or use an unsupported image codec.')); img.src = url; });
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) fail('The image has no readable dimensions.');
      if (w * h > MAX_PIXELS) fail('This image exceeds 48 megapixels. Resize it before converting to keep memory use manageable.');
      const vectorScale = isBlob && /svg/i.test(source.type) ? Math.max(1, 2400 / Math.max(w, h)) : 1;
      const scale = Math.min(vectorScale, 8192 / Math.max(w, h), Math.sqrt(16000000 / (w * h)));
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return { canvas, width: canvas.width, height: canvas.height };
    } finally { if (isBlob) URL.revokeObjectURL(url); }
  }

  function sanitiseHTML(source) {
    // Rename resource attributes before parsing: even inert-document parsing cannot
    // accidentally fetch a user's remote image, stylesheet, frame, or font.
    // Only touch attributes in actual tags, preserving examples such as
    // &lt;img src="example.png"&gt; inside a Markdown code block.
    const resourceAttributes = new Set(['src', 'srcset', 'href', 'style', 'poster', 'background', 'action', 'formaction', 'codebase', 'xlink:href', 'data', 'archive', 'code', 'manifest']);
    let inert = '', position = 0;
    while (position < source.length) {
      const start = source.indexOf('<', position);
      if (start < 0) { inert += source.slice(position); break; }
      inert += source.slice(position, start);
      if (!/[a-z/!?]/i.test(source[start + 1] || '')) { inert += '<'; position = start + 1; continue; }
      let end = start + 1, quote = '';
      for (; end < source.length; end++) {
        const char = source[end];
        if (quote) { if (char === quote) quote = ''; }
        else if (char === '"' || char === "'") quote = char;
        else if (char === '>') break;
      }
      const tag = source.slice(start, Math.min(end + 1, source.length));
      inert += tag.replace(/([\s/]+)([^\s"'<>/=]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/g, (whole, space, name, equals, value) => resourceAttributes.has(name.toLowerCase()) ? space + 'data-folio-' + name.toLowerCase().replace(':', '-') + equals + value : whole);
      position = end + 1;
    }
    return need('DOMPurify').sanitize(inert, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['script', 'style', 'link', 'meta', 'base', 'iframe', 'frame', 'object', 'embed', 'applet', 'video', 'audio', 'source', 'track', 'form', 'input', 'button', 'textarea', 'select', 'canvas', 'svg', 'math'],
      FORBID_ATTR: ['src', 'srcset', 'href', 'style', 'poster', 'background', 'action', 'formaction'],
      ALLOW_DATA_ATTR: true
    });
  }

  function htmlBlocks(source, warnings, allowLocalImages) {
    if (source.length > MAX_HTML) fail('This document’s markup and embedded images exceed 32 MB. Reduce its embedded image sizes and try again.');
    const template = document.createElement('template'); template.innerHTML = sanitiseHTML(source);
    textLimit(template.content.textContent || '');
    const blocks = [];
    const inlineText = node => {
      if (node.nodeType === 3) return node.nodeValue;
      if (node.nodeType !== 1) return '';
      if (node.tagName === 'BR') return '\n';
      if (node.tagName === 'IMG') return '';
      return Array.from(node.childNodes).map(inlineText).join('');
    };
    const imageBlock = node => {
      const src = (node.getAttribute('data-folio-src') || '').trim();
      if (SAFE_IMAGE_DATA.test(src)) blocks.push({ type: 'image', src });
      else if (allowLocalImages && src && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(src)) blocks.push({ type: 'image', src, local: true });
      else {
        if (src) warn(warnings, 'External or unsupported images were omitted. Only embedded raster images are used; no remote resources are downloaded.');
        const alt = node.getAttribute('alt'); if (alt) blocks.push({ type: 'paragraph', text: '[Image: ' + alt + ']' });
      }
    };
    const walk = container => {
      let buffer = '';
      const flush = () => { if (buffer.trim()) blocks.push({ type: 'paragraph', text: buffer.trim() }); buffer = ''; };
      for (const node of container.childNodes) {
        if (node.nodeType === 3) { buffer += node.nodeValue; continue; }
        if (node.nodeType !== 1) continue;
        const tag = node.tagName;
        if (tag === 'IMG') { flush(); imageBlock(node); }
        else if (/^H[1-6]$/.test(tag)) { flush(); blocks.push({ type: 'heading', text: inlineText(node).trim(), level: Number(tag[1]) }); }
        else if (tag === 'PRE') { flush(); blocks.push({ type: 'code', text: node.textContent }); }
        else if (tag === 'TABLE') {
          flush(); const rows = Array.from(node.querySelectorAll('tr')).map(row => Array.from(row.children).filter(cell => /^(TH|TD)$/.test(cell.tagName)).map(cell => inlineText(cell).trim()));
          if (rows.length) blocks.push({ type: 'table', rows });
          if (node.querySelector('img')) warn(warnings, 'Images inside table cells were omitted.');
        } else if (tag === 'UL' || tag === 'OL') {
          flush(); let index = Number(node.getAttribute('start')) || 1;
          for (const li of node.children) {
            if (li.tagName !== 'LI') continue;
            let text = ''; for (const child of li.childNodes) if (!(child.nodeType === 1 && /^(UL|OL)$/.test(child.tagName))) text += inlineText(child);
            blocks.push({ type: 'paragraph', text: (tag === 'OL' ? index++ + '. ' : '• ') + text.trim(), indent: 10 });
            for (const child of li.children) if (/^(UL|OL)$/.test(child.tagName)) walk({ childNodes: [child] });
          }
        } else if (tag === 'HR') { flush(); blocks.push({ type: 'rule' }); }
        else if (BLOCK_TAGS.has(tag)) { flush(); walk(node); }
        else if (tag === 'BR') buffer += '\n';
        else if (node.querySelector && node.querySelector('img')) { flush(); walk(node); }
        else buffer += inlineText(node);
      }
      flush();
    };
    walk(template.content);
    if (blocks.length > 15000) fail('This document has too many sections to convert in one batch. Split it into smaller documents.');
    return blocks;
  }

  async function renderBlocks(renderer, blocks, warnings, imageResolver, progress) {
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (block.type === 'heading') renderer.heading(block.text, block.level || 1);
      else if (block.type === 'code') renderer.paragraph(block.text, { family: 'mono', preserve: true, size: renderer.fontSize });
      else if (block.type === 'paragraph') renderer.paragraph(block.text, { indent: block.indent || 0, preserve: !!block.preserve });
      else if (block.type === 'table') renderer.table(block.rows, block.caption);
      else if (block.type === 'rule') renderer.rule();
      else if (block.type === 'page') renderer.newPage();
      else if (block.type === 'image') {
        try {
          const source = block.local && imageResolver ? await imageResolver(block.src) : block.src;
          if (source) await renderer.image(source);
          else warn(warnings, 'An embedded image could not be read and was omitted.');
        } catch (error) { warn(warnings, 'An embedded image was omitted: ' + error.message); }
      }
      if (i % 20 === 0) { if (progress) progress(35 + 55 * i / Math.max(1, blocks.length), 'Laying out pages'); await nextFrame(); }
    }
  }

  async function openZip(bytes) {
    const zip = await need('JSZip').loadAsync(bytes, { createFolders: false });
    let total = 0, entries = 0;
    for (const entry of Object.values(zip.files)) {
      entries++;
      if (entry._data && typeof entry._data.uncompressedSize === 'number') total += entry._data.uncompressedSize;
      if (entries > 10000 || total > MAX_EXPANDED) fail('This document expands to more than 128 MB or 10,000 entries. Split or simplify it before converting.');
    }
    return zip;
  }
  async function zipText(zip, path, required) {
    const entry = zip.file(path);
    if (!entry) { if (required !== false) fail('The document is missing ' + path + '. Check that the file extension matches its actual format.'); return ''; }
    const text = await entry.async('string');
    if (text.length > MAX_TEXT * 8) fail('An internal document section is too large to process safely.');
    return text;
  }
  function xml(source) {
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) fail('This document contains an unsupported XML document type or entity declaration.');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) fail('The document contains malformed XML. Try opening and saving it in its original application.');
    return doc;
  }
  function elements(root, localName) { return Array.from(root.getElementsByTagNameNS('*', localName)); }
  function attr(node, localName) { const match = Array.from(node.attributes || []).find(a => a.localName === localName); return match ? match.value : ''; }
  function resolvePath(base, target) {
    target = decodeURIComponent(target.split('#')[0].split('?')[0]);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return null;
    const parts = (target[0] === '/' ? target.slice(1) : base.slice(0, base.lastIndexOf('/') + 1) + target).split('/');
    const clean = [];
    for (const part of parts) { if (!part || part === '.') continue; if (part === '..') { if (!clean.length) return null; clean.pop(); } else clean.push(part); }
    return clean.join('/');
  }
  async function zipImage(zip, path) {
    if (!path || !zip.file(path)) return null;
    const mime = mimeFor(path);
    if (mime === 'image/svg+xml') return sanitiseSVG(await zipText(zip, path));
    if (!/^image\//.test(mime)) return null;
    return new Blob([await zip.file(path).async('uint8array')], { type: mime });
  }

  function sanitiseSVG(source) {
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) fail('SVG document types and XML entities are not supported. Save a plain SVG and try again.');
    const cleaned = need('DOMPurify').sanitize(source, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject', 'style', 'animate', 'animateTransform', 'animateMotion', 'set', 'feImage'] });
    const doc = xml(cleaned), root = doc.documentElement;
    if (root.localName !== 'svg') fail('This file does not contain a valid SVG image.');
    for (const node of [root, ...Array.from(root.getElementsByTagName('*'))]) {
      for (const attribute of Array.from(node.attributes)) {
        const name = attribute.name.toLowerCase(), value = attribute.value.trim();
        if (name.startsWith('on') || name === 'style' || /url\(\s*['"]?(?!#)/i.test(value) || ((name === 'href' || name.endsWith(':href')) && !value.startsWith('#') && !SAFE_IMAGE_DATA.test(value))) node.removeAttribute(attribute.name);
      }
    }
    if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    let width = parseFloat(root.getAttribute('width')), height = parseFloat(root.getAttribute('height'));
    const viewBox = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (!Number.isFinite(width) || !Number.isFinite(height) || /%/.test((root.getAttribute('width') || '') + (root.getAttribute('height') || ''))) {
      width = viewBox.length === 4 && viewBox[2] > 0 ? viewBox[2] : 1000;
      height = viewBox.length === 4 && viewBox[3] > 0 ? viewBox[3] : 1000;
      root.setAttribute('width', String(width)); root.setAttribute('height', String(height));
    }
    if (width * height > MAX_PIXELS) fail('This SVG has an oversized canvas. Reduce its dimensions before converting.');
    return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
  }

  function parseDelimited(text, delimiter) {
    text = textLimit(safeText(text)).replace(/^\uFEFF/, '');
    const rows = []; let row = [], cell = '', quoted = false, cellStart = true, count = 0;
    const pushCell = () => { row.push(cell); cell = ''; cellStart = true; if (++count > MAX_CELLS) fail('This file exceeds 250,000 cells. Split it into smaller files.'); };
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) { if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (char === '"') quoted = false; else cell += char; }
      else if (char === '"' && cellStart) { quoted = true; cellStart = false; }
      else if (char === delimiter) pushCell();
      else if (char === '\n') { pushCell(); rows.push(row); row = []; }
      else { cell += char; cellStart = false; }
    }
    if (quoted) fail('The delimited file has an unclosed quoted field. Fix the source file and try again.');
    if (cell.length || row.length || (text && !text.endsWith('\n'))) { pushCell(); rows.push(row); }
    return rows;
  }

  function rtfText(source) {
    if (!/^\s*\{\\rtf/i.test(source)) fail('This file does not appear to be a valid RTF document.');
    textLimit(source);
    const stack = []; let state = { skip: false, uc: 1 }, out = '', fallback = 0;
    const destinations = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'footer', 'footerl', 'footerr', 'generator', 'filetbl', 'listtable', 'listoverridetable', 'xmlnstbl', 'datastore', 'themedata', 'colorschememapping', 'fldinst']);
    const decoder = new TextDecoder('windows-1252');
    const emit = value => { if (state.skip) return; if (fallback > 0) fallback--; else out += value; };
    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (char === '{') { stack.push({ ...state }); if (stack.length > 200) fail('This RTF contains too many nested groups.'); }
      else if (char === '}') { state = stack.pop() || state; }
      else if (char === '\\') {
        const next = source[++i];
        if (next === "'") { const hex = source.slice(i + 1, i + 3); if (/^[a-f0-9]{2}$/i.test(hex)) { emit(decoder.decode(new Uint8Array([parseInt(hex, 16)]))); i += 2; } }
        else if (next === '*' ) state.skip = true;
        else if (next === '\\' || next === '{' || next === '}') emit(next);
        else if (next === '~') emit('\u00a0');
        else if (next === '_') emit('-');
        else if (next === '-') { /* Optional hyphen. */ }
        else if (/[a-z]/i.test(next || '')) {
          let word = next; while (/[a-z]/i.test(source[i + 1] || '')) word += source[++i];
          let value = ''; if (source[i + 1] === '-') value += source[++i]; while (/\d/.test(source[i + 1] || '')) value += source[++i];
          if (source[i + 1] === ' ') i++;
          const number = value === '' ? null : Number(value);
          if (destinations.has(word)) state.skip = true;
          else if (word === 'uc' && number !== null) state.uc = Math.max(0, Math.min(16, number));
          else if (word === 'u' && number !== null) { if (!state.skip) { out += String.fromCharCode(number < 0 ? number + 65536 : number); fallback = state.uc; } }
          else if (word === 'bin' && number !== null) i += Math.max(0, number);
          else if (!state.skip && ['par', 'line', 'row'].includes(word)) { out += '\n'; fallback = 0; }
          else if (!state.skip && ['tab', 'cell'].includes(word)) out += '\t';
          else if (!state.skip && ({ emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”' })[word]) out += ({ emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”' })[word];
        }
      } else if (char !== '\r' && char !== '\n') emit(char);
    }
    return out.trim();
  }

  function odText(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return '';
    if (node.localName === 's') return ' '.repeat(Math.min(100, Number(attr(node, 'c')) || 1));
    if (node.localName === 'tab') return '\t';
    if (node.localName === 'line-break') return '\n';
    return Array.from(node.childNodes).map(odText).join('');
  }
  async function openDocumentBlocks(zip, warnings) {
    const content = xml(await zipText(zip, 'content.xml')); const blocks = [];
    const walk = node => {
      for (const child of node.children || []) {
        if (child.localName === 'h') blocks.push({ type: 'heading', text: odText(child), level: Number(attr(child, 'outline-level')) || 1 });
        else if (child.localName === 'p') {
          const inList = child.parentElement && child.parentElement.localName === 'list-item';
          const text = odText(child); if (text.trim()) blocks.push({ type: 'paragraph', text: (inList ? '• ' : '') + text });
          for (const image of elements(child, 'image')) { const path = attr(image, 'href'); if (path) blocks.push({ type: 'image', src: path, local: true }); }
        } else if (child.localName === 'table') {
          const rows = [];
          for (const row of elements(child, 'table-row')) {
            const cells = [];
            for (const cell of Array.from(row.children).filter(c => c.localName === 'table-cell' || c.localName === 'covered-table-cell')) {
              const repeat = Math.max(1, Number(attr(cell, 'number-columns-repeated')) || 1);
              if (repeat > 1000) fail('An OpenDocument table repeats more than 1,000 columns. Export a smaller range and try again.');
              const text = elements(cell, 'p').map(odText).join('\n');
              for (let j = 0; j < repeat; j++) cells.push(text);
            }
            const repeats = Math.max(1, Number(attr(row, 'number-rows-repeated')) || 1);
            if (repeats > 10000) fail('An OpenDocument table repeats more than 10,000 rows. Export a smaller range and try again.');
            if ((rows.length + repeats) * Math.max(1, cells.length) > MAX_CELLS) fail('This document table exceeds 250,000 cells.');
            for (let j = 0; j < repeats; j++) rows.push(cells);
          }
          if (rows.length) blocks.push({ type: 'table', rows });
        } else if (child.localName === 'image') { const path = attr(child, 'href'); if (path) blocks.push({ type: 'image', src: path, local: true }); }
        else walk(child);
      }
    };
    walk(content.documentElement);
    warn(warnings, 'OpenDocument text is reflowed. Original page breaks, precise positioning, styles, and headers/footers are not reproduced.');
    return blocks;
  }

  async function renderEpub(renderer, zip, warnings, progress) {
    const encryption = await zipText(zip, 'META-INF/encryption.xml', false);
    if (encryption) {
      const encrypted = xml(encryption);
      if (elements(encrypted, 'EncryptionMethod').some(node => !/idpf.org\/2008\/embedding|ns.adobe.com\/pdf\/enc#RC/i.test(attr(node, 'Algorithm')))) fail('This EPUB contains encrypted content. Only DRM-free EPUB files can be converted.');
    }
    const container = xml(await zipText(zip, 'META-INF/container.xml'));
    const rootfile = elements(container, 'rootfile')[0]; if (!rootfile) fail('This EPUB has no readable package document.');
    const opfPath = attr(rootfile, 'full-path'), opf = xml(await zipText(zip, opfPath));
    const manifest = new Map(elements(opf, 'item').map(item => [attr(item, 'id'), { path: resolvePath(opfPath, attr(item, 'href')), media: attr(item, 'media-type') }]));
    const chapters = elements(opf, 'itemref').map(item => manifest.get(attr(item, 'idref'))).filter(item => item && /html/.test(item.media));
    if (!chapters.length) fail('This EPUB has no readable HTML chapters in its reading order.');
    if (chapters.length > 2000) fail('This EPUB contains too many chapters to convert in one batch.');
    warn(warnings, 'EPUB chapters follow the book’s reading order and are reflowed. Publisher typography, DRM-protected content, and interactive media are not reproduced.');
    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      const blocks = htmlBlocks(await zipText(zip, chapter.path), warnings, true);
      if (i && blocks.length) renderer.newPage();
      await renderBlocks(renderer, blocks, warnings, src => zipImage(zip, resolvePath(chapter.path, src)));
      progress(35 + 55 * (i + 1) / chapters.length, 'Converting chapter ' + (i + 1) + ' of ' + chapters.length);
      await nextFrame();
    }
  }

  async function renderSlides(renderer, zip, kind, warnings, progress) {
    const slides = [];
    if (kind === 'pptx') {
      const presentation = await zipText(zip, 'ppt/presentation.xml', false);
      const relationships = await zipText(zip, 'ppt/_rels/presentation.xml.rels', false);
      if (presentation && relationships) {
        const rels = new Map(elements(xml(relationships), 'Relationship').filter(rel => attr(rel, 'TargetMode') !== 'External').map(rel => [attr(rel, 'Id'), resolvePath('ppt/presentation.xml', attr(rel, 'Target'))]));
        for (const slideId of elements(xml(presentation), 'sldId')) {
          const rel = Array.from(slideId.attributes).find(a => a.localName === 'id' && a.namespaceURI);
          if (rel && rels.get(rel.value)) slides.push({ path: rels.get(rel.value) });
        }
      }
      if (!slides.length) Object.keys(zip.files).filter(path => /^ppt\/slides\/slide\d+\.xml$/i.test(path)).sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1])).forEach(path => slides.push({ path }));
    } else {
      const content = xml(await zipText(zip, 'content.xml'));
      for (const page of elements(content, 'page')) slides.push({ node: page, name: attr(page, 'name') });
    }
    if (!slides.length) fail('No readable slides were found. Check that this is a valid presentation file.');
    if (slides.length > MAX_PAGES) fail('This presentation has more than 1,000 slides.');
    warn(warnings, 'This is a slide-text extract, not a visual reproduction. Graphics, photos, charts, animations, positioning, and speaker notes are omitted.');
    let totalText = 0;
    for (let i = 0; i < slides.length; i++) {
      if (i) renderer.newPage();
      renderer.heading('Slide ' + (i + 1) + (slides[i].name ? ' — ' + slides[i].name : ''), 1);
      const slide = slides[i].node || xml(await zipText(zip, slides[i].path));
      const paragraphs = kind === 'pptx' ? elements(slide, 'p').map(p => elements(p, 't').map(t => t.textContent).join('')) : elements(slide, '*').filter(node => node.localName === 'h' || node.localName === 'p').map(odText);
      const texts = paragraphs.filter(text => text.trim());
      for (const text of texts) renderer.paragraph(text);
      if (!texts.length) renderer.paragraph('(This slide has no extractable text.)', { style: 'italic' });
      totalText += texts.length;
      progress(35 + 55 * (i + 1) / slides.length, 'Extracting slide ' + (i + 1) + ' of ' + slides.length); await nextFrame();
    }
    if (!totalText) fail('No slide text was found. This mode extracts text only; export from the presentation’s original app to preserve graphical slides.');
  }

  function decodeQuotedPrintable(text, charset) {
    const source = text.replace(/=\r?\n/g, ''); const bytes = [];
    for (let i = 0; i < source.length; i++) { if (source[i] === '=' && /^[a-f0-9]{2}$/i.test(source.slice(i + 1, i + 3))) { bytes.push(parseInt(source.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(source.charCodeAt(i) & 255); }
    try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch (_) { return new TextDecoder().decode(new Uint8Array(bytes)); }
  }
  function decodeEncodedWords(value) {
    return value.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset, encoding, text) => {
      try {
        if (encoding.toLowerCase() === 'q') return decodeQuotedPrintable(text.replace(/_/g, ' '), charset);
        const binary = atob(text); return new TextDecoder(charset).decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
      } catch (_) { return text; }
    });
  }
  function parseEmail(source, warnings) {
    let partsRead = 0;
    const parse = (raw, depth) => {
      if (depth > 10 || ++partsRead > 200) fail('This email contains too many nested MIME parts.');
      const split = /\r?\n\r?\n/.exec(raw), head = split ? raw.slice(0, split.index) : raw, body = split ? raw.slice(split.index + split[0].length) : '';
      const headers = {};
      for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const colon = line.indexOf(':'); if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim(); }
      const type = headers['content-type'] || 'text/plain';
      if (/attachment/i.test(headers['content-disposition'] || '')) { warn(warnings, 'Email attachments are omitted; save and convert them separately.'); return { headers, plain: '', html: '' }; }
      if (/^multipart\//i.test(type)) {
        const match = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(type); if (!match) fail('This multipart email has no readable MIME boundary.');
        const boundary = match[1] || match[2]; const pieces = body.split('--' + boundary).slice(1).filter(piece => !piece.startsWith('--'));
        const children = pieces.map(piece => parse(piece.replace(/^\r?\n/, '').replace(/\r?\n$/, ''), depth + 1));
        return { headers, plain: children.map(c => c.plain).filter(Boolean).join('\n\n'), html: children.map(c => c.html).filter(Boolean).join('\n') };
      }
      const charsetMatch = /charset\s*=\s*["']?([^;\s"']+)/i.exec(type); const charset = charsetMatch ? charsetMatch[1] : 'utf-8';
      let decoded = body;
      if (/base64/i.test(headers['content-transfer-encoding'] || '')) {
        try { const binary = atob(body.replace(/\s/g, '')); decoded = new TextDecoder(charset).decode(Uint8Array.from(binary, c => c.charCodeAt(0))); } catch (_) { fail('An email MIME part could not be decoded.'); }
      } else if (/quoted-printable/i.test(headers['content-transfer-encoding'] || '')) decoded = decodeQuotedPrintable(body, charset);
      if (/^text\/html/i.test(type)) return { headers, plain: '', html: decoded };
      if (/^text\/plain/i.test(type)) return { headers, plain: decoded, html: '' };
      warn(warnings, 'Non-text email MIME parts are omitted.'); return { headers, plain: '', html: '' };
    };
    const result = parse(source, 0), blocks = [];
    for (const key of ['subject', 'from', 'to', 'cc', 'date']) if (result.headers[key]) blocks.push({ type: key === 'subject' ? 'heading' : 'paragraph', level: 1, text: (key === 'subject' ? '' : key[0].toUpperCase() + key.slice(1) + ': ') + decodeEncodedWords(result.headers[key]) });
    blocks.push({ type: 'rule' });
    if (result.plain.trim()) blocks.push({ type: 'paragraph', text: result.plain, preserve: true });
    else if (result.html.trim()) blocks.push(...htmlBlocks(result.html, warnings));
    else fail('This email contains no readable text body.');
    return blocks;
  }

  async function convert(file, format, settings, onProgress) {
    if (!(file instanceof Blob)) fail('Choose a local file to convert.');
    if (file.size > MAX_INPUT) fail('This file is larger than the 64 MB per-file limit. Split or reduce it and try again.');
    if (!format || !format.kind || format.kind === 'unsupported' || format.mode === 'unsupported') fail('This format needs its original desktop app. Open it there and export or print to PDF.');
    const progress = typeof onProgress === 'function' ? onProgress : function () {};
    const warnings = [];
    settings = Object.assign({ pageSize: 'a4', orientation: 'portrait', margin: 36, imageFit: 'contain', fontSize: 11, includeFileName: false }, settings || {});
    const name = file.name || 'Document';
    const kind = format.kind;
    progress(5, 'Reading ' + name); await nextFrame();
    try {
      if (kind === 'pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = await need('PDFLib').PDFDocument.load(bytes, { ignoreEncryption: false });
        if (!parsed.getPageCount()) fail('This PDF has no pages.');
        warn(warnings, 'Existing PDF pages are preserved. Page-size, margin, and image-fit settings do not alter them.');
        progress(100, 'PDF ready'); return { bytes, warnings };
      }
      const renderer = new Renderer(name, settings, warnings);
      progress(15, 'Preparing content');
      if (kind === 'image') {
        if (extension(name) === 'gif' || extension(name) === 'webp' || extension(name) === 'avif') warn(warnings, 'Animated images use their first decoded frame.');
        await renderer.image(file, { fillPage: true });
      } else if (kind === 'svg') {
        warn(warnings, 'SVG is rasterized at a high resolution. Scripts, external resources, and animation are omitted.');
        await renderer.image(sanitiseSVG(await readText(file, warnings)), { fillPage: true });
      } else if (kind === 'tiff') {
        const buffer = await file.arrayBuffer(), UTIF = need('UTIF'), frames = UTIF.decode(buffer);
        if (!frames.length) fail('This TIFF contains no readable image pages.');
        if (frames.length > MAX_PAGES) fail('This TIFF has more than 1,000 pages.');
        for (let i = 0; i < frames.length; i++) {
          const frame = frames[i], w = frame.t256 && frame.t256[0], h = frame.t257 && frame.t257[0];
          if (w && h && w * h > MAX_PIXELS) fail('A TIFF page exceeds 48 megapixels. Resize it before converting.');
          UTIF.decodeImage(buffer, frame);
          if (!frame.width || !frame.height) fail('A TIFF page has unreadable dimensions.');
          if (frame.width * frame.height > MAX_PIXELS) fail('A TIFF page exceeds 48 megapixels.');
          const pixels = UTIF.toRGBA8(frame), canvas = document.createElement('canvas'); canvas.width = frame.width; canvas.height = frame.height;
          canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), frame.width, frame.height), 0, 0);
          if (i) renderer.newPage(); await renderer.image(canvas, { fillPage: true }); canvas.width = canvas.height = 1;
          progress(30 + 60 * (i + 1) / frames.length, 'Converting TIFF page ' + (i + 1)); await nextFrame();
        }
      } else if (['text', 'json', 'rtf'].includes(kind)) {
        let text = textLimit(await readText(file, warnings));
        if (kind === 'json') { try { text = JSON.stringify(JSON.parse(text.replace(/^\uFEFF/, '')), null, 2); } catch (error) { fail('This JSON is not valid: ' + error.message); } }
        if (kind === 'rtf') { text = rtfText(text); warn(warnings, 'RTF text is extracted and reflowed. Embedded images, layout, and character styling are not reproduced.'); }
        const mono = kind !== 'rtf';
        renderer.paragraph(text || '(Empty file)', { family: mono ? 'mono' : 'sans', preserve: true, size: renderer.fontSize });
      } else if (kind === 'markdown' || kind === 'html') {
        const source = kind === 'html' ? await readText(file, warnings) : textLimit(await readText(file, warnings));
        const html = kind === 'markdown' ? need('marked').parse(source, { gfm: true, breaks: false }) : source;
        warn(warnings, 'Content is reflowed into readable pages. Original CSS, scripts, interactive elements, and remote assets are not reproduced.');
        const blocks = htmlBlocks(html, warnings);
        if (!blocks.length) fail('No readable text or embedded raster images were found.');
        await renderBlocks(renderer, blocks, warnings, null, progress);
      } else if (kind === 'docx') {
        const buffer = await file.arrayBuffer(); await openZip(buffer);
        const result = await need('mammoth').convertToHtml({ arrayBuffer: buffer }, { includeEmbeddedStyleMap: false, externalFileAccess: false });
        for (const message of result.messages || []) if (message.type === 'warning') warn(warnings, 'DOCX: ' + message.message);
        warn(warnings, 'Word content is reflowed with headings, lists, tables, and supported embedded images. Exact page layout, headers/footers, tracked changes, and complex typography may differ.');
        const blocks = htmlBlocks(result.value, warnings); if (!blocks.length) fail('No readable document content was found. The DOCX may contain only unsupported drawings.');
        await renderBlocks(renderer, blocks, warnings, null, progress);
      } else if (kind === 'csv' || kind === 'tsv') {
        let source = textLimit(await readText(file, warnings)), delimiter = kind === 'tsv' ? '\t' : ',';
        if (kind === 'csv' && !source.split(/\r?\n/, 1)[0].includes(',') && source.split(/\r?\n/, 1)[0].includes(';')) { delimiter = ';'; warn(warnings, 'Semicolon-separated CSV was detected automatically.'); }
        const rows = parseDelimited(source, delimiter); renderer.table(rows.length ? rows : [['(Empty file)']]);
        warn(warnings, 'Table column letters repeat on each page. The source’s first row is emphasized; every source row is retained.');
      } else if (kind === 'spreadsheet') {
        const XLSX = need('XLSX'), buffer = await file.arrayBuffer();
        if (new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength)).join(',') === '80,75') await openZip(buffer);
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, cellHTML: false, cellStyles: true });
        if (!workbook.SheetNames.length) fail('This workbook contains no readable sheets.');
        const visibleNames = workbook.SheetNames.filter((_, index) => !(workbook.Workbook && workbook.Workbook.Sheets && workbook.Workbook.Sheets[index] && workbook.Workbook.Sheets[index].Hidden));
        if (!visibleNames.length) fail('This workbook has no visible worksheets. Unhide a worksheet in its original app and try again.');
        if (visibleNames.length !== workbook.SheetNames.length) warn(warnings, 'Hidden worksheets were omitted.');
        let totalCells = 0;
        for (let i = 0; i < visibleNames.length; i++) {
          const sheetName = visibleNames[i], sheet = workbook.Sheets[sheetName];
          if (i) renderer.newPage(); renderer.heading(sheetName, 1);
          if (sheet['!ref']) {
            const range = XLSX.utils.decode_range(sheet['!ref']);
            totalCells += (range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1);
            if (totalCells > MAX_CELLS) fail('This workbook’s used ranges exceed 250,000 cells. Remove unused formatted ranges or export a smaller selection.');
          }
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: false, skipHidden: true });
          if (rows.length) renderer.table(rows); else renderer.paragraph('(Empty sheet)');
          progress(30 + 60 * (i + 1) / visibleNames.length, 'Converting sheet ' + (i + 1) + ' of ' + visibleNames.length); await nextFrame();
        }
        warn(warnings, 'Visible sheets are rendered as tables; hidden rows and columns are omitted. Formulas use saved values; macros, charts, merged-cell appearance, and original print layouts are not reproduced. Column letters repeat on each page.');
      } else if (kind === 'odt') {
        const zip = await openZip(await file.arrayBuffer()); const blocks = await openDocumentBlocks(zip, warnings);
        if (!blocks.length) fail('No readable OpenDocument content was found.');
        await renderBlocks(renderer, blocks, warnings, src => zipImage(zip, resolvePath('content.xml', src)), progress);
      } else if (kind === 'epub') await renderEpub(renderer, await openZip(await file.arrayBuffer()), warnings, progress);
      else if (kind === 'pptx' || kind === 'odp') await renderSlides(renderer, await openZip(await file.arrayBuffer()), kind, warnings, progress);
      else if (kind === 'email') {
        const blocks = parseEmail(textLimit(await readText(file, warnings)), warnings); await renderBlocks(renderer, blocks, warnings, null, progress);
      } else if (kind === 'notebook') {
        let notebook; try { notebook = JSON.parse(textLimit(await readText(file, warnings))); } catch (_) { fail('This notebook is not valid JSON.'); }
        if (!Array.isArray(notebook.cells)) fail('This is not a supported Jupyter notebook (nbformat 4).');
        const blocks = []; let codeIndex = 0;
        for (const cell of notebook.cells) {
          const source = Array.isArray(cell.source) ? cell.source.join('') : safeText(cell.source);
          if (cell.cell_type === 'markdown') blocks.push(...htmlBlocks(need('marked').parse(source, { gfm: true }), warnings));
          else { if (cell.cell_type === 'code') blocks.push({ type: 'heading', level: 3, text: 'Code cell ' + (++codeIndex) }); blocks.push({ type: 'code', text: source }); }
          for (const output of cell.outputs || []) {
            if (output.data && output.data['image/png']) blocks.push({ type: 'image', src: 'data:image/png;base64,' + (Array.isArray(output.data['image/png']) ? output.data['image/png'].join('') : output.data['image/png']) });
            else {
              const value = output.text || output.data && output.data['text/plain'] || output.traceback;
              if (value) blocks.push({ type: 'code', text: (Array.isArray(value) ? value.join('') : String(value)).replace(/\x1b\[[0-9;]*m/g, '') });
            }
          }
        }
        warn(warnings, 'Notebook cells and saved text/PNG outputs are rendered. Code is never executed; interactive widgets and other output formats are omitted.');
        if (!blocks.length) blocks.push({ type: 'paragraph', text: '(Empty notebook)' });
        await renderBlocks(renderer, blocks, warnings, null, progress);
      } else fail('There is no offline converter for this file type. Export it to a supported format from its original application.');
      progress(95, 'Writing PDF'); await nextFrame();
      const bytes = renderer.finish(); progress(100, 'PDF ready');
      return { bytes, warnings };
    } catch (error) {
      if (/encrypted|password/i.test(error.message || '')) fail('This file is encrypted or password-protected. Save an unlocked copy in its original app, then convert that copy.');
      if (/End of data reached|end of central directory|Corrupted zip|Invalid PDF|No PDF header|invalid signature/i.test(error.message || '')) fail('This file is damaged or its extension does not match its contents. Try opening and saving it in the original application.');
      throw error;
    }
  }

  global.FolioConvert = Object.freeze({ convert });
})(window);
