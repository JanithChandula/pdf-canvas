async function frameDataUrl(canvas) {
  const blob=await canvas.convertToBlob({type:'image/png'});
  // A capture is normally far smaller than this. Avoid trying to send an
  // enormous data URL through extension messaging just to copy it.
  if (blob.size > 16 * 1024 * 1024) throw Error('This frame is too large to copy to the clipboard.');
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:image/png;base64,'+btoa(binary);
}
async function captureVideoBitmap(message, sender) {
    const [tab] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    if (tab?.id !== sender.tab.id) throw Error('Keep the video tab active while capturing.');
    const { rect, viewport, time } = message;
    if (![rect?.x, rect?.y, rect?.w, rect?.h, viewport?.w, viewport?.h, time].every(Number.isFinite) ||
        rect.w < 20 || rect.h < 20 || rect.x < 0 || rect.y < 0 ||
        rect.x + rect.w > viewport.w + 1 || rect.y + rect.h > viewport.h + 1) throw Error('Keep the whole video visible and try again.');
    const direct = typeof message.frame === 'string' && message.frame.startsWith('data:image/png;base64,');
    if (direct && message.frame.length > 24 * 1024 * 1024) throw Error('Video frame is too large.');
    const shot = direct ? message.frame : await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
    const [stillActive] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    if (stillActive?.id !== sender.tab.id) throw Error('The active tab changed; capture discarded.');
    const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
    const sx = bitmap.width / viewport.w, sy = bitmap.height / viewport.h;
    const inset = direct ? 0 : 1;
    const x = direct ? 0 : (rect.x + inset) * sx;
    const y = direct ? 0 : (rect.y + inset) * sy;
    const cropW = direct ? bitmap.width : (rect.w - inset * 2) * sx;
    const cropH = direct ? bitmap.height : (rect.h - inset * 2) * sy;
    const scale = Math.min(1, 1920 / cropW);
    const canvas = new OffscreenCanvas(Math.round(cropW * scale), Math.round(cropH * scale));
    canvas.getContext('2d').drawImage(bitmap, x, y, cropW, cropH, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
}
// Dependencies are loaded eagerly by the root background.js.
async function videoIdentity(sender, mediaValue, sourceUrl) {
  const original=new URL(sender.url),source = new URL(sourceUrl || sender.url);
  const youtube = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(original.hostname);
  const video=youtube && sidePDFVideoLinks.youtubeWatchUrl(source.href);
  if(youtube && !video)throw Error('Could not identify this YouTube video. Open the video on its watch page and try again.');
  if(!youtube && source.origin!==original.origin)throw Error('Video source must belong to the current website.');
  source.hash = '';
  const url = video || source.href;
  const media = typeof mediaValue === 'string' && /^https?:/.test(mediaValue) ? mediaValue : '';
  const identity = video ? url : url + '\n' + media;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  const id = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
  return {id,url};
}
let captureQueue = Promise.resolve();
let navigationQueue=Promise.resolve();
async function openSourceVideo(value,sender) {
  const target=sidePDFVideoLinks.target(value,{allowUntimed:true});
  if(!target)throw Error('Invalid video link.');
  const tabs=await chrome.tabs.query({});
  const matches=tabs.filter(tab=>sidePDFVideoLinks.target(tab.pendingUrl || tab.url,{allowUntimed:true})?.identity===target.identity);
  if(!matches.length && target.identity.startsWith('youtube:')){
    // A channel's featured player has a watch URL even though the tab's
    // address is a channel. Ask that player's content script for its ID.
    const candidates=tabs.filter(tab=>/^https?:\/\/(?:[^/]+\.)?youtube(?:-nocookie)?\.com\//i.test(tab.pendingUrl || tab.url || ''));
    await Promise.all(candidates.map(async tab=>{
      try{const source=await chrome.tabs.sendMessage(tab.id,{type:'sidepdf-video-source'});if(source?.ok && sidePDFVideoLinks.target(source.url)?.identity===target.identity)matches.push(tab);}catch{}
    }));
  }
  const existing=matches.find(tab=>tab.windowId===sender.tab?.windowId) || matches.find(tab=>tab.active) || matches[0];
  if(existing){
    let seeked=target.time===null;
    if(!seeked)try{seeked=!!(await chrome.tabs.sendMessage(existing.id,{type:'sidepdf-seek-video',url:target.url})).ok;}catch{}
    await chrome.tabs.update(existing.id,{active:true,...(!seeked?{url:target.url}:{})});
    // A hash-only navigation does not inject content scripts into an old tab.
    if(!seeked && (existing.pendingUrl || existing.url || '').split('#')[0]===target.url.split('#')[0])await chrome.tabs.reload(existing.id);
    if(existing.windowId!==undefined)try{await chrome.windows.update(existing.windowId,{focused:true});}catch{ /* The tab is already active; a focus restriction must not create a duplicate. */ }
    return {ok:true,reused:true,tabId:existing.id};
  }
  const tab=await chrome.tabs.create({url:target.url,active:true,...(sender.tab?.windowId!==undefined?{windowId:sender.tab.windowId}:{})});
  return {ok:true,reused:false,tabId:tab?.id};
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if(message?.type==='video-open-source'){
    if(!['viewer/viewer.html','viewer/slide-review.html'].some(path=>sender.url?.split('?')[0]===chrome.runtime.getURL(path))){respond({ok:false});return;}
    navigationQueue=navigationQueue.catch(()=>{}).then(()=>openSourceVideo(message.url,sender));
    navigationQueue.then(respond,error=>respond({ok:false,error:error.message}));return true;
  }
  if (['video-settings-get', 'video-settings-set', 'video-testing-set'].includes(message?.type)) {
    const editor = sender.url?.split('?')[0] === chrome.runtime.getURL('viewer/viewer.html');
    const review = sender.url?.split('?')[0] === chrome.runtime.getURL('viewer/slide-review.html');
    const page = sender.tab && sender.frameId === 0 && /^https?:/.test(sender.url || '');
    if (!editor && !page && !review || message.type !== 'video-settings-get' && !editor) {
      respond({ ok:false }); return;
    }
    (message.type === 'video-testing-set' ? sidePDFPro.setTesting(message.enabled) : message.type === 'video-settings-set' ? sidePDFPro.setEnabled(message.enabled, message.feature) : sidePDFPro.state())
      .then(state => respond({ok:true, ...state})).catch(() => respond({ok:false, enabled:false, pro:false}));
    return true;
  }
  if (message?.type === 'notebook-library-visibility') {
    const editor = sender.id === chrome.runtime.id && sender.frameId === 0 &&
      sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('viewer/viewer.html');
    if (!editor || typeof message.id !== 'string' || !/^[a-f0-9]{64}$/.test(message.id) ||
        typeof message.hidden !== 'boolean') {
      respond({ok:false});
      return;
    }
    videoNotebooks.change(message.id, record => {
      if (!record) throw Error('Notebook not found.');
      return {...record, hiddenFromLibrary:message.hidden};
    }).then(() => respond({ok:true}), error => respond({ok:false,error:error.message}));
    return true;
  }
  if (['notebook-list','notebook-select','notebook-create'].includes(message?.type)) {
    const editor = sender.url?.split('?')[0] === chrome.runtime.getURL('viewer/viewer.html');
    const page = sender.tab && sender.frameId === 0 && /^https?:/.test(sender.url || '');
    if (!editor && !page) { respond({ok:false}); return; }
    (async () => {
      const access = message.type !== 'notebook-list' && await sidePDFPro.state();
      const video = message.forVideo && page ? await videoIdentity(sender,message.media,message.sourceUrl) : null;
      if (access && (!access.features?.sharedNotebooks || (!editor && (!access.enabled || (!video && !access.pro))))) {
        throw Error('Enable Video Notes and Notebook library in Settings.');
      }
      let selectedId;
      if (message.type === 'notebook-create') {
        const title = String(message.title || '').trim().slice(0,180);
        if (!title) throw Error('Enter a notebook name.');
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        const id = Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        await videoNotebooks.change(id, () => ({id,title,url:'',videoNotebook:!!video,captures:[],pageSize:{w:720,h:450},fingerprint:'notebook-'+id}), {freeCreation:!access.pro});
        selectedId=id;
        if (!video) await videoNotebooks.change('capture-destination', () => ({id:'capture-destination',notebookId:id}));
      } else if (message.type === 'notebook-select') {
        const id = message.id || null;
        if (id && (!/^[a-f0-9]{64}$/.test(id) || !await videoNotebooks.get(id))) throw Error('Notebook not found.');
        selectedId=id;
        if (!video) await videoNotebooks.change('capture-destination', () => ({id:'capture-destination',notebookId:id}));
      }
      if (video && message.type !== 'notebook-list') {
        await videoNotebooks.change('video-choice-' + video.id, () => ({id:'video-choice-' + video.id, notebookId:selectedId || null, chosen:true}));
      }
      const selected = await videoNotebooks.get(video ? 'video-choice-' + video.id : 'capture-destination');
      const valid = !selected?.notebookId || !!await videoNotebooks.get(selected.notebookId);
      respond({ok:true,items:await videoNotebooks.list(),selected:selectedId ?? (valid ? selected?.notebookId || '' : ''),needsChoice:!!video && (!selected?.chosen || !valid)});
    })().catch(err => respond({ok:false,error:err.message,code:err.code}));
    return true;
  }
  if (message?.type === 'notebook-sample-open') {
    const editor=sender.url?.split('?')[0]===chrome.runtime.getURL('viewer/viewer.html');
    const page=sender.tab && sender.frameId===0 && /^https?:/.test(sender.url || '');
    if(!editor && !page){respond({ok:false});return;}
    (async()=>{
      const url=chrome.runtime.getURL('viewer/viewer.html')+'?videoNotebook=sample';
      const tabs=await chrome.tabs.query({url:chrome.runtime.getURL('viewer/viewer.html')+'*'});
      const existing=tabs.find(tab=>tab.url?.split('#')[0]===url);
      if(existing){await chrome.tabs.update(existing.id,{active:true});await chrome.windows.update(existing.windowId,{focused:true});}
      else await chrome.tabs.create({url,active:true,...(sender.tab ? {windowId:sender.tab.windowId} : {})});
      respond({ok:true});
    })().catch(err=>respond({ok:false,error:err.message}));
    return true;
  }
  if (message?.type === 'video-notebook-open') {
    if (!sender.tab || sender.frameId !== 0 || !/^https?:/.test(sender.url || '') ||
        !/^[a-f0-9]{64}$/.test(message.id || '')) { respond({ ok: false }); return; }
    (async () => {
      if (!await videoNotebooks.get(message.id)) throw Error('Notebook not found.');
      const url = chrome.runtime.getURL('viewer/viewer.html') + '?videoNotebook=' + message.id;
      const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL('viewer/viewer.html') + '*' });
      const existing = tabs.find(tab => tab.url === url);
      if (existing) {
        if (message.focusExisting !== false) {
          await chrome.tabs.update(existing.id, { active: true });
          await chrome.windows.update(existing.windowId, { focused: true });
        }
      } else await chrome.tabs.create({ url, windowId: sender.tab.windowId, active: true });
      respond({ ok: true });
    })().catch(err => respond({ ok: false, error: err.message }));
    return true;
  }
  if (message?.type === 'video-intro-claim') {
    if (!sender.tab || sender.frameId !== 0 || !/^https?:/.test(sender.url || '')) {
      respond({ show: false }); return;
    }
    (async () => {
      const access = await sidePDFPro.state();
      if (!access.enabled) { respond({ show:false }); return; }
      const [tab] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
      if (tab?.id !== sender.tab.id) { respond({ show: false }); return; }
      let show = false;
      // A shared transaction makes this once per extension installation, not
      // once per website, tab, or service-worker lifetime. No new permission.
      await videoNotebooks.change('video-intro-v1', old => {
        show = !old?.seen;
        return { id: 'video-intro-v1', seen: true };
      });
      respond({ show });
    })().catch(() => respond({ show: false }));
    return true;
  }
  if(message?.type==='video-copy-frame') {
    if(!sender.tab || sender.frameId!==0 || !/^https?:/.test(sender.url||'')){respond({ok:false});return;}
    captureQueue=captureQueue.catch(()=>{}).then(async()=>{
      const access = await sidePDFPro.state();
      if(!access.enabled || !access.features?.videoNotes)throw Error('Enable Video Notes in Settings to copy a frame.');
      const canvas=await captureVideoBitmap(message,sender);
      respond({ok:true,frame:await frameDataUrl(canvas)});
    }).catch(error=>respond({ok:false,error:error.message}));
    return true;
  }
  if (message?.type !== 'video-capture') return;
  if (!sender.tab || sender.frameId !== 0 || !/^https?:/.test(sender.url || '')) {
    respond({ ok: false, error: 'Capture is only available in the main video page.' }); return;
  }
  captureQueue = captureQueue.catch(() => {}).then(async () => {
    const access = await sidePDFPro.state();
    if (!access.enabled || !access.features?.videoNotes) throw Error('Enable Video Notes in Settings to capture this video.');
    const canvas = await captureVideoBitmap(message, sender);
    const {time} = message;
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const identity = await videoIdentity(sender,message.media,message.sourceUrl);
    const {url} = identity;
    const automaticId = identity.id;
    const sharedEnabled = access.features?.sharedNotebooks;
    const choice = sharedEnabled && await videoNotebooks.get('video-choice-' + automaticId);
    if (sharedEnabled && message.requireChoice && !choice?.chosen) throw Error('Choose a notebook for this video first.');
    const destination = choice?.chosen ? choice : await videoNotebooks.get('capture-destination');
    const chosen = sharedEnabled && destination?.notebookId && await videoNotebooks.get(destination.notebookId);
    if (choice?.notebookId && !chosen) throw Error('Choose another notebook; the saved destination is missing.');
    const id = chosen?.id || automaticId;
    const capture = { id: crypto.randomUUID(), blob, w: canvas.width, h: canvas.height, time: Math.max(0, time), url };
    await videoNotebooks.change(id, old => {
      return { ...(old || { id, title: String(message.title || sender.tab.title || 'Video notes').slice(0, 180), url, videoNotebook:true }),
        captures: [...(old?.captures || []), capture] };
    }, {freeCreation:!access.pro});
    // Only a missing notebook tab is opened/focused. An existing editor
    // receives queued screenshots without changing the video tab's focus.
    const editorUrl = chrome.runtime.getURL('viewer/viewer.html') + '?videoNotebook=' + id;
    const editors = await chrome.tabs.query({ url: chrome.runtime.getURL('viewer/viewer.html') + '*' });
    const openViewer = !editors.some(tab => tab.url?.split('#')[0] === editorUrl);
    // When a clipboard copy is requested, return first. The content script
    // fulfills the gesture-bound clipboard write, then asks us to open the
    // first notebook tab. Switching focus beforehand can make Chrome deny it.
    if (!message.copyToClipboard && openViewer) {
      await chrome.tabs.create({ url: editorUrl, windowId: sender.tab.windowId, active: true });
    }
    let frame, copyError;
    // Directly-decoded frames are already in the content script. Only send a
    // fallback image when the browser had to capture the visible video crop.
    if (message.copyToClipboard && !message.frame) {
      try { frame = await frameDataUrl(canvas); }
      catch (error) { copyError = error.message; }
    }
    respond({ ok: true, notebookId: id, openViewer: message.copyToClipboard && openViewer, ...(frame ? {frame} : {}), ...(copyError ? {copyError} : {}) });
  }).catch(err => respond({ ok: false, error: err.message, code:err.code }));
  return true;
});
