import '../video/video-links.js';

export function followVideoLink(event,url) {
  if(event.defaultPrevented || event.button>0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
  const target=globalThis.sidePDFVideoLinks.target(url);
  const runtime=globalThis.chrome?.runtime;
  if(!target || !runtime?.sendMessage)return; // ordinary web/PDF readers follow the normal URL
  event.preventDefault();
  void runtime.sendMessage({type:'video-open-source',url:target.url}).then(result=>{
    if(!result?.ok)throw Error(result?.error||'Could not open video.');
  }).catch(()=>globalThis.window?.open(url,'_blank','noopener,noreferrer'));
}
