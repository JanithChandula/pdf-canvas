// Runs only after an explicit user click. No remote code or uploads.
(() => {
  function init({button,getVideo,isPro,isEnabled,isBusy,setBusy,showUpgrade,hideControls,host}) {
    let running=false,controller,stopMode;
    let overlay;
    const paint=()=>new Promise(resolve=>{
      const timer=setTimeout(resolve,250);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve();}));
    });
    function panel() {
      overlay?.remove();
      overlay=document.createElement('div');
      overlay.style.cssText='position:fixed;z-index:2147483647;top:24px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);width:380px';
      const root=overlay.attachShadow({mode:'closed'});
      root.innerHTML=`<style>:host{all:initial;--ui-font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}section{box-sizing:border-box;padding:22px;background:#f8faff;color:#172b46;border:1px solid #dce5f1;border-radius:16px;box-shadow:0 12px 44px #0005;font:14px/1.6 var(--ui-font-family)}h2{font-size:19px;font-weight:750;letter-spacing:-.035em;line-height:1.12;margin:0 0 10px}p{margin:10px 0;color:#52667f}label{display:block;font-weight:600}input{width:64px;padding:6px;margin-left:8px;font:inherit}button{border:0;border-radius:8px;padding:9px 12px;background:#e3eaf5;color:#172b46;cursor:pointer;font:600 13px/1.6 var(--ui-font-family)}button.primary{background:#2563eb;color:white}button:disabled{opacity:.6;cursor:default}.actions{display:flex;gap:8px;margin-top:16px;flex-wrap:wrap}progress{width:100%;height:5px;accent-color:#2563eb}small{font-size:12px;color:#60718a}button:focus-visible{outline:2px solid #2563eb;outline-offset:3px}</style><section role="dialog" aria-label="Create PDF from video slides"><h2>Video → slide PDF</h2><p class="description">Pause and scan this video for distinct slides, then choose which pages to keep.</p><label>Sample every <input type="number" min="2" max="30" value="5" aria-label="Sampling interval in seconds"> seconds</label><p><small>Keep this video visible and this tab active. Brief slides may be missed; animations may add extra pages. Up to 300 slides / 100 MB per scan.</small></p><progress hidden max="100" value="0"></progress><p class="status" role="status" aria-live="polite"></p><div class="actions"><button class="primary start">Scan video</button><button class="review" hidden>Stop & review</button><button class="cancel">Cancel</button></div></section>`;
      for(const type of ['keydown','keyup','click','pointerdown'])overlay.addEventListener(type,e=>e.stopPropagation());
      document.documentElement.append(overlay);
      return root;
    }
    const send=async message=>{
      const result=await chrome.runtime.sendMessage(message);
      if(!result?.ok)throw Error(result?.error||'Could not scan this video.');
      return result;
    };
    function check(target,source,url,signal,sourceUrl) {
      signal.throwIfAborted();
      if(document.visibilityState!=='visible')throw Error('The tab was hidden. Review the slides collected so far, or scan again.');
      if(!target.isConnected || target.currentSrc!==source || location.href!==url || globalThis.sidePDFVideoLinks.captureSource(target)!==sourceUrl)throw Error('The video changed. Review the slides collected so far.');
      if(target.closest('.html5-video-player')?.classList.contains('ad-showing'))throw Error('An ad interrupted the scan. Try again after the ad.');
    }
    async function seek(target,time,signal) {
      signal.throwIfAborted();
      if(Math.abs(target.currentTime-time)>.05 || target.readyState<2) {
        await new Promise((resolve,reject)=>{
          const finish=error=>{clearTimeout(timer);target.removeEventListener('seeked',done);target.removeEventListener('error',failed);signal.removeEventListener('abort',aborted);error?reject(error):resolve();};
          const done=()=>{if(target.readyState>=2)finish();};
          const failed=()=>finish(Error('The video could not be decoded.'));
          const aborted=()=>finish(signal.reason);
          const timer=setTimeout(()=>finish(Error('Seeking timed out. This video may not support slide scanning.')),20000);
          target.addEventListener('seeked',done);target.addEventListener('error',failed);signal.addEventListener('abort',aborted,{once:true});
          try{target.currentTime=time;}catch(error){finish(error);}
        });
      }
      await paint();
      signal.throwIfAborted();
    }
    button.onclick=()=>{
      if(!isPro()){showUpgrade();return;}
      if(!isEnabled() || isBusy() || running)return;
      const target=getVideo();if(!target)return;
      const root=panel(),start=root.querySelector('.start'),cancel=root.querySelector('.cancel'),review=root.querySelector('.review'),status=root.querySelector('.status'),progress=root.querySelector('progress'),interval=root.querySelector('input');
      cancel.onclick=()=>{if(running){stopMode='cancel';controller.abort();status.textContent='Cancelling…';}else overlay.remove();};
      review.onclick=()=>{stopMode='review';controller.abort();status.textContent='Restoring playback…';};
      root.addEventListener('keydown',event=>{if(event.key==='Escape')cancel.click();});
      start.onclick=async()=>{
        if(running)return;
        if(!Number.isFinite(target.duration) || target.duration<1){status.textContent='Use a recorded video. Live streams cannot be scanned.';return;}
        if(!interval.checkValidity()){interval.reportValidity();return;}
        controller=new AbortController();stopMode=null;running=true;setBusy(true);button.disabled=true;start.hidden=true;review.hidden=false;interval.disabled=true;progress.hidden=false;
        const original={time:target.currentTime,paused:target.paused,muted:target.muted},source=target.currentSrc,url=location.href;
        let session,count=0,warning='',failure,sourceUrl;
        try {
          sourceUrl=globalThis.sidePDFVideoLinks.captureSource(target);
          check(target,source,url,controller.signal,sourceUrl);
          session=await send({type:'video-scan-start',duration:target.duration,interval:Number(interval.value),title:document.title,media:source,sourceUrl});
          target.pause();target.muted=true;
          for(let i=0;i<session.times.length;i++) {
            check(target,source,url,controller.signal,sourceUrl);
            const started=Date.now();
            await seek(target,session.times[i],controller.signal);
            check(target,source,url,controller.signal,sourceUrl);
            let restore=()=>{};
            try {
              restore=hideControls(target);host.style.visibility='hidden';overlay.style.visibility='hidden';
              await paint();
              check(target,source,url,controller.signal,sourceUrl);
              let frame;
              try {
                const canvas=document.createElement('canvas'),scale=Math.min(1,1920/target.videoWidth);
                canvas.width=Math.round(target.videoWidth*scale);canvas.height=Math.round(target.videoHeight*scale);
                canvas.getContext('2d').drawImage(target,0,0,canvas.width,canvas.height);frame=canvas.toDataURL('image/png');
              }catch{/* Cross-origin video: crop the visible player through the worker. */}
              const r=target.getBoundingClientRect();
              const result=await send({type:'video-scan-frame',id:session.id,frame,time:target.currentTime,rect:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{w:innerWidth,h:innerHeight}});
              count=result.count;
            }finally{restore();host.style.visibility='';overlay.style.visibility='';}
            progress.value=Math.round((i+1)/session.times.length*100);
            status.textContent=`${progress.value}% scanned · ${count} distinct slides found. Sampling every ${session.interval.toFixed(1)} seconds.`;
            // captureVisibleTab permits at most two calls/second. Also yield for Cancel.
            await new Promise(resolve=>setTimeout(resolve,Math.max(0,650-(Date.now()-started))));
          }
        }catch(error){if(error.name!=='AbortError'){failure=error;warning=error.message;}}
        finally{
          status.textContent='Restoring playback…';
          try {
            target.muted=original.muted;
            if(target.isConnected && target.currentSrc===source && location.href===url){
              await seek(target,original.time,new AbortController().signal);
              if(!original.paused)await target.play().catch(()=>{});
            }
          }catch{warning=warning||'Playback position could not be restored.';}
          running=false;setBusy(false);button.disabled=false;
        }
        try {
          if(session && count && stopMode!=='cancel') {
            await send({type:'video-scan-finish',id:session.id,warning});overlay.remove();
          }else{
            if(session)await send({type:'video-scan-cancel',id:session.id});
            if(stopMode==='cancel'){overlay.remove();return;}
            status.textContent=failure?.message || 'No slides found. Try a shorter sampling interval.';
            start.hidden=false;review.hidden=true;interval.disabled=false;
          }
        }catch(error){status.textContent=error.message;start.hidden=false;review.hidden=true;interval.disabled=false;}
      };
      start.focus();
    };
    document.addEventListener('visibilitychange',()=>{
      if(running && document.visibilityState!=='visible'){stopMode='review';controller.abort(Error('Scan stopped when the video tab was hidden. These are the slides collected so far.'));}
    });
    window.addEventListener('pagehide',()=>{stopMode='cancel';controller?.abort();overlay?.remove();},{once:true});
  }
  globalThis.sidePDFSlideScanner={init};
})();
