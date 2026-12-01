// Video identity is independent of timestamp, playlist and tracking parameters.
(() => {
  const youtubeHost=host=>/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(host);
  function youtubeWatchUrl(value,base) {
    let url;try{url=new URL(value,base);}catch{return null;}
    if(!['http:','https:'].includes(url.protocol) || !youtubeHost(url.hostname))return null;
    const id=/(^|\.)youtu\.be$/.test(url.hostname)?url.pathname.split('/')[1]:url.pathname==='/watch'?url.searchParams.get('v'):/^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1];
    return id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)?'https://www.youtube.com/watch?v='+encodeURIComponent(id):null;
  }
  function captureSource(video,doc=globalThis.document,page=globalThis.location?.href) {
    const url=new URL(page);
    if(!youtubeHost(url.hostname))return url.href;
    // Resolve only inside this video's player/renderer before falling back
    // to the current page. Sender.url can still be the original channel URL
    // after YouTube performs a client-side navigation.
    const owner=video?.closest?.('[data-video-id], [video-id]');
    const id=owner?.getAttribute?.('data-video-id') || owner?.getAttribute?.('video-id');
    if(id && /^[a-zA-Z0-9_-]{1,128}$/.test(id))return 'https://www.youtube.com/watch?v='+encodeURIComponent(id);
    const player=video?.closest?.('.html5-video-player');
    const title=player?.querySelector?.('a.ytp-title-link[href]');
    let watch=youtubeWatchUrl(title?.href || title?.getAttribute?.('href'),url.href);if(watch)return watch;
    const renderer=video?.closest?.('ytd-channel-video-player-renderer, ytd-video-preview');
    const link=renderer?.querySelector?.('a[href*="/watch?v="], a[href*="/shorts/"]');
    watch=youtubeWatchUrl(link?.href || link?.getAttribute?.('href'),url.href);if(watch)return watch;
    watch=youtubeWatchUrl(url.href);if(watch)return watch;
    // On a channel page, page-level metadata describes the channel rather
    // than the video. Never turn it into a timestamp destination.
    if(!/^\/(?:@|channel\/|c\/|user\/)/.test(url.pathname)){
      const canonical=doc?.querySelector?.('link[rel="canonical"]');
      watch=youtubeWatchUrl(canonical?.href,url.href);if(watch)return watch;
    }
    throw Error('Could not identify this YouTube video. Open the video on its watch page and try again.');
  }
  function seconds(value) {
    if(typeof value!=='string' || !value.trim())return null;
    if(/^\d+(?:\.\d+)?s?$/.test(value))return Math.floor(parseFloat(value));
    const match=/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
    return match && match.slice(1).some(Boolean) ? Number(match[1]||0)*3600+Number(match[2]||0)*60+Number(match[3]||0) : null;
  }
  function target(value,{allowUntimed=false}={}) {
    let url;try{url=new URL(value);}catch{return null;}
    if(!['http:','https:'].includes(url.protocol) || url.username || url.password)return null;
    const youtube=/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname),short=/(^|\.)youtu\.be$/.test(url.hostname);
    const video=short?url.pathname.split('/')[1]:youtube?(url.searchParams.get('v') || /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1]):null;
    const time=seconds(url.searchParams.get('t') || url.searchParams.get('start') || url.searchParams.get('time_continue') || /^#t=([^&]+)/.exec(url.hash)?.[1]);
    if((youtube || short) && !youtubeWatchUrl(url.href))return null;
    if(time!==null && (!Number.isSafeInteger(time) || time<0 || time>604800))return null;
    const udemy=/(^|\.)udemy\.com$/.test(url.hostname) && /\/learn\/lecture\/\d+/.test(url.pathname);
    if(!video && !udemy && time===null && !allowUntimed)return null;
    const identity=new URL(url.href);identity.hash='';
    for(const key of [...identity.searchParams.keys()])if(['t','start','time_continue'].includes(key) || key.startsWith('utm_'))identity.searchParams.delete(key);
    identity.searchParams.sort();
    return {url:url.href,time,identity:video?'youtube:'+video:identity.href};
  }
  function sourceAt(value,time) {
    const url=new URL(value);
    if(!['http:','https:'].includes(url.protocol) || !Number.isFinite(time))throw Error('Invalid video timestamp.');
    if(youtubeHost(url.hostname) && !youtubeWatchUrl(url.href))throw Error('This source is a YouTube channel, not a video. Use the video’s watch URL.');
    const at=Math.floor(Math.max(0,time));
    if(/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(url.hostname))url.searchParams.set('t',at+'s');
    else url.hash='t='+at;
    return url.href;
  }
  function timestamp(time) {
    const total=Number.isFinite(time)?Math.max(0,Math.floor(time)):0,h=Math.floor(total/3600),m=Math.floor(total/60)%60,s=String(total%60).padStart(2,'0');
    return (h?h+':'+String(m).padStart(2,'0'):m)+':'+s;
  }
  globalThis.sidePDFVideoLinks=Object.freeze({target,sourceAt,timestamp,youtubeWatchUrl,captureSource});
})();
