import { zipSync } from '../libs/fflate.mjs';
import { compressPdf, mergePdfs, splitPdf } from './pdf-operations.js';
import { renderToolPdfPage, withToolPdf } from './pdf-tool-render.js';
import { recordSuccessfulPdfResult } from './rating.js';

const MiB = 1024 * 1024;
const MAX_INPUT_BYTES = 100 * MiB;
const MAX_OUTPUT_BYTES = 250 * MiB;
const PDF = 'application/pdf';
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const POWERPOINT = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const TOOLS = {
  merge: {title:'Merge PDFs', action:'Merge PDFs', accept:'.pdf', done:'PDFs merged', help:'Combine PDFs in the order shown below.'},
  split: {title:'Split PDF', action:'Split PDF', accept:'.pdf', done:'PDF split', help:'Create smaller PDFs from a document. Multiple results download together in a ZIP.'},
  compress: {title:'Compress PDF', action:'Compress PDF', accept:'.pdf', done:'PDF compressed', help:'Reduce the file size and download a separate copy.'},
  pdfToWord: {title:'PDF to Word', action:'Convert to Word', accept:'.pdf', done:'PDF converted to Word', help:'Create an editable .docx or preserve each page as an image.'},
  wordToPdf: {title:'Word to PDF', action:'Convert to PDF', accept:'.docx', done:'Word document converted to PDF', help:'Convert a .docx with its text, tables and supported images. Complex layouts may change.'},
  pdfToPowerPoint: {title:'PDF to PowerPoint', action:'Convert to PowerPoint', accept:'.pdf', done:'PDF converted to PowerPoint', help:'Create a .pptx with one page image on each slide.'},
  powerPointToPdf: {title:'PowerPoint to PDF', action:'Convert to PDF', accept:'.pptx', done:'Presentation converted to PDF', help:'Convert a .pptx to PDF. Basic slide content is supported. Complex layouts and animations may differ.'},
};

const TOOL_ICON_PATHS = {
  merge:'M3 6h3l5 6m-8 6h3l5-6h10m-4-4 4 4-4 4',
  split:'M3 12h7l5-6h6m-4-4 4 4-4 4m-7 2 5 6h6m-4-4 4 4-4 4',
  compress:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m0-11 5 5m11-5-5 5m5 11-5-5m-11 5 5-5',
  pdfToWord:'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
  wordToPdf:'M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4',
  pdfToPowerPoint:'M3 4h18v13H3zM8 21l4-4 4 4M8 10h8m-8 3h4',
  powerPointToPdf:'M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4',
};

function toolIcon(path) {
  return `<svg class="pdf-tools-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

function outputName(name) {
  return name.replace(/\.[^.]+$/, '').replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-').trim().slice(0, 140) || 'document';
}

async function readSources(sources, checkActive) {
  const bytes = [];
  let total = 0;
  for (const source of sources) {
    checkActive();
    if (!source.read && total + source.size > MAX_INPUT_BYTES) throw new Error('Choose files totaling no more than 100 MB.');
    const data = source.read ? await source.read() : new Uint8Array(await source.arrayBuffer());
    total += data.byteLength;
    if (!data.byteLength) throw new Error(`${source.name} is empty.`);
    if (total > MAX_INPUT_BYTES) throw new Error('Choose files totaling no more than 100 MB.');
    bytes.push(data);
  }
  return bytes;
}

async function runTool(tool, inputs, {name, range, imageCompression, wordMode, onProgress}) {
  const source = inputs[0];
  const pdfResult = (bytes, suffix = '') => ({bytes, name:name + suffix + '.pdf', type:PDF});

  switch (tool) {
    case 'merge':
      return {bytes:await mergePdfs(inputs), name:'Merged PDFs.pdf', type:PDF};
    case 'split': {
      const parts = await splitPdf(source, range.trim() || null, {maxOutputBytes:MAX_OUTPUT_BYTES, onProgress});
      if (parts.length === 1) return pdfResult(parts[0], ' - split');
      const files = Object.fromEntries(parts.map((part, i) => [`${name} - part ${i + 1}.pdf`, part]));
      return {bytes:zipSync(files, {level:0}), name:name + ' - split.zip', type:'application/zip'};
    }
    case 'compress': {
      const bytes = imageCompression ? await withToolPdf(source, pdf => compressPdf(source, {
        renderPage:async index => {
          onProgress(index, pdf.numPages);
          return renderToolPdfPage(await pdf.getPage(index + 1), {scale:1.25, quality:.7});
        },
      })) : await compressPdf(source);
      return {...pdfResult(bytes, ' - compressed'), originalSize:source.byteLength};
    }
    case 'pdfToWord': {
      const {pdfToWord} = await import('./word-conversion.js');
      const bytes = await withToolPdf(source, pdf => pdfToWord(pdf, {mode:wordMode, renderPage:renderToolPdfPage, onProgress}));
      return {bytes, name:name + '.docx', type:WORD};
    }
    case 'wordToPdf': {
      const {wordToPdf} = await import('./word-conversion.js');
      return pdfResult(await wordToPdf(source, {onProgress}));
    }
    case 'pdfToPowerPoint': {
      const {pdfToPowerPoint} = await import('./powerpoint-conversion.js');
      const bytes = await withToolPdf(source, pdf => pdfToPowerPoint(pdf, {renderPage:renderToolPdfPage, onProgress}));
      return {bytes, name:name + '.pptx', type:POWERPOINT};
    }
    case 'powerPointToPdf': {
      const {powerPointToPdf} = await import('./powerpoint-conversion.js');
      return pdfResult(await powerPointToPdf(source, {onProgress}));
    }
  }
}

function formatSize(bytes) {
  return bytes < MiB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MiB).toFixed(1)} MB`;
}

export function openPdfTools(currentPdf) {
  if (document.querySelector('.pdf-tools[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'sidepdf-settings pdf-tools';
  dialog.setAttribute('aria-labelledby', 'pdf-tools-title');
  const buttons = keys => keys.map(key => `<button type="button" data-pdf-tool="${key}" aria-pressed="false">${toolIcon(TOOL_ICON_PATHS[key])}<span>${TOOLS[key].title}</span></button>`).join('');
  dialog.innerHTML = `
    <header class="settings-heading">
      <h2 id="pdf-tools-title">PDF tools</h2>
      <button type="button" class="settings-close" aria-label="Close PDF tools">×</button>
    </header>
    <div class="pdf-tools-content">
      <nav class="pdf-tools-menu" aria-label="PDF tools">
        <div role="group" aria-label="Organize PDFs">${buttons(['merge','split','compress'])}</div>
        <div role="group" aria-label="Convert files">${buttons(['pdfToWord','wordToPdf','pdfToPowerPoint','powerPointToPdf'])}</div>
      </nav>
      <form class="pdf-tools-form">
        <h3></h3>
        <p class="pdf-tools-help"></p>
        <div class="pdf-tools-input">
          <div class="pdf-tools-file-actions">
            <button type="button" class="pdf-tools-pick settings-ok">${toolIcon('M3 7v12h17l2-9H7l-2 9M3 7h6l2 3')}<span></span></button>
            <button type="button" class="pdf-tools-current settings-ok">Use opened PDF</button>
            <input type="file" hidden>
          </div>
          <ol class="pdf-tools-files" aria-label="Selected files" hidden></ol>
          <p class="pdf-tools-file-hint" hidden>Add at least two PDFs.</p>
        </div>
        <div class="pdf-tools-ranges" hidden>
          <label for="pdf-tool-groups">Page groups</label>
          <input id="pdf-tool-groups" type="text" maxlength="2500" placeholder="1-3, 5, 8-10" aria-describedby="pdf-tool-groups-help">
          <p id="pdf-tool-groups-help">Separate groups with commas. Leave blank to create one PDF per page.</p>
        </div>
        <div class="pdf-tools-compression" hidden>
          <label for="pdf-tool-compression">Compression</label>
          <select id="pdf-tool-compression">
            <option value="lossless">Preserve text and links</option>
            <option value="images">Image-based compression</option>
          </select>
          <p class="pdf-tools-compression-help" hidden>Renders pages as images. Text selection, links and form fields are lost.</p>
        </div>
        <div class="pdf-tools-word-output" hidden>
          <label for="pdf-tool-word-mode">Word output</label>
          <select id="pdf-tool-word-mode" aria-describedby="pdf-tool-word-help">
            <option value="editable">Editable text</option>
            <option value="appearance">Page images</option>
          </select>
          <p id="pdf-tool-word-help">Layout can change. Scanned pages are kept as images.</p>
        </div>
        <div class="pdf-tools-result">
          <p class="pdf-tools-status" role="status" aria-live="polite"></p>
          <div class="settings-actions pdf-tools-submit">
            <button type="submit" class="settings-ok"></button>
            <a class="pdf-tools-download" hidden>Download</a>
          </div>
        </div>
      </form>
    </div>
    <p class="pdf-tools-private">${toolIcon('M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5zM12 15v2')}<span>Files are processed in your browser and never uploaded.</span></p>`;

  const get = selector => dialog.querySelector(selector);
  const picker = get('input[type=file]');
  const fileList = get('.pdf-tools-files');
  const fileHint = get('.pdf-tools-file-hint');
  const form = get('form');
  const choose = get('.pdf-tools-pick');
  const useCurrent = get('.pdf-tools-current');
  const submit = get('button[type=submit]');
  const status = get('.pdf-tools-status');
  const download = get('.pdf-tools-download');
  const range = get('#pdf-tool-groups');
  const compression = get('#pdf-tool-compression');
  const wordMode = get('#pdf-tool-word-mode');
  const menu = [...dialog.querySelectorAll('[data-pdf-tool]')];
  let active = 'merge';
  let files = [];
  let running = false;
  let closed = false;
  let downloadUrl;

  function clearResult() {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = undefined;
    download.hidden = true;
    download.removeAttribute('href');
    download.onclick = null;
    submit.hidden = false;
    status.textContent = '';
    status.classList.remove('error', 'success');
  }

  function showError(message) {
    status.classList.add('error');
    status.textContent = message;
  }

  function paintFiles() {
    fileList.hidden = files.length === 0;
    fileHint.hidden = active !== 'merge' || files.length >= 2;
    fileList.replaceChildren();
    for (const [index, file] of files.entries()) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = file.name;
      name.title = file.name;
      const controls = document.createElement('div');
      const addAction = (label, icon, disabled, action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.title = label;
        button.setAttribute('aria-label', `${label} ${file.name}`);
        button.textContent = icon;
        button.disabled = running || disabled;
        button.onclick = () => {
          action();
          clearResult();
          paintFiles();
          const nextRow = fileList.children[files.indexOf(file)] ?? fileList.children[index] ?? fileList.lastElementChild;
          (nextRow?.querySelector(`button[title="${label}"]:not(:disabled)`) ?? nextRow?.querySelector('button:not(:disabled)') ?? choose).focus();
        };
        controls.append(button);
      };
      if (active === 'merge') {
        addAction('Move up', '↑', index === 0, () => {
          [files[index - 1], files[index]] = [files[index], files[index - 1]];
        });
        addAction('Move down', '↓', index === files.length - 1, () => {
          [files[index + 1], files[index]] = [files[index], files[index + 1]];
        });
      }
      addAction('Remove', '×', false, () => files.splice(index, 1));
      row.append(name, controls);
      fileList.append(row);
    }
    submit.disabled = running || files.length < (active === 'merge' ? 2 : 1);
  }

  function paintTool() {
    const tool = TOOLS[active];
    for (const button of menu) button.setAttribute('aria-pressed', String(button.dataset.pdfTool === active));
    get('h3').textContent = tool.title;
    get('.pdf-tools-help').textContent = tool.help;
    get('.pdf-tools-ranges').hidden = active !== 'split';
    get('.pdf-tools-compression').hidden = active !== 'compress';
    get('.pdf-tools-word-output').hidden = active !== 'pdfToWord';
    picker.accept = tool.accept;
    picker.multiple = active === 'merge';
    choose.querySelector('span').textContent = {'.pdf':picker.multiple ? 'Add PDFs' : 'Choose PDF', '.docx':'Choose Word file', '.pptx':'Choose PowerPoint file'}[tool.accept];
    useCurrent.hidden = !currentPdf || tool.accept !== '.pdf';
    submit.textContent = tool.action;
    paintFiles();
  }

  for (const button of menu) button.onclick = () => {
    if (running || active === button.dataset.pdfTool) return;
    active = button.dataset.pdfTool;
    const extension = TOOLS[active].accept;
    files = files.filter(file => file.name.toLowerCase().endsWith(extension));
    if (active !== 'merge') files = files.slice(0, 1);
    clearResult();
    paintTool();
    form.scrollTop = 0;
  };

  function addFiles(incoming) {
    if (running || !incoming.length) return;
    clearResult();
    if (incoming.some(file => !file.name.toLowerCase().endsWith(TOOLS[active].accept))) {
      showError(`Choose files in the ${TOOLS[active].accept} format.`);
      return;
    }
    const selected = active === 'merge' ? [...files, ...incoming] : incoming.slice(0, 1);
    if (selected.length > 50 || selected.reduce((sum, file) => sum + file.size, 0) > MAX_INPUT_BYTES) {
      showError('Choose up to 50 files totaling no more than 100 MB.');
      return;
    }
    files = selected;
    paintFiles();
  }

  choose.onclick = () => picker.click();
  useCurrent.onclick = () => { if (currentPdf && !files.includes(currentPdf)) addFiles([currentPdf]); };
  picker.onchange = () => { addFiles([...picker.files]); picker.value = ''; };
  range.oninput = clearResult;
  compression.onchange = () => {
    clearResult();
    get('.pdf-tools-compression-help').hidden = compression.value !== 'images';
  };
  wordMode.onchange = () => {
    clearResult();
    get('#pdf-tool-word-help').textContent = wordMode.value === 'editable'
      ? 'Layout can change. Scanned pages are kept as images.'
      : 'Each page keeps its appearance as an image in Word.';
  };

  function setRunning(value) {
    running = value;
    form.setAttribute('aria-busy', String(value));
    for (const control of [...menu, choose, useCurrent, range, compression, wordMode]) control.disabled = value;
    paintFiles();
  }

  function checkActive() {
    if (closed) throw new DOMException('The PDF tools were closed.', 'AbortError');
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (running || submit.disabled) return;
    clearResult();
    setRunning(true);
    status.textContent = 'Processing files…';
    try {
      const selected = files.slice();
      const inputs = await readSources(selected, checkActive);
      checkActive();
      const result = await runTool(active, inputs, {
        name:outputName(selected[0].name), range:range.value, imageCompression:compression.value === 'images', wordMode:wordMode.value,
        onProgress(done, total) {
          checkActive();
          if (total > 0) status.textContent = `Processing ${done} of ${total}…`;
        },
      });
      checkActive();
      if (result.bytes.byteLength > MAX_OUTPUT_BYTES) throw new Error('The result is too large. Try a smaller document.');
      const size = formatSize(result.bytes.byteLength);
      const done = TOOLS[active].done;
      const unchanged = result.originalSize === result.bytes.byteLength;
      const saved = unchanged ? 'PDF saved at its original size' : `${done} and saved${result.type === 'application/zip' ? ' as a ZIP' : ''}`;
      const url = URL.createObjectURL(new Blob([result.bytes], {type:result.type}));
      if (active === 'merge' || active === 'split') {
        const link = document.createElement('a');
        link.href = url;
        link.download = result.name;
        link.click();
        // Chrome's download UI owns completion after the generated file is handed off.
        void recordSuccessfulPdfResult(dialog);
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
        status.classList.add('success');
        status.textContent = `${saved} · ${size}`;
        return;
      }
      downloadUrl = url;
      download.href = downloadUrl;
      download.download = result.name;
      download.hidden = false;
      submit.hidden = true;
      status.textContent = unchanged ? 'This setting kept the original file size.' : `${done} · ${size}`;
      download.onclick = () => {
        status.classList.add('success');
        status.textContent = `${saved} · ${size}`;
      };
      download.focus();
    } catch (error) {
      if (!closed) showError(error.message || 'The files could not be processed.');
    } finally {
      if (!closed) setRunning(false);
    }
  };

  get('.settings-close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => { closed = true; clearResult(); dialog.remove(); }, {once:true});
  paintTool();
  document.body.append(dialog);
  dialog.showModal();
}
