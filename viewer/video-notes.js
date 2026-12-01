import '../video/notebooks.js';
import { createSampleNotebook, SAMPLE_NOTEBOOK } from './notebook-sample.js';
import { requireProjectPro } from './project-ui.js';
import { openNotebookManager } from './notebook-manager.js';
import { PDFDocument } from '../libs/pdf-lib.esm.min.js';
import {followVideoLink} from './video-navigation.js';

export function timestamp(seconds) {
  seconds = Math.max(0, Math.floor(seconds));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
export function sourceAt(url, seconds) {
  const source = new URL(url);
  if(!['http:','https:'].includes(source.protocol))throw Error('Invalid source video URL.');
  if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(source.hostname)) {
    const id=/(^|\.)youtu\.be$/.test(source.hostname)?source.pathname.split('/')[1]:source.pathname==='/watch'?source.searchParams.get('v'):/^\/(?:shorts|embed|live)\/([^/]+)/.exec(source.pathname)?.[1];
    if(!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error('This timestamp needs the video watch URL, not a YouTube channel.');
    source.searchParams.set('t', Math.floor(seconds) + 's');
  }
  else source.hash = 't=' + Math.floor(seconds);
  return source.href;
}

export function compactVideoCaptions(doc) {
  let changed=false;
  for(const [key,pd] of Object.entries(doc.pages)){
    const info=doc.videoSources?.[key];if(!info)continue;
    let url;try{url=sourceAt(info.url,info.time);}catch{continue;}
    pd.notes=(pd.notes||[]).filter(note=>{
      if(!note.id?.startsWith('caption-') || note.text!==timestamp(info.time)+' - '+url || ![note.x,note.y].every(Number.isFinite))return true;
      const id='timestamp-'+note.id.slice(8);
      pd.links??=[];
      if(!pd.links.some(link=>link.id===id))pd.links.push({id,url,label:timestamp(info.time),rect:[note.x,note.y-20,note.x+Math.min(note.w||120,120),note.y]});
      changed=true;return false;
    });
  }
  return changed;
}

export async function startVideoNotebook({ app, openPdf, insertBlankPage, refresh, save, isBusy, appendPdf }) {
  const id = new URL(location.href).searchParams.get('videoNotebook');
  if (id === 'sample') return startSampleNotebook({app,openPdf});
  if (!id || !/^[a-f0-9]{64}$/.test(id)) return null;
  const notebooks = globalThis.videoNotebooks;
  // The lock lasts for the editor's lifetime: a restored duplicate window cannot
  // apply the same capture twice or race draft writes.
  let release;
  const lifetime = new Promise(resolve => release = resolve);
  let ready;
  const started = new Promise(resolve => ready = resolve);
  const lockTask = navigator.locks.request('video-editor-' + id, { ifAvailable: true }, async lock => {
    if (!lock) { ready(false); return; }
    ready(true); await lifetime;
  });
  if (!await started) throw Error('This video notebook is already open in another editor window.');
  window.addEventListener('pagehide', release, { once:true });
  let record = await notebooks.get(id);
  if (!record) throw Error('Video notebook not found. Capture the video again to create it.');
  // Keep the capture template independent of saved PDF geometry: exported
  // margins become part of baseW and must not become the next page's size.
  if (!record.pageSize) {
    record = await notebooks.change(id, current => ({ ...current, pageSize: current.pageSize || { w: 720, h: 450 } }));
  }
  const pageSize = record.pageSize;
  if (!record.bytes) {
    const pdf = await PDFDocument.create();
    pdf.addPage([pageSize.w, pageSize.h]);
    const bytes = await pdf.save();
    record = await notebooks.change(id, current => ({ ...current, bytes: current.bytes || bytes }));
  }
  await openPdf(record.bytes.slice().buffer, record.title + '.pdf', record.fingerprint ? {fingerprint:record.fingerprint} : undefined);
  app.doc.videoCaptureIds ||= record.applied || [];
  app.doc.videoSources ||= record.sources || {};
  if(compactVideoCaptions(app.doc)){refresh();await save();}
  let busy = false;
  const strip = document.createElement('div');
  strip.className = 'video-notebook-bar';
  // This window owns one notebook. Open unrelated PDFs in a separate editor.
  document.getElementById('btn-open').disabled = true;
  document.getElementById('btn-open-empty').disabled = true;
  const name = document.createElement('input');
  name.value = record.title; name.maxLength = 180; name.setAttribute('aria-label', 'Video notebook name');
  const source = document.createElement('a');
  source.textContent = 'Open source video'; source.target = '_blank'; source.rel = 'noopener noreferrer';
  let defaultSource;try{defaultSource=sourceAt(record.url,0);}catch{}
  source.href = defaultSource || '#';
  source.hidden = !defaultSource;
  source.addEventListener('click',event=>followVideoLink(event,source.href));
  const state = document.createElement('span'); state.textContent = 'Video Notes · Pro';
  const addPdf = document.createElement('button'); addPdf.textContent = 'Add PDF pages';
  const addNotes = document.createElement('button'); addNotes.textContent = 'Add notes page';
  const pdfInput = document.createElement('input'); pdfInput.type='file'; pdfInput.accept='.pdf,application/pdf'; pdfInput.hidden=true;
  strip.append(name, source, addPdf, addNotes, pdfInput, state);
  addPdf.hidden=true; addNotes.hidden=true;
  addPdf.onclick=()=>pdfInput.click();
  pdfInput.addEventListener('change',async()=>{
    const file=pdfInput.files[0]; if(!file || busy || isBusy())return;
    busy=true;addPdf.disabled=true;addNotes.disabled=true;
    try {
      const bytes=await appendPdf(file);
      if(bytes) {
        await notebooks.change(id,old=>({...old,bytes:bytes.slice(),fingerprint:app.fingerprint,applied:[...app.doc.videoCaptureIds],sources:app.doc.videoSources}));
        state.textContent='Added PDF pages from '+file.name;
      }
    } catch(err){state.textContent='Could not add PDF: '+err.message;}
    finally{busy=false;addPdf.disabled=false;addNotes.disabled=false;pdfInput.value='';}
  });
  addNotes.onclick=async()=>{
    if(busy || isBusy() || !await requireProjectPro('Shared notebooks'))return;
    busy=true;
    try{insertBlankPage(app.pages.length,undefined,pageSize);await save();state.textContent='Blank notes page added';}
    catch(err){state.textContent=err.message;}
    finally{busy=false;}
  };
  document.getElementById('toolbar').after(strip);
  name.addEventListener('change', async () => {
    const title = name.value.trim().replace(/[/\\:*?"<>|]/g, '-') || 'Video notes';
    name.value = title;
    try {
      await notebooks.change(id, old => ({ ...old, title }));
      app.fileName = title + '.pdf'; document.title = app.fileName;
      // A rename selects a new filename next Save rather than overwriting the old destination.
      app.fileHandle = null; delete app.doc.fileHandle; await save();
    } catch (err) { state.textContent = 'Rename failed: ' + err.message; }
  });
  async function drain() {
    if (busy || isBusy() || document.activeElement?.isContentEditable || name === document.activeElement) return;
    busy = true;
    try {
      try {
        const access=await globalThis.chrome?.runtime?.sendMessage({type:'video-settings-get'});
        addPdf.hidden=!access?.features?.sharedNotebooks;
        addNotes.hidden=!access?.features?.sharedNotebooks;
      } catch { addPdf.hidden=true; addNotes.hidden=true; }
      record = await notebooks.get(id);
      for (const capture of record.captures || []) {
        if (app.doc.videoCaptureIds.includes(capture.id)) continue;
        if (isBusy() || document.activeElement?.isContentEditable) break;
        const first = app.pageData('1');
        const firstEmpty = !record.imported && ['images','notes','strokes','arrows','boxes','highlights','links'].every(field=>!first[field]?.length) && app.pages.length === 1;
        const key = app.doc.videoCaptureIds.length === 0 && firstEmpty ? '1' : 'b' + insertBlankPage(app.pages.length, undefined, pageSize).id;
        const pd = app.pageData(key);
        const sourceUrl=capture.url || record.url;
        let timestampUrl;try{timestampUrl=sourceAt(sourceUrl,capture.time);}catch{ /* Older captures may contain only a channel URL. Never make it a video link. */ }
        // Keep the page at its original width. Users add margins with +.
        const w = Math.min(672, 350 * capture.w / capture.h), h = w * capture.h / capture.w;
        const image = { id: 'video-' + capture.id, cx: 360, cy: 248, w, h };
        await app.saveVideoImage(image.id, capture.blob);
        pd.images.push(image);
        if(timestampUrl){
          (pd.links??=[]).push({id:'timestamp-'+capture.id,rect:[24,24,144,44],label:timestamp(capture.time),url:timestampUrl});
          app.doc.videoSources[key] = { url:sourceUrl, time:capture.time };
        }else pd.notes.push({id:'caption-'+capture.id,x:24,y:42,w:120,size:11,color:'#475569',text:timestamp(capture.time)});
        app.doc.videoCaptureIds.push(capture.id);
        refresh();
        await save();
        state.textContent = 'Capture added · ' + timestamp(capture.time);
      }
      const current = app.pages.find(p => p.num === app.currentPageNum);
      const info = current && app.doc.videoSources[current.key];
      let currentSource;try{currentSource=info?sourceAt(info.url,info.time):defaultSource;}catch{}
      source.href = currentSource || '#';source.hidden = !currentSource;
    } catch (err) { state.textContent = 'Notebook needs attention: ' + err.message; console.error(err); }
    finally { busy = false; }
  }
  await drain();
  const timer = setInterval(drain, 2000);
  window.addEventListener('pagehide', () => { clearInterval(timer); release(); }, { once:true });
  lockTask.catch(console.error);
  return {
    async checkpoint(bytes) {
      // Flattening changes the fingerprint and stable page keys. Keep capture
      // ownership so reopening never inserts already-exported screenshots again.
      const sources = {};
      app.pages.forEach((page, index) => { if (app.doc.videoSources[page.key]) sources[String(index + 1)] = app.doc.videoSources[page.key]; });
      const applied = [...app.doc.videoCaptureIds];
      await notebooks.change(id, old => ({ ...old, bytes: bytes.slice(), fingerprint:undefined, applied, sources }));
      return { applied, sources };
    },
    busy: () => busy,
  };
}

// A sandboxed notebook uses the normal editor, with memory-only draft storage.
// Its bundled contents are rebuilt on every open and never become a capture destination.
async function startSampleNotebook({app,openPdf}) {
  const sample=await createSampleNotebook();
  app.sampleNotebook=true;
  await openPdf(sample.bytes.slice().buffer,SAMPLE_NOTEBOOK.title+'.pdf',{
    doc:sample.doc,images:sample.images,fingerprint:'sample-'+crypto.randomUUID(),
  });
  document.getElementById('btn-open').disabled=true;
  document.getElementById('btn-open-empty').disabled=true;
  const strip=document.createElement('div');strip.className='video-notebook-bar sample-notebook-bar';
  const label=document.createElement('strong');label.textContent='Example notebook';
  const hint=document.createElement('span');hint.textContent='Try editing the notes. This sample resets when reopened.';
  const create=document.createElement('button');create.className='sample-create';create.textContent='Create a notebook like this';
  create.title='Organize videos, PDF pages and your own notes in a Notebook library with Pro';
  create.onclick=async()=>{if(await requireProjectPro('Shared notebooks'))await openNotebookManager();};
  const library=document.createElement('button');library.textContent='Notebook library';library.onclick=openNotebookManager;
  strip.append(label,hint,create,library);document.getElementById('toolbar').after(strip);
  return {sample:true,busy:()=>false};
}
