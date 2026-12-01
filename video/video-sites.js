// Keep capture controls on learning platforms and established video hosts.
(() => {
  const domains=[
    'youtube.com','youtube-nocookie.com','youtu.be','udemy.com',
    'coursera.org','edx.org','khanacademy.org','skillshare.com','pluralsight.com',
    'udacity.com','frontendmasters.com','egghead.io','futurelearn.com','datacamp.com',
    'oreilly.com','teachable.com','thinkific.com','ted.com','ocw.mit.edu',
    'vimeo.com','wistia.com','wistia.net','loom.com','panopto.com','kaltura.com',
    'vidyard.com','brightcove.com','brightcove.net','dailymotion.com',
  ];
  const within=(host,domain)=>host===domain || host.endsWith('.'+domain);
  const matches=[...domains.map(domain=>'*://*.'+domain+'/*'),'*://*.linkedin.com/learning/*'];
  function supportsPage(value){
    let url;try{url=new URL(value);}catch{return false;}
    if(!['http:','https:'].includes(url.protocol))return false;
    return domains.some(domain=>within(url.hostname,domain)) || within(url.hostname,'linkedin.com') && /^\/learning(?:\/|$)/.test(url.pathname);
  }
  function eligibleVideo(video){
    if(!video?.videoWidth || !video.videoHeight)return false;
    const rect=video.getBoundingClientRect();
    if(rect.width<400 || rect.height<225)return false;
    if(video.closest?.('ytd-miniplayer, ytd-video-preview, ytd-moving-thumbnail-renderer, .ytp-player-minimized, .ytp-miniplayer-active'))return false;
    if(video.loop && (video.muted || video.defaultMuted) && !video.controls)return false;
    return true;
  }
  globalThis.sidePDFVideoSites=Object.freeze({matches:Object.freeze(matches),supportsPage,eligibleVideo});
})();
