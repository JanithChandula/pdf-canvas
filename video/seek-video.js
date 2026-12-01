// Runs independently of Pro capture controls, so saved timestamp links work
// even when capture is switched off or a video tab has just opened.
(() => {
  let cancel=()=>{};
  const currentVideo=()=>[...document.querySelectorAll('video')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
  function currentSource(){const video=currentVideo();if(!video)throw Error('No video is playing.');return globalThis.sidePDFVideoLinks.captureSource(video);}
  function seek(target) {
    cancel();let timer,observer,stopped=false;
    const stop=()=>{stopped=true;clearInterval(timer);observer?.disconnect();};cancel=stop;
    const matches=()=>{
      try{return globalThis.sidePDFVideoLinks.target(currentSource(),{allowUntimed:true})?.identity===target.identity;}
      catch{return globalThis.sidePDFVideoLinks.target(location.href,{allowUntimed:true})?.identity===target.identity;}
    };
    const attempt=()=>{
      if(!matches()){stop();return false;}
      const video=currentVideo();
      if(!video || video.readyState<1 || !(video.duration>0))return false;
      try{video.currentTime=Number.isFinite(video.duration)?Math.min(target.time,Math.max(0,video.duration-.05)):target.time;stop();return true;}catch{return false;}
    };
    if(attempt())return {ok:true};
    if(stopped)return {ok:false};
    let ticks=0;timer=setInterval(()=>{if(++ticks>=60)stop();else attempt();},250);
    observer=new MutationObserver(attempt);observer.observe(document.documentElement,{childList:true,subtree:true});
    return {ok:true,pending:true};
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(!['sidepdf-seek-video','sidepdf-video-source'].includes(message?.type) || sender.id!==chrome.runtime.id)return;
    if(message.type==='sidepdf-video-source'){
      try{respond({ok:true,url:currentSource()});}catch{respond({ok:false});}return;
    }
    const target=globalThis.sidePDFVideoLinks.target(message.url);
    if(!target || target.time===null){respond({ok:false});return;}
    respond(seek(target));
  });
  const initial=globalThis.sidePDFVideoLinks.target(location.href);
  if(initial?.time!==null && initial?.time!==undefined)seek(initial);
  window.addEventListener('pagehide',()=>cancel(),{once:true});
})();
