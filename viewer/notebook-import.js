import { PDFDocument } from '../libs/pdf-lib.esm.min.js';
import { decodeProject } from './project-file.js';
import * as draftStore from './store.js';
import '../video/notebooks.js';

/** Import a portable project into its own library/draft namespace. */
export async function importNotebookProject(file, {
  notebooks = globalThis.videoNotebooks,
  store = draftStore,
  access = () => chrome.runtime.sendMessage({type:'video-settings-get'}),
} = {}) {
  const requireAccess = async () => {
    const state = await access();
    if (!state?.features?.sharedNotebooks) throw Error('Importing notebooks requires Notebook library to be enabled.');
    return state;
  };
  await requireAccess();
  if (!/\.sidepdf$/i.test(file?.name || '')) throw Error('Choose a .sidepdf notebook to import.');
  const project = await decodeProject(file);
  // Validate the actual PDF before publishing a library item that cannot open.
  const pdf = await PDFDocument.load(project.pdf);
  const count = pdf.getPageCount();
  if (!count) throw Error('This notebook has no PDF pages.');
  const inserts = project.doc.inserts || [];
  const removed = new Set(project.doc.removedPages || []);
  if (inserts.some(page => page.after > count) || [...removed].some(page => page > count) || count - removed.size + inserts.length < 1 ||
      Object.keys(project.doc.pages).some(key => /^\d+$/.test(key) && Number(key) > count)) throw Error('Notebook pages do not match its source PDF.');
  const page = pdf.getPage(0);
  const pageSize = {w:page.getWidth(), h:page.getHeight()};
  if (![pageSize.w, pageSize.h].every(value => Number.isFinite(value) && value > 0)) throw Error('Invalid notebook page size.');
  const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('');
  const fingerprint = 'notebook-' + id;
  const title = file.name.replace(/\.sidepdf$/i,'').replace(/[/\\:*?"<>|]/g,'-').trim().slice(0,180) || 'Imported notebook';
  const doc = {...project.doc, fingerprint};
  if (doc.videoCaptureIds !== undefined && (!Array.isArray(doc.videoCaptureIds) || doc.videoCaptureIds.some(id => typeof id !== 'string')) ||
      doc.videoSources !== undefined && (!doc.videoSources || typeof doc.videoSources !== 'object' || Array.isArray(doc.videoSources))) throw Error('Invalid notebook video metadata.');
  const record = {id,title,url:'',bytes:project.pdf,captures:[],pageSize:{w:720,h:450},fingerprint,
    applied:Array.isArray(doc.videoCaptureIds) ? doc.videoCaptureIds : [],
    sources:doc.videoSources || {}, imported:true};
  // Parsing large files can take time; recheck the current licence before writes.
  const state = await requireAccess();
  await store.saveImportedDocument(doc, project.images);
  try {
    await notebooks.change(id, previous => {
      if (previous) throw Error('Notebook identity already exists. Please import again.');
      return record;
    }, {freeCreation:!state.pro});
  } catch (error) {
    await store.removeImportedDocument(fingerprint, project.images.keys()).catch(() => {});
    throw error;
  }
  return record;
}

export function pageSelection(text, count) {
  if (!text.trim() || text.trim().toLowerCase() === 'all') return Array.from({length:count},(_,i)=>i);
  const pages = new Set();
  for (const item of text.split(',')) {
    const match = item.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw Error('Use page numbers such as 1, 3-5 or all.');
    const a=Number(match[1]), b=Number(match[2] || match[1]);
    if (a<1 || b<a || b>count) throw Error('Page range is outside this PDF.');
    for(let n=a;n<=b;n++) pages.add(n-1);
  }
  return [...pages].sort((a,b)=>a-b);
}

export async function appendSourcePdf({file,app,openPdf,store,commit,refresh,save}) {
  const imported=await PDFDocument.load(await file.arrayBuffer());
  const text=prompt(`Pages to add from ${file.name} (${imported.getPageCount()} pages). Enter all, or a range such as 1, 3-5.`, 'all');
  if (text===null) return false;
  const selected=pageSelection(text,imported.getPageCount());
  commit();
  const doc=structuredClone(app.doc);
  const current=await PDFDocument.load(app.originalBytes);
  const originalCount=current.getPageCount();
  for(const page of await current.copyPages(imported,selected)) current.addPage(page);
  const bytes=await current.save();
  const imageIds=new Set(Object.values(doc.pages).flatMap(p=>(p.images || []).map(i=>i.id)));
  const images=[];
  for(const id of imageIds) {
    const blob=await store.getImageBlob(app.fingerprint,id);
    if(!blob) throw Error('A notebook image is missing. Import was stopped.');
    images.push([id,blob]);
  }
  const handle=app.fileHandle, projectHandle=app.projectHandle;
  await openPdf(bytes.buffer,app.fileName,{doc,images:new Map(images),
    ...(app.fingerprint?.startsWith('notebook-') ? {fingerprint:app.fingerprint} : {})});
  app.doc={...doc,fingerprint:app.fingerprint}; app.fileHandle=handle; app.projectHandle=projectHandle;
  app.doc.sourcePages ||= {};
  selected.forEach((page,index)=>{app.doc.sourcePages[String(originalCount+index+1)]={name:file.name,page:page+1};});
  refresh(); await save();
  return bytes;
}
