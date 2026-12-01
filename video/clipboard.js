// Start a promised PNG write during the click, before asynchronous capture.
// Clipboard denial must never prevent a screenshot being saved to a notebook.
(() => {
  function begin() {
    let resolve,reject;
    const png=new Promise((yes,no)=>{resolve=yes;reject=no;});png.catch(()=>{});
    let result;
    try {
      if(!globalThis.navigator?.clipboard?.write || typeof ClipboardItem==='undefined')throw Error('Image copying is unavailable on this page. Use an HTTPS video page.');
      result=Promise.resolve(navigator.clipboard.write([new ClipboardItem({'image/png':png})])).then(()=>({ok:true}),error=>({ok:false,error:error.message||'Clipboard access was blocked.'}));
    }catch(error){result=Promise.resolve({ok:false,error:error.message});}
    return {
      async complete(data){
        try{
          if(typeof data!=='string' || !data.startsWith('data:image/png;base64,'))throw Error('No PNG screenshot was returned.');
          resolve(await (await fetch(data)).blob());
        }catch(error){reject(error);return {ok:false,error:error.message};}
        return result;
      },
      cancel(error=Error('Capture cancelled')){reject(error);},
    };
  }
  globalThis.sidePDFClipboard={begin};
})();
