/* Folio — a private, local file-to-PDF workspace. No network calls. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var formats = window.FolioFormats || [];
  var catalog = window.FolioCatalog;
  var entries = [];
  var selected = new Set();
  var nextId = 1;
  var busy = false;
  var cancelRequested = false;
  var output = null;
  var outputRevision = 0;
  var toastTimer;
  var activeOption = -1;
  var filteredFormats = [];
  var deferredInstall = null;
  var MAX_FILE_BYTES = 64 * 1024 * 1024;
  var MAX_FILES = 200;
  var PREF_KEY = 'folio-preferences-v1';
  var modeLabels = { direct: 'Direct', reflow: 'Reflow', extract: 'Text only', unsupported: 'Desktop export' };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    var paths = {
      download: 'M10 2v11m-4-4 4 4 4-4M3 13v4h14v-4',
      preview: 'M1 10s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z M13 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
      retry: 'M16 7a7 7 0 1 0 1 7M16 2v5h-5',
      remove: 'm5 5 10 10M15 5 5 15'
    };
    var node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', '0 0 20 20');
    node.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[name] || paths.remove);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    node.appendChild(path);
    return node;
  }
  function actionButton(label, iconName, handler, className) {
    var button = el('button', 'icon-button ' + (className || ''));
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.appendChild(icon(iconName));
    button.disabled = busy;
    button.addEventListener('click', handler);
    return button;
  }
  function formatById(id) {
    return catalog && catalog.byId ? catalog.byId(id) : formats.find(function (f) { return f.id === id; });
  }
  function extension(filename) {
    return catalog && catalog.extension ? catalog.extension(filename) : (filename.split('.').pop() || '').toLowerCase();
  }
  function extensionsOf(format) {
    return (format.extensions || []).map(function (x) { return '.' + x.replace(/^\./, ''); }).join(', ');
  }
  function supported(format) { return format && format.mode !== 'unsupported'; }
  function humanSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function toast(message, tone) {
    clearTimeout(toastTimer);
    $('toast-region').replaceChildren(el('div', 'toast ' + (tone || ''), message));
    toastTimer = setTimeout(function () { $('toast-region').replaceChildren(); }, 6000);
  }
  function tick() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }
  function baseName(name) {
    var safe = String(name || 'converted').replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/g, '').trim();
    safe = safe.replace(/\.[^.]+$/, '');
    return (safe || 'converted').slice(0, 120);
  }
  function downloadName() {
    var name = String($('output-name').value || 'folio-converted')
      .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-')
      .replace(/\.(pdf|zip)$/i, '')
      .replace(/[. ]+$/g, '').trim();
    return (name || 'folio-converted').slice(0, 120);
  }
  function blobDownload(url, filename) {
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }
  function entryURL(entry) {
    if (!entry.url) entry.url = URL.createObjectURL(new Blob([entry.bytes], { type: 'application/pdf' }));
    return entry.url;
  }
  function clearEntryOutput(entry) {
    if (entry.url) URL.revokeObjectURL(entry.url);
    entry.url = null;
    entry.bytes = null;
    entry.warnings = [];
  }
  function invalidateBatch() {
    outputRevision++;
    if (output && output.url) URL.revokeObjectURL(output.url);
    output = null;
    $('download-batch').hidden = true;
  }
  function getOutputMode() { return document.querySelector('input[name="output"]:checked').value; }
  function getSettings() {
    return {
      pageSize: $('page-size').value,
      orientation: $('orientation').value,
      margin: Number($('margin').value),
      imageFit: $('image-fit').value,
      fontSize: Number($('font-size').value),
      includeFileName: $('include-filename').checked
    };
  }
  function savePreferences() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ selected: Array.from(selected), settings: getSettings(), output: getOutputMode() }));
    } catch (_) { /* Private mode and file:// may not allow persistent preferences. */ }
  }
  function restorePreferences() {
    try {
      var preferences = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      (preferences.selected || []).forEach(function (id) { if (formatById(id)) selected.add(id); });
      var settings = preferences.settings || {};
      var mapping = { pageSize: 'page-size', orientation: 'orientation', margin: 'margin', imageFit: 'image-fit', fontSize: 'font-size' };
      Object.keys(mapping).forEach(function (key) {
        if (settings[key] !== undefined) {
          var select = $(mapping[key]);
          var option = Array.from(select.options).find(function (o) { return o.value === String(settings[key]); });
          if (option) select.value = option.value;
        }
      });
      if (typeof settings.includeFileName === 'boolean') $('include-filename').checked = settings.includeFileName;
      if (preferences.output === 'merged') document.querySelector('input[name="output"][value="merged"]').checked = true;
    } catch (_) { /* Ignore corrupt or inaccessible preferences. */ }
  }

  function setTab(mode, focus) {
    var auto = mode === 'auto';
    $('auto-panel').hidden = !auto;
    $('type-panel').hidden = auto;
    ['auto', 'type'].forEach(function (tabName) {
      var current = tabName === mode;
      var tab = $(tabName + '-tab');
      tab.classList.toggle('active', current);
      tab.setAttribute('aria-selected', String(current));
      tab.tabIndex = current ? 0 : -1;
    });
    closeDropdown();
    if (focus) $(mode + '-tab').focus();
  }
  function modeBadge(format) { return el('span', 'mode-label mode-' + format.mode, modeLabels[format.mode] || 'Reflow'); }
  function openDropdown() {
    if (busy) return;
    $('format-dropdown').hidden = false;
    $('format-search').setAttribute('aria-expanded', 'true');
    $('format-toggle').setAttribute('aria-expanded', 'true');
    renderOptions();
  }
  function closeDropdown() {
    $('format-dropdown').hidden = true;
    $('format-search').setAttribute('aria-expanded', 'false');
    $('format-toggle').setAttribute('aria-expanded', 'false');
    $('format-search').removeAttribute('aria-activedescendant');
    activeOption = -1;
  }
  function renderOptions() {
    var query = $('format-search').value.trim().toLowerCase().replace(/^\./, '');
    filteredFormats = formats.filter(function (format) {
      return [format.label, format.category, extensionsOf(format), format.note || ''].join(' ').toLowerCase().includes(query);
    });
    if (activeOption >= filteredFormats.length) activeOption = filteredFormats.length - 1;
    var fragment = document.createDocumentFragment();
    filteredFormats.forEach(function (format, index) {
      var option = el('div', 'format-option' + (index === activeOption ? ' active' : ''));
      option.id = 'format-option-' + format.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(selected.has(format.id)));
      option.appendChild(el('span', 'option-check', selected.has(format.id) ? '✓' : ''));
      var copy = el('span', 'option-copy');
      copy.appendChild(el('strong', '', format.label));
      copy.appendChild(el('small', '', extensionsOf(format)));
      option.appendChild(copy);
      option.appendChild(modeBadge(format));
      option.addEventListener('mousedown', function (event) { event.preventDefault(); });
      option.addEventListener('click', function () { toggleFormat(format.id); $('format-search').focus(); });
      fragment.appendChild(option);
    });
    $('format-options').replaceChildren(fragment);
    $('format-empty').hidden = filteredFormats.length > 0;
    if (activeOption >= 0 && filteredFormats[activeOption]) {
      var optionId = 'format-option-' + filteredFormats[activeOption].id;
      $('format-search').setAttribute('aria-activedescendant', optionId);
      $(optionId).scrollIntoView({ block: 'nearest' });
    } else $('format-search').removeAttribute('aria-activedescendant');
  }
  function toggleFormat(id) {
    if (busy) return;
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    savePreferences();
    renderSelected();
    renderOptions();
  }
  function renderSelected() {
    var chips = document.createDocumentFragment();
    var cards = document.createDocumentFragment();
    selected.forEach(function (id) {
      var format = formatById(id);
      if (!format) return;
      var chip = el('span', 'format-chip', format.label);
      var remove = el('button', '', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Deselect ' + format.label);
      remove.disabled = busy;
      remove.addEventListener('click', function () { toggleFormat(id); });
      chip.appendChild(remove);
      chips.appendChild(chip);
      var card = el('div', 'type-upload-card');
      card.dataset.format = id;
      card.appendChild(el('strong', '', format.label));
      card.appendChild(el('small', '', extensionsOf(format)));
      var note = format.mode === 'unsupported' ? format.note : modeLabels[format.mode] + (format.mode === 'extract' ? ' · Original layout is not preserved' : ' · Drop files here');
      card.appendChild(el('p', 'type-note', note));
      var input = el('input');
      input.type = 'file';
      input.multiple = true;
      input.hidden = true;
      input.accept = extensionsOf(format);
      input.addEventListener('change', function () { addFiles(input.files, id); input.value = ''; });
      var add = el('button', 'type-add-button', supported(format) ? '+ Add files' : 'Requires desktop export');
      add.type = 'button';
      add.disabled = busy || !supported(format);
      add.addEventListener('click', function () { if (!busy) input.click(); });
      card.appendChild(input);
      card.appendChild(add);
      wireDropzone(card, id);
      cards.appendChild(card);
    });
    $('selected-chips').replaceChildren(chips);
    $('type-upload-cards').replaceChildren(cards);
    $('type-empty').hidden = selected.size > 0;
  }
  function wireDropzone(zone, targetFormat) {
    var counter = 0;
    zone.addEventListener('dragenter', function (event) { event.preventDefault(); if (busy) return; counter++; zone.classList.add('dragover'); });
    zone.addEventListener('dragover', function (event) { event.preventDefault(); event.dataTransfer.dropEffect = busy ? 'none' : 'copy'; });
    zone.addEventListener('dragleave', function () { counter = Math.max(0, counter - 1); if (!counter) zone.classList.remove('dragover'); });
    zone.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      counter = 0;
      zone.classList.remove('dragover');
      if (busy) { toast('Finish or stop the current batch before adding more files.'); return; }
      if (!event.dataTransfer.files.length) { toast('Drop files from your device. Folders and links are not supported.', 'warning'); return; }
      addFiles(event.dataTransfer.files, targetFormat);
    });
  }
  function addFiles(fileList, targetFormat) {
    if (busy) return;
    var added = 0, mismatched = 0, skipped = 0;
    Array.from(fileList || []).forEach(function (file) {
      if (entries.length >= MAX_FILES) { skipped++; return; }
      var format = catalog.detect(file);
      var error = '';
      if (file.size > MAX_FILE_BYTES) error = 'This file exceeds the 64 MiB local limit. Export a smaller file before converting.';
      if (!file.size) error = 'This file is empty. Add a file with content.';
      if (targetFormat && format.id !== targetFormat) mismatched++;
      entries.push({ id: nextId++, file: file, format: format, status: error ? 'error' : supported(format) ? 'ready' : 'unsupported', message: error || (!supported(format) ? format.note || 'This format cannot be converted in the browser. Export to PDF from its desktop app.' : ''), blocked: Boolean(error), warnings: [], bytes: null, url: null });
      added++;
    });
    if (!added) { toast(skipped ? 'The workspace holds up to ' + MAX_FILES + ' files. Clear some files before adding more.' : 'No files were added.', 'warning'); return; }
    invalidateBatch();
    $('result-banner').hidden = true;
    renderQueue();
    updateControls();
    var notice = added + (added === 1 ? ' file added.' : ' files added.');
    if (mismatched) notice += ' ' + mismatched + ' sorted into their detected file types.';
    if (skipped) notice += ' ' + skipped + ' skipped: the queue limit is ' + MAX_FILES + '.';
    toast(notice, skipped ? 'warning' : '');
  }

  function renderQueue() {
    $('file-count').textContent = String(entries.length);
    $('queue-empty').hidden = entries.length > 0;
    $('queue-summary').hidden = !entries.length;
    var completed = entries.filter(function (entry) { return entry.status === 'done'; }).length;
    var unsupportedCount = entries.filter(function (entry) { return !supported(entry.format); }).length;
    var totalSize = entries.reduce(function (total, entry) { return total + entry.file.size; }, 0);
    $('queue-summary').textContent = entries.length + (entries.length === 1 ? ' file' : ' files') + ' · ' + humanSize(totalSize) + (completed ? ' · ' + completed + ' converted' : '') + (unsupportedCount ? ' · ' + unsupportedCount + ' need desktop export' : '');
    var groups = new Map();
    entries.forEach(function (entry) {
      if (!groups.has(entry.format.id)) groups.set(entry.format.id, []);
      groups.get(entry.format.id).push(entry);
    });
    var fragment = document.createDocumentFragment();
    groups.forEach(function (group) {
      var section = el('section', 'queue-group');
      var heading = el('div', 'group-heading');
      heading.appendChild(el('span', '', group[0].format.label));
      heading.appendChild(el('span', 'group-count', String(group.length)));
      heading.appendChild(modeBadge(group[0].format));
      section.appendChild(heading);
      group.forEach(function (entry) { section.appendChild(renderFile(entry)); });
      fragment.appendChild(section);
    });
    $('queue-groups').replaceChildren(fragment);
    renderMergeOrder();
  }
  function renderFile(entry) {
    var row = el('div', 'file-row');
    row.dataset.id = entry.id;
    var ext = extension(entry.file.name);
    row.appendChild(el('span', 'file-icon', ext.length > 5 ? ext.slice(0, 5) : ext || 'FILE'));
    var copy = el('div', 'file-copy');
    var name = el('p', 'file-name', entry.file.name);
    name.title = entry.file.name;
    copy.appendChild(name);
    var meta = el('div', 'file-meta');
    meta.appendChild(el('span', '', humanSize(entry.file.size)));
    var labels = { ready: 'Ready', working: 'Converting…', done: 'Converted', error: 'Needs attention', unsupported: 'Unsupported' };
    meta.appendChild(el('span', 'file-status ' + entry.status, labels[entry.status]));
    if (entry.status === 'done') meta.appendChild(el('span', '', 'PDF · ' + humanSize(entry.bytes.byteLength)));
    copy.appendChild(meta);
    if (entry.message) copy.appendChild(el('p', 'file-message', entry.message));
    if (entry.warnings && entry.warnings.length) copy.appendChild(el('p', 'file-warning', entry.warnings.join(' ')));
    row.appendChild(copy);
    var actions = el('div', 'file-actions');
    if (entry.status === 'done') {
      actions.appendChild(actionButton('Preview ' + entry.file.name, 'preview', function () { previewEntry(entry); }));
      actions.appendChild(actionButton('Download PDF for ' + entry.file.name, 'download', function () { blobDownload(entryURL(entry), baseName(entry.file.name) + '.pdf'); }, 'row-download'));
    }
    if (entry.status === 'error' && !entry.blocked) actions.appendChild(actionButton('Retry ' + entry.file.name, 'retry', function () {
      entry.status = 'ready'; entry.message = ''; invalidateBatch(); renderQueue(); updateControls();
    }));
    actions.appendChild(actionButton('Remove ' + entry.file.name, 'remove', function () { removeEntry(entry.id); }, 'row-remove'));
    row.appendChild(actions);
    return row;
  }
  function renderMergeOrder() {
    var eligible = entries.filter(function (entry) { return supported(entry.format) && !entry.blocked; });
    $('merge-order').hidden = getOutputMode() !== 'merged' || eligible.length < 2;
    var fragment = document.createDocumentFragment();
    eligible.forEach(function (entry, index) {
      var row = el('li');
      row.appendChild(el('span', 'order-number', String(index + 1)));
      var name = el('span', 'order-filename', entry.file.name);
      name.title = entry.file.name;
      row.appendChild(name);
      var buttons = el('span', 'order-buttons');
      [-1, 1].forEach(function (direction) {
        var button = el('button', 'icon-button', direction === -1 ? '↑' : '↓');
        button.type = 'button';
        button.setAttribute('aria-label', 'Move ' + entry.file.name + (direction === -1 ? ' earlier' : ' later'));
        button.title = direction === -1 ? 'Move earlier' : 'Move later';
        button.disabled = busy || (direction === -1 ? index === 0 : index === eligible.length - 1);
        button.addEventListener('click', function () {
          var other = eligible[index + direction];
          var sourceIndex = entries.indexOf(entry), targetIndex = entries.indexOf(other);
          entries[sourceIndex] = other; entries[targetIndex] = entry;
          invalidateBatch();
          renderQueue();
          updateControls();
        });
        buttons.appendChild(button);
      });
      row.appendChild(buttons);
      fragment.appendChild(row);
    });
    $('merge-order-list').replaceChildren(fragment);
  }
  function removeEntry(id) {
    if (busy) return;
    var entry = entries.find(function (item) { return item.id === id; });
    if (!entry) return;
    clearEntryOutput(entry);
    entries = entries.filter(function (item) { return item.id !== id; });
    invalidateBatch();
    $('result-banner').hidden = true;
    renderQueue();
    updateControls();
  }
  function clearQueue() {
    if (busy) return;
    entries.forEach(clearEntryOutput);
    entries = [];
    invalidateBatch();
    $('result-banner').hidden = true;
    $('batch-progress').hidden = true;
    renderQueue();
    updateControls();
    toast('Workspace cleared.');
  }
  function previewEntry(entry) {
    $('preview-title').textContent = baseName(entry.file.name) + '.pdf';
    $('preview-frame').src = entryURL(entry);
    $('preview-dialog').showModal();
  }
  function eligiblePending() { return entries.filter(function (entry) { return supported(entry.format) && !entry.blocked && entry.status !== 'done'; }); }
  function updateControls() {
    var pending = eligiblePending();
    var done = entries.filter(function (entry) { return entry.status === 'done'; });
    $('convert-button').disabled = busy || (!pending.length && (!done.length || Boolean(output)));
    $('convert-button').querySelector('span').textContent = busy ? 'Working locally…' : pending.length ? 'Convert ' + pending.length + (pending.length === 1 ? ' file' : ' files') : done.length && !output ? 'Prepare download' : 'Convert to PDF';
    $('clear-button').disabled = busy || !entries.length;
    $('download-batch').hidden = !output;
    $('download-batch').disabled = busy;
    $('download-batch').querySelector('span').textContent = getOutputMode() === 'merged' ? 'Download merged PDF' : 'Download ZIP';
    $('action-note').textContent = busy ? 'Your files are being processed on this device.' : output ? (output.count + (output.count === 1 ? ' converted file' : ' converted files') + ' ready to download.') : pending.length ? 'Ready when you are. Your files stay here.' : done.length ? 'Prepare your download with the current file order.' : entries.length ? 'These files need attention before conversion.' : 'Add a few files to get started.';
    Array.from($('settings-form').elements).forEach(function (input) { input.disabled = busy; });
    $('format-search').disabled = busy;
    $('format-toggle').disabled = busy;
    $('mixed-input').disabled = busy;
    document.body.classList.toggle('busy', busy);
    $('main-dropzone').setAttribute('aria-disabled', String(busy));
  }
  function invalidateConversionSettings() {
    if (busy) return;
    var hadOutputs = entries.some(function (entry) { return entry.bytes; });
    entries.forEach(function (entry) {
      if (supported(entry.format) && !entry.blocked) {
        clearEntryOutput(entry);
        entry.status = 'ready';
        entry.message = '';
      }
    });
    invalidateBatch();
    savePreferences();
    $('result-banner').hidden = true;
    renderQueue();
    updateControls();
    if (hadOutputs) toast('Page settings changed. Convert again to apply them.');
  }
  function setProgress(percent, message, count) {
    $('batch-progress').hidden = false;
    $('progress-bar').value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (message) $('progress-label').textContent = message;
    if (count !== undefined) $('progress-count').textContent = count;
  }

  async function convertBatch() {
    if (busy) return;
    if (!window.FolioConvert || !window.PDFLib || !window.JSZip) { toast('A bundled conversion file is missing. Keep the entire app folder together and reload.', 'error'); return; }
    var pending = eligiblePending();
    if (!pending.length && !entries.some(function (entry) { return entry.status === 'done'; })) return;
    busy = true;
    cancelRequested = false;
    $('cancel-button').disabled = false;
    $('cancel-button').textContent = 'Stop after this file';
    $('result-banner').hidden = true;
    invalidateBatch();
    closeDropdown();
    updateControls();
    renderSelected();
    renderQueue();
    var settings = getSettings();
    var completedNow = 0;
    try {
      for (var i = 0; i < pending.length; i++) {
        if (cancelRequested) break;
        var entry = pending[i];
        entry.status = 'working';
        entry.message = '';
        renderQueue();
        setProgress((i / Math.max(1, pending.length)) * 90, 'Converting ' + entry.file.name, (i + 1) + ' / ' + pending.length);
        await tick();
        try {
          var result = await window.FolioConvert.convert(entry.file, entry.format, settings, function (percent, message) {
            var normalized = Math.max(0, Math.min(100, Number(percent) || 0));
            setProgress(((i + normalized / 100) / Math.max(1, pending.length)) * 90, message || 'Converting ' + entry.file.name);
          });
          if (!result || !result.bytes || !result.bytes.byteLength) throw new Error('No PDF pages were produced. Check the source file and try again.');
          entry.bytes = result.bytes instanceof Uint8Array ? result.bytes : new Uint8Array(result.bytes);
          entry.warnings = Array.isArray(result.warnings) ? result.warnings.map(String) : [];
          entry.status = 'done';
          completedNow++;
        } catch (error) {
          clearEntryOutput(entry);
          entry.status = 'error';
          entry.message = error && error.message ? error.message : 'Conversion failed. Check that the file matches its extension and is not password-protected.';
        }
        renderQueue();
        await tick();
      }
      if (entries.some(function (entry) { return entry.status === 'done'; })) {
        setProgress(92, getOutputMode() === 'merged' ? 'Combining PDF pages…' : 'Packing your PDFs…', '');
        $('cancel-button').disabled = true;
        await prepareOutput();
      }
      var totalDone = entries.filter(function (entry) { return entry.status === 'done'; }).length;
      var errors = entries.filter(function (entry) { return entry.status === 'error' || entry.status === 'unsupported'; }).length;
      var remaining = entries.filter(function (entry) { return entry.status === 'ready'; }).length;
      var message = cancelRequested ? 'Stopped after the current file. ' : '';
      message += totalDone ? totalDone + (totalDone === 1 ? ' PDF is' : ' PDFs are') + ' ready to download.' : 'No files were converted. Check the notes beside each file.';
      if (errors) message += ' ' + errors + (errors === 1 ? ' file needs' : ' files need') + ' attention and ' + (errors === 1 ? 'was' : 'were') + ' left out.';
      if (remaining) message += ' ' + remaining + (remaining === 1 ? ' file is' : ' files are') + ' still queued.';
      $('result-banner').textContent = message;
      $('result-banner').classList.toggle('warning', Boolean(errors || remaining || !totalDone));
      $('result-banner').hidden = false;
      setProgress(100, cancelRequested ? 'Stopped safely.' : 'All set.', '');
      if (totalDone && !cancelRequested) toast('Your PDFs are ready.');
    } catch (error) {
      var message = 'Could not prepare the batch download: ' + (error.message || 'unknown error') + '. Individual converted PDFs are still available beside each file.';
      $('result-banner').textContent = message;
      $('result-banner').classList.add('warning');
      $('result-banner').hidden = false;
      toast('Batch download could not be prepared. Individual PDFs are available.', 'warning');
    } finally {
      busy = false;
      entries.forEach(function (entry) { if (entry.status === 'working') entry.status = 'ready'; });
      $('batch-progress').hidden = true;
      renderSelected();
      renderQueue();
      updateControls();
    }
  }
  async function prepareOutput() {
    var done = entries.filter(function (entry) { return entry.status === 'done' && entry.bytes; });
    if (!done.length) return;
    var revision = outputRevision;
    var mode = getOutputMode();
    var blob;
    if (mode === 'merged') {
      var merged = await PDFLib.PDFDocument.create();
      for (var i = 0; i < done.length; i++) {
        var source = await PDFLib.PDFDocument.load(done[i].bytes, { updateMetadata: false });
        var pages = await merged.copyPages(source, source.getPageIndices());
        pages.forEach(function (page) { merged.addPage(page); });
        setProgress(92 + ((i + 1) / done.length) * 7, 'Combining PDF pages…', (i + 1) + ' / ' + done.length);
        await tick();
      }
      merged.setTitle(downloadName());
      merged.setCreator('Folio — local PDF converter');
      blob = new Blob([await merged.save()], { type: 'application/pdf' });
    } else {
      var zip = new JSZip();
      var filenames = new Set();
      var notes = ['Folio conversion notes', 'Files were converted locally in your browser.', '', 'INCLUDED'];
      done.forEach(function (entry) {
        var base = baseName(entry.file.name);
        var name = base + '.pdf';
        var suffix = 2;
        while (filenames.has(name.toLowerCase())) { name = base + ' (' + suffix++ + ').pdf'; }
        filenames.add(name.toLowerCase());
        zip.file(name, entry.bytes);
        notes.push(entry.file.name + ' → ' + name + ' [' + (modeLabels[entry.format.mode] || 'Reflow') + ']');
        entry.warnings.forEach(function (warning) { notes.push('  Note: ' + warning); });
      });
      var omitted = entries.filter(function (entry) { return entry.status !== 'done'; });
      if (omitted.length) {
        notes.push('', 'NOT INCLUDED');
        omitted.forEach(function (entry) { notes.push(entry.file.name + ': ' + (entry.message || 'Not yet converted.')); });
      }
      zip.file('_conversion-notes.txt', notes.join('\n'));
      blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } }, function (metadata) {
        setProgress(92 + metadata.percent * 0.07, 'Packing your PDFs…');
      });
    }
    if (revision !== outputRevision) return;
    output = { url: URL.createObjectURL(blob), blob: blob, mode: mode, count: done.length };
  }

  function renderSupport() {
    var fragment = document.createDocumentFragment();
    formats.forEach(function (format) {
      var row = el('tr');
      var name = el('td', '', format.label);
      name.appendChild(el('small', '', extensionsOf(format)));
      row.appendChild(name);
      var mode = el('td');
      mode.appendChild(modeBadge(format));
      row.appendChild(mode);
      row.appendChild(el('td', '', format.note || ''));
      fragment.appendChild(row);
    });
    $('support-table-body').replaceChildren(fragment);
    var extensions = new Set();
    formats.filter(supported).forEach(function (format) { (format.extensions || []).forEach(function (extension) { extensions.add(extension); }); });
    $('supported-count').textContent = extensions.size + ' file extensions';
  }
  function updateOffline(detail) {
    if (!detail) return;
    var ready = Boolean(detail.ready);
    var local = location.protocol === 'file:';
    $('offline-status').textContent = detail.message || (ready ? 'This app is saved on your device. You can come back without a connection.' : local ? 'You’re running the app from your own folder. Keep its files together.' : 'The app is preparing its offline copy.');
    $('offline-status-pill').textContent = local ? 'Offline folder ready' : ready ? 'Ready for offline use' : detail.state === 'error' ? 'Local processing' : 'Preparing offline';
    $('offline-status-pill').classList.toggle('ready', ready || local);
  }
  function showHelp() { closeDropdown(); $('help-dialog').showModal(); }

  if (!catalog || !formats.length) {
    $('offline-status').textContent = 'A required app file is missing. Keep all downloaded files together, then reload index.html.';
    $('action-note').textContent = 'The format catalog could not be loaded.';
    toast('The app could not start. Check that the entire folder was extracted.', 'error');
    return;
  }
  restorePreferences();
  renderSelected();
  renderSupport();
  renderQueue();
  updateControls();

  $('auto-tab').addEventListener('click', function () { setTab('auto'); });
  $('type-tab').addEventListener('click', function () { setTab('type'); });
  ['auto-tab', 'type-tab'].forEach(function (id) {
    $(id).addEventListener('keydown', function (event) {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        setTab(event.key === 'Home' ? 'auto' : event.key === 'End' ? 'type' : id === 'auto-tab' ? 'type' : 'auto', true);
      }
    });
  });
  $('main-dropzone').addEventListener('click', function () { if (!busy) $('mixed-input').click(); });
  $('main-dropzone').addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!busy) $('mixed-input').click(); } });
  $('mixed-input').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
  wireDropzone($('main-dropzone'));
  document.addEventListener('dragover', function (event) { event.preventDefault(); });
  document.addEventListener('drop', function (event) { event.preventDefault(); });
  $('format-search').addEventListener('focus', openDropdown);
  $('format-search').addEventListener('input', function () { activeOption = -1; openDropdown(); });
  $('format-toggle').addEventListener('click', function () { if ($('format-dropdown').hidden) { openDropdown(); $('format-search').focus(); } else closeDropdown(); });
  $('format-search').addEventListener('keydown', function (event) {
    if (event.key === 'Escape') { closeDropdown(); return; }
    if (event.key === 'Tab') { closeDropdown(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if ($('format-dropdown').hidden) openDropdown();
      if (!filteredFormats.length) return;
      activeOption = event.key === 'ArrowDown' ? Math.min(activeOption + 1, filteredFormats.length - 1) : Math.max(activeOption - 1, 0);
      renderOptions();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if ($('format-dropdown').hidden) openDropdown();
      else if (activeOption >= 0 && filteredFormats[activeOption]) toggleFormat(filteredFormats[activeOption].id);
      else if (filteredFormats.length === 1) toggleFormat(filteredFormats[0].id);
    }
  });
  document.addEventListener('click', function (event) { if (!$('format-picker').contains(event.target)) closeDropdown(); });
  document.querySelectorAll('[data-quick-format]').forEach(function (button) {
    button.addEventListener('click', function () {
      var ext = button.dataset.quickFormat;
      var format = formats.find(function (f) { return (f.extensions || []).some(function (e) { return e.replace(/^\./, '') === ext; }); });
      if (format && !selected.has(format.id)) toggleFormat(format.id);
    });
  });
  $('clear-button').addEventListener('click', clearQueue);
  $('convert-button').addEventListener('click', convertBatch);
  $('cancel-button').addEventListener('click', function () { cancelRequested = true; this.disabled = true; this.textContent = 'Stopping after the current file…'; });
  $('download-batch').addEventListener('click', function () { if (output) blobDownload(output.url, downloadName() + (output.mode === 'merged' ? '.pdf' : '.zip')); });
  ['page-size', 'orientation', 'margin', 'image-fit', 'font-size', 'include-filename'].forEach(function (id) { $(id).addEventListener('change', invalidateConversionSettings); });
  document.querySelectorAll('input[name="output"]').forEach(function (radio) {
    radio.addEventListener('change', function () { invalidateBatch(); savePreferences(); renderMergeOrder(); updateControls(); $('result-banner').hidden = true; });
  });
  $('settings-form').addEventListener('submit', function (event) { event.preventDefault(); });
  $('help-button').addEventListener('click', showHelp);
  $('formats-help-button').addEventListener('click', showHelp);
  $('close-help').addEventListener('click', function () { $('help-dialog').close(); });
  $('close-preview').addEventListener('click', function () { $('preview-dialog').close(); });
  $('preview-dialog').addEventListener('close', function () { $('preview-frame').removeAttribute('src'); });
  [$('help-dialog'), $('preview-dialog')].forEach(function (dialog) {
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog) return;
      var bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
  });
  window.addEventListener('folio-offline', function (event) { updateOffline(event.detail); });
  if (window.FolioOffline) {
    updateOffline(typeof FolioOffline.getStatus === 'function' ? FolioOffline.getStatus() : FolioOffline.state);
  } else updateOffline({ ready: location.protocol === 'file:', message: location.protocol === 'file:' ? 'You’re running the app from your own folder. Keep its files together.' : 'All conversions happen locally. Offline caching could not be initialized.', state: 'error' });
  window.addEventListener('beforeinstallprompt', function (event) { event.preventDefault(); deferredInstall = event; $('install-button').hidden = false; });
  $('install-button').addEventListener('click', async function () {
    if (!deferredInstall) return;
    await deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $('install-button').hidden = true;
  });
  window.addEventListener('appinstalled', function () { deferredInstall = null; $('install-button').hidden = true; toast('Folio is installed on your device.'); });
  window.addEventListener('beforeunload', function (event) {
    if (busy) { event.preventDefault(); event.returnValue = ''; }
  });
}());
