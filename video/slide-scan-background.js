// Local-only slide scans. Loaded by the extension worker before background.js.
(() => {
  const PREFIX='slide-review-';
  const LIMIT=300, BYTE_LIMIT=100*1024*1024;
  function sampleTimes(duration,interval=5) {
    if(!Number.isFinite(duration) || duration<1 || duration>12*3600) throw Error('Use a recorded video between 1 second and 12 hours long. Live streams cannot be scanned.');
    interval=Math.max(2,Math.min(30,Number(interval)||5),duration/1500);
    const times=[];
    for(let t=Math.min(.5,duration/2);t<duration-.1;t+=interval)times.push(t);
    return {times,interval};
  }
  function signature(canvas) {
    const tiny=new OffscreenCanvas(96,54),ctx=tiny.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(canvas,0,0,96,54);
    const pixels=ctx.getImageData(0,0,96,54).data,values=[];
    // Ignore player edges and the lower caption strip when comparing slides.
    for(let y=3;y<47;y++)for(let x=5;x<91;x++){
      const i=(y*96+x)*4;values.push(pixels[i],pixels[i+1],pixels[i+2]);
    }
    return values;
  }
  function differs(a,b) {
    if(!a || a.length!==b.length)return true;
    let changed=0,total=0;
    for(let i=0;i<b.length;i+=3){const d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;total+=d;if(d>18)changed++;}
    const pixels=b.length/3;
    return changed/pixels>=.035 && total/pixels>=1.5;
  }
  let queue=Promise.resolve();
  const reviewSender=sender=>sender.url?.split('?')[0]===chrome.runtime.getURL('viewer/slide-review.html');
  async function run(message,sender) {
    if(message.type==='video-scan-add-to-notebook') {
      if(!reviewSender(sender) || sender.frameId!==0)throw Error('Add slides from the review page.');
      const access=await sidePDFPro.state();
      if(!access.enabled || !access.features?.sharedNotebooks)throw Error('Enable Video Notes and Notebook library with SidePDF Pro to add slides.');
      if(!/^slide-review-[a-f0-9-]{36}$/.test(message.scanId||'') || !/^[a-f0-9]{64}$/.test(message.notebookId||''))throw Error('Choose a saved notebook.');
      const scan=await videoNotebooks.get(message.scanId),indices=message.indices;
      if(!scan || scan.status!=='ready')throw Error('This scan is no longer available.');
      if(!Array.isArray(indices) || !indices.length || indices.length>LIMIT || new Set(indices).size!==indices.length ||
        indices.some(i=>!Number.isInteger(i) || i<0 || i>=scan.captures.length))throw Error('Select valid slides to add.');
      const selected=new Set(indices),captures=scan.captures.filter((_,i)=>selected.has(i));
      let added=0;
      const notebook=await videoNotebooks.change(message.notebookId,old=>{
        if(!old)throw Error('This notebook was removed. Choose another notebook.');
        // Retrying after a lost reply or a failed tab open must not add copies.
        const existing=new Set([...(old.captures||[]).map(c=>c.id),...(old.applied||[])]);
        const fresh=captures.filter(c=>!existing.has(c.id));added=fresh.length;
        return {...old,captures:[...(old.captures||[]),...fresh]};
      });
      return {ok:true,id:notebook.id,title:notebook.title,added};
    }
    if(message.type==='video-scan-open-editor') {
      if(!reviewSender(sender) || !/^[a-f0-9]{64}$/.test(message.id||'') || !await videoNotebooks.get(message.id))throw Error('Notebook not found.');
      const url=chrome.runtime.getURL('viewer/viewer.html')+'?videoNotebook='+message.id;
      const tabs=await chrome.tabs.query({url:chrome.runtime.getURL('viewer/viewer.html')+'*'});
      const existing=tabs.find(tab=>tab.url?.split('#')[0]===url);
      if(existing){await chrome.tabs.update(existing.id,{active:true});await chrome.windows.update(existing.windowId,{focused:true});}
      else await chrome.tabs.create({url,active:true});
      return {ok:true};
    }
    if(!sender.tab || sender.frameId!==0 || !/^https?:/.test(sender.url||''))throw Error('Scan from the main video page.');
    if(message.type==='video-scan-start') {
      if(!(await sidePDFPro.state()).enabled)throw Error('Video Slides requires Video Notes to be enabled with SidePDF Pro.');
      const [active]=await chrome.tabs.query({active:true,windowId:sender.tab.windowId});
      if(active?.id!==sender.tab.id)throw Error('Keep the video tab active while scanning.');
      const sampling=sampleTimes(message.duration,message.interval);
      await videoNotebooks.pruneReviews?.(Date.now()-7*86400000);
      const id=PREFIX+crypto.randomUUID(),identity=await videoIdentity(sender,message.media,message.sourceUrl);
      await videoNotebooks.change(id,()=>({id,title:String(message.title||sender.tab.title||'Video slides').slice(0,180),url:identity.url,source:sender.url,tabId:sender.tab.id,status:'scanning',captures:[],size:0}));
      return {ok:true,id,...sampling};
    }
    if(!/^slide-review-[a-f0-9-]{36}$/.test(message.id||''))throw Error('Invalid scan.');
    const record=await videoNotebooks.get(message.id);
    if(!record || record.tabId!==sender.tab.id || record.source!==sender.url || record.status!=='scanning')throw Error('This scan is no longer active.');
    if(message.type==='video-scan-cancel') {await videoNotebooks.remove(message.id);return {ok:true};}
    if(message.type==='video-scan-finish') {
      if(!record.captures.length)throw Error('No slides found. Try a shorter sampling interval.');
      await videoNotebooks.change(record.id,old=>({...old,status:'ready',signature:undefined,warning:String(message.warning||'').slice(0,300)}));
      const [active]=await chrome.tabs.query({active:true,windowId:sender.tab.windowId});
      await chrome.tabs.create({url:chrome.runtime.getURL('viewer/slide-review.html')+'?scan='+record.id,active:active?.id===sender.tab.id});
      return {ok:true,count:record.captures.length};
    }
    if(message.type!=='video-scan-frame')throw Error('Unknown scan action.');
    if(!(await sidePDFPro.state()).enabled)throw Error('Video Notes is no longer enabled. Review the slides collected so far.');
    const canvas=await captureVideoBitmap(message,sender),current=signature(canvas);
    if(!differs(record.signature,current))return {ok:true,count:record.captures.length,added:false};
    if(record.captures.length>=LIMIT)throw Error('Reached 300 distinct slides. Review these slides before scanning another section.');
    // JPEG keeps long scans bounded; source frames never leave this device.
    const blob=await canvas.convertToBlob({type:'image/jpeg',quality:.86});
    if(record.size+blob.size>BYTE_LIMIT)throw Error('Reached the 100 MB scan limit. Review the slides collected so far.');
    const capture={id:crypto.randomUUID(),blob,w:canvas.width,h:canvas.height,time:Math.max(0,message.time),url:record.url};
    await videoNotebooks.change(record.id,old=>({...old,signature:current,captures:[...old.captures,capture],size:old.size+blob.size}));
    return {ok:true,count:record.captures.length+1,added:true};
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(!['video-scan-start','video-scan-frame','video-scan-finish','video-scan-cancel','video-scan-open-editor','video-scan-add-to-notebook'].includes(message?.type))return;
    queue=queue.catch(()=>{}).then(()=>run(message,sender)).then(respond).catch(err=>respond({ok:false,error:err.message}));
    return true;
  });
  globalThis.sidePDFSlideDetection={sampleTimes,differs};
})();
