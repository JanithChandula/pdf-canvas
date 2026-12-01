// Isolated-world UI: never executes or downloads page-provided code.
(() => {
  const sitePolicy=globalThis.sidePDFVideoSites;
  if(!sitePolicy?.supportsPage(location.href))return;
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `<style>
    :host { all:initial; --ui-font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif; position:fixed; z-index:2147483647; display:none; gap:6px; }
    :host([data-youtube-controls]) { position:relative; z-index:auto; width:96px; height:100%; gap:0; align-items:center; justify-content:center; vertical-align:top; }
    :host([data-youtube-controls]) > button { position:relative; flex:none; width:48px; height:100%; border:0; border-radius:0; background:transparent; color:#3b82f6; box-shadow:none; padding:0; }
    :host([data-youtube-controls]) > button svg { width:24px; height:24px; }
    :host([data-youtube-controls]) > button:hover { background:#ffffff18; }
    :host([data-youtube-controls]) > button[data-state="success"] { color:#86efac; }
    :host([data-youtube-controls]) > button[data-state="error"] { color:#fca5a5; }
    :host > button { position:relative; }
    .pro-badge { position:absolute; right:0; bottom:1px; padding:1px 3px; border-radius:3px; background:#f5b544; color:#302208; font:750 8px/1.2 var(--ui-font-family); pointer-events:none; }
    .pro-badge[hidden] { display:none; }
    .upgrade-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
    .upgrade-actions a { background:white; color:#164c80; padding:7px 12px; border-radius:6px; font-weight:600; text-decoration:none; }
    button { border:1px solid #ffffff50; border-radius:50%; width:34px; height:34px; padding:7px; display:grid; place-items:center; background:#2563eb; color:white; font:600 12px system-ui; cursor:pointer; box-shadow:0 3px 15px #0006; }
    svg { width:18px; height:18px; }
    button[data-state="success"] { background:#15803d; }
    button[data-state="error"] { background:#b91c1c; }
    .status { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .intro { position:absolute; top:46px; right:0; width:min(290px,calc(100vw - 32px)); box-sizing:border-box; padding:16px; border-radius:12px; background:#2b9af3; color:#fff; font:14px/1.6 var(--ui-font-family); box-shadow:0 8px 28px #0005; }
    .intro[hidden] { display:none; }
    .intro::before { content:""; position:absolute; top:-7px; right:10px; border-left:7px solid transparent; border-right:7px solid transparent; border-bottom:7px solid #2b9af3; }
    :host([data-youtube-controls]) .intro { top:auto; bottom:calc(100% + 12px); }
    :host([data-youtube-controls]) .intro::before { top:auto; bottom:-7px; border-bottom:0; border-top:7px solid #2b9af3; }
    .intro strong { display:block; font-size:16px; font-weight:750; letter-spacing:-.035em; line-height:1.12; margin-bottom:6px; }
    .intro p { margin:0 0 12px; }
    .notebook-picker select, .notebook-picker input { display:block; width:100%; box-sizing:border-box; margin:8px 0; border:1px solid #ccc; border-radius:5px; padding:7px; background:white; color:#172b46; font:13px/1.6 var(--ui-font-family); }
    .notebook-picker button { margin:4px; }
    .intro button { font:600 12px/1.6 var(--ui-font-family); width:auto; height:auto; padding:6px 12px; border-radius:6px; box-shadow:none; background:#fff; color:#164c80; }
    .notebook-picker.intro { width:min(332px,calc(100vw - 32px)); padding:20px; background:#f8faff; color:#172b46; border:1px solid #dce5f1; border-radius:16px; box-shadow:0 16px 48px #0f172a38,0 3px 10px #0f172a12; overflow:auto; font:13px/1.6 var(--ui-font-family); }
    .notebook-picker::before { display:none; }
    .notebook-picker.above { top:auto; bottom:46px; }
    .picker-heading { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:6px; }
    .picker-brand { color:#2563eb; font-size:10px; letter-spacing:1px; text-transform:uppercase; font-weight:750; margin-bottom:5px; }
    .picker-title { font-size:18px; font-weight:750; letter-spacing:-.035em; line-height:1.12; }
    .notebook-picker .picker-description { color:#60718a; font-size:12px; margin:8px 0 18px; }
    .notebook-picker label { display:block; font-size:11px; font-weight:650; color:#52667f; margin-bottom:6px; }
    .notebook-picker select, .notebook-picker input { margin:0 0 10px; border:1px solid #cdd8e7; border-radius:8px; padding:10px 11px; font:13px/1.6 var(--ui-font-family); color:#172b46; min-height:40px; }
    .notebook-picker select:focus, .notebook-picker input:focus { outline:2px solid #93b9fa; outline-offset:1px; border-color:#3b82f6; }
    .notebook-picker button { margin:0; border:0; font:600 12px system-ui; transition:background .15s; }
    .notebook-picker button:not(.picker-close) { font:600 12px/1.6 var(--ui-font-family); }
    .notebook-picker .picker-close { width:26px; height:26px; padding:0; border-radius:7px; background:transparent; color:#64748b; font-size:22px; }
    .notebook-picker .picker-close:hover { background:#e9eff8; }
    .notebook-picker .picker-primary { width:100%; min-height:40px; border-radius:8px; background:#2563eb; color:white; }
    .notebook-picker .picker-primary:hover { background:#1d4ed8; }
    .notebook-picker .picker-copy { display:flex; width:100%; min-height:38px; margin-top:10px; align-items:center; justify-content:center; gap:7px; border:1px solid #c6d5ec; border-radius:8px; background:#fff; color:#2356a0; }
    .notebook-picker .picker-copy:hover { background:#eef5ff; }
    .notebook-picker .picker-copy svg { width:16px; height:16px; }
    .picker-divider { display:flex; align-items:center; gap:10px; color:#8492a6; font-size:10px; font-weight:600; letter-spacing:.6px; margin:18px 0; }
    .picker-divider::before, .picker-divider::after { content:""; height:1px; background:#dce5f1; flex:1; }
    .notebook-picker .picker-create { width:100%; min-height:38px; border-radius:8px; border:1px solid #c6d5ec; background:#eaf1fd; color:#2356a0; }
    .notebook-picker .picker-create:hover { background:#dce9fb; }
    .picker-footer { display:flex; justify-content:center; border-top:1px solid #e1e8f2; padding-top:14px; margin-top:18px; }
    .notebook-picker .picker-open { background:transparent; color:#52667f; padding:3px; font-size:11px; }
    .notebook-picker .picker-open:hover { color:#2563eb; }
    .notebook-picker button:focus-visible { outline:2px solid #2563eb; outline-offset:3px; }
    .notebook-picker .picker-error { color:#b91c1c; margin:10px 0 0; font-size:12px; }
    .notebook-picker .picker-error[data-state="success"] { color:#167a42; }
    .picker-error:empty { display:none; }
    .udemy-capture-help.intro { width:min(360px,calc(100vw - 32px)); max-height:calc(100vh - 40px); overflow:auto; background:#fff; color:#172b46; border:1px solid #dce5f1; }
    .udemy-capture-help::before { display:none; }
    .udemy-capture-help ol { margin:0 0 14px; padding-left:20px; font-size:13px; }
    .udemy-capture-help li + li { margin-top:8px; }
    .udemy-capture-help .udemy-help-note { color:#64748b; font-size:12px; }
    .udemy-capture-help .udemy-help-continue { background:#2563eb; color:white; }
    .udemy-capture-help .udemy-help-dismiss { background:#edf2f9; color:#52667f; }
    button:focus-visible { outline:3px solid white; } button:disabled { opacity:.7; }
    .intro.video-upgrade { position:fixed; inset:auto; margin:0; width:min(560px,calc(100vw - 32px)); max-height:calc(100dvh - 32px); overflow:auto; padding:26px; border:1px solid #e6e5e2; border-radius:16px; background:#fff; color:#191919; box-shadow:0 20px 70px #0003; font:14px/1.6 var(--ui-font-family); text-align:left; white-space:normal; text-shadow:none; }
    .video-upgrade::before { display:none; }
    .video-upgrade .video-panel-close { position:absolute; top:12px; right:12px; display:grid; place-items:center; width:28px; height:28px; padding:0; background:transparent; color:#73716d; font-size:23px; }
    .video-upgrade .video-panel-close:hover { background:#f4f3f1; }
    .video-upgrade .video-eyebrow { margin:0 28px 18px 0; color:#78756f; font-size:11px; }
    .video-hero { display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); align-items:center; gap:18px; }
    .video-upgrade h2 { margin:0; color:#191919; font-size:30px; font-weight:750; letter-spacing:-.035em; line-height:1.08; }
    .video-upgrade .video-description { margin:14px 0 0; color:#64615c; font-size:13px; }
    .video-hero img { display:block; width:100%; height:190px; object-fit:contain; }
    .video-upgrade ul { list-style:none; padding:0; margin:20px 0 0; font-size:12px; }
    .video-upgrade li { position:relative; padding-left:21px; margin:7px 0; }
    .video-upgrade li::before { content:'✓'; position:absolute; left:0; color:#8e8b85; }
    .video-upgrade .video-extras { border-top:1px solid #eeedea; padding-top:14px; margin:18px 0 0; color:#78756f; font-size:11px; }
    .video-upgrade .upgrade-actions { margin-top:20px; gap:8px; }
    .video-upgrade .upgrade-actions > * { min-height:38px; box-sizing:border-box; padding:9px 13px; border-radius:7px; font:600 12px/1.5 var(--ui-font-family); }
    .video-upgrade .upgrade-actions a, .video-upgrade .video-sample { background:#087fe7; color:#fff; border:0; text-decoration:none; }
    .video-upgrade .upgrade-actions a:hover, .video-upgrade .video-sample:hover { background:#066fc9; }
    .video-upgrade .video-create { background:#f2f1ee; color:#37352f; border:0; }
    .video-upgrade .video-create:hover { background:#eae8e4; }
    .video-message:empty { display:none; }
    .video-upgrade .video-message { color:#b42318; font-size:12px; margin:12px 0 0; }
    .video-upgrade button:focus-visible, .video-upgrade a:focus-visible { outline:2px solid #087fe7; outline-offset:3px; }
    @media(max-width:440px) { .intro.video-upgrade { padding:22px; } .video-hero { grid-template-columns:minmax(0,1fr) 110px; gap:10px; } .video-upgrade h2 { font-size:25px; } .video-hero img { height:155px; } }

  </style><button title="Capture video to SidePDF (Alt+Shift+S). Right-click to choose or open a notebook. SidePDF Pro." aria-label="Capture video to SidePDF">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7.5 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.5z"/><circle cx="12" cy="13" r="4"/></svg>
    <span class="pro-badge" hidden>PRO</span></button><button id="scan-video" title="Create a PDF from this video’s slides · SidePDF Pro" aria-label="Scan video slides to PDF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="15" height="13" rx="2"/><path d="M7 20h14V8M7 12l3-4 4 5M11 6h.01"/></svg><span class="pro-badge scan-pro-badge" hidden>PRO</span></button><span class="status" role="status" aria-live="polite"></span>
    <aside class="intro" hidden role="region" aria-label="SidePDF Video Notes introduction">
      <strong>Video Notes by SidePDF</strong>
      <p>Capture this video into a PDF notebook. Each screenshot becomes a new page and is copied to your clipboard, ready to paste. Use the slides icon to scan a video and choose pages for a PDF.</p>
      <button type="button">Got it</button>
    </aside>`;
  document.documentElement.append(host);
  const button = shadow.querySelector('button');
  const status = shadow.querySelector('.status');
  const defaultTitle = button.title;
  const intro = shadow.querySelector('.intro');
  const scanButton = shadow.querySelector('#scan-video');
  const scanBadge = shadow.querySelector('.scan-pro-badge');
  const proBadge = shadow.querySelector('.pro-badge');
  let introChecked = false;
  const dismissIntro = () => { intro.hidden = true; };
  intro.querySelector('button').onclick = dismissIntro;
  host.addEventListener('keydown', e => { if (e.key === 'Escape') { dismissIntro(); shadow.querySelector('.notebook-picker')?.remove(); shadow.querySelector('.video-upgrade')?.remove(); shadow.querySelector('.udemy-capture-help')?.remove(); } });
  // Keep clicks and typing in our controls from reaching YouTube player shortcuts.
  for (const type of ['click','dblclick','pointerdown','keydown','keyup','contextmenu']) host.addEventListener(type,e=>e.stopPropagation());
  async function maybeShowIntro() {
    if (introChecked || document.visibilityState !== 'visible') return;
    introChecked = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: 'video-intro-claim' });
      if (result?.show && host.style.display !== 'none' && !busy) intro.hidden = false;
    } catch { /* No tooltip when the extension has been reloaded. */ }
  }
  let enabled = false, pro = true;
  let sharedEnabled = false;
  let checkingAccess = false;
  async function refreshAccess() {
    if (checkingAccess) return;
    checkingAccess = true;
    try {
      const access = await chrome.runtime.sendMessage({ type:'video-settings-get' });
      pro = access?.pro !== false;
      enabled = !!access?.enabled; sharedEnabled = !!access?.features?.sharedNotebooks;
      proBadge.hidden = pro;if(scanBadge)scanBadge.hidden=pro;
      if (pro) shadow.querySelector('.video-upgrade')?.remove();
    } catch { enabled = false; pro = true; proBadge.hidden = true;if(scanBadge)scanBadge.hidden=true; }
    finally { checkingAccess = false; position(); }
  }
  let notebookId;
  let checkingChoice = false;
  let video, busy = false, toastUntil = 0;
  function position() {
    if (busy) return;
    if(!sitePolicy.supportsPage(location.href)){
      video=undefined;host.style.display='none';dismissIntro();
      shadow.querySelector('.notebook-picker')?.remove();shadow.querySelector('.video-upgrade')?.remove();return;
    }
    if (!enabled && pro) { host.style.display = 'none'; dismissIntro(); shadow.querySelector('.notebook-picker')?.remove(); return; }
    video = [...document.querySelectorAll('video')].filter(v => sitePolicy.eligibleVideo(v))
      .sort((a,b) => b.clientWidth*b.clientHeight - a.clientWidth*a.clientHeight)[0];
    const r = video?.getBoundingClientRect();
    const visible = r && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    const youtube = /(^|\.)youtube(?:-nocookie)?\.com$/.test(location.hostname);
    const player = youtube ? video?.closest('.html5-video-player') : null;
    const controls = player?.querySelector('.ytp-right-controls');
    if (controls) {
      if (host.parentElement !== controls) controls.prepend(host);
      host.setAttribute('data-youtube-controls','');
      host.style.left = ''; host.style.top = '';
      // Being inside the control bar inherits its fade/visibility immediately.
      host.style.display = visible ? 'inline-flex' : 'none';
      const chrome = player.querySelector('.ytp-chrome-bottom');
      const style = chrome && getComputedStyle(chrome);
      if (visible && !player.classList.contains('ytp-autohide') && style && style.visibility !== 'hidden' && Number(style.opacity) > 0) void maybeShowIntro();
    } else {
      if (host.parentElement !== document.documentElement) document.documentElement.append(host);
      host.removeAttribute('data-youtube-controls');
      // Never leave a floating substitute over a YouTube video while controls rebuild.
      host.style.display = visible && !youtube ? 'flex' : 'none';
      if (visible && !youtube) { host.style.left = `${r.right - 84}px`; host.style.top = `${r.top + 12}px`; void maybeShowIntro(); }
    }
    const panel=shadow.querySelector('.video-upgrade');if(panel)positionVideoPanel(panel);
    if (Date.now() > toastUntil) { button.dataset.state = ''; button.title = defaultTitle; }
  }
  function hidePlaybackControls(target) {
    const player = target.closest('.html5-video-player') || target;
    const attribute = 'data-sidepdf-capture';
    const previous = player.getAttribute(attribute);
    const marker = 'capture-' + Math.random().toString(36).slice(2);
    player.setAttribute(attribute, marker);
    const style = document.createElement('style');
    const scope = `[${attribute}="${marker}"]`;
    // Hide only player chrome. Keep captions and the video frame visible.
    style.textContent = `
      ${scope} .ytp-chrome-bottom,
      ${scope} .ytp-chrome-top,
      ${scope} .ytp-gradient-bottom,
      ${scope} .ytp-gradient-top,
      ${scope} .ytp-bezel,
      ${scope} .ytp-pause-overlay,
      ${scope} .ytp-ce-element,
      ${scope} .ytp-tooltip { visibility: hidden !important; opacity: 0 !important; }
      ${scope}, ${scope} video { box-shadow: none !important; outline: none !important; border-color: transparent !important; }
      ${scope}::-webkit-media-controls { display: none !important; }
    `;
    document.documentElement.append(style);
    const hadControls = target.controls;
    target.controls = false;
    return () => {
      style.remove();
      if (previous === null) player.removeAttribute(attribute);
      else player.setAttribute(attribute, previous);
      target.controls = hadControls;
    };
  }
  function beginClipboardCopy() {
    try { return globalThis.sidePDFClipboard?.begin?.() || null; }
    catch { return null; }
  }
  function decodedVideoFrame(target) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1920 / target.videoWidth);
    canvas.width = Math.round(target.videoWidth * scale);
    canvas.height = Math.round(target.videoHeight * scale);
    canvas.getContext('2d').drawImage(target, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }
  const animationFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  let udemyHelpAccepted = false;
  async function capture(skipChoice = false, clipboardSession = null) {
    if(!sitePolicy.eligibleVideo(video)){clipboardSession?.cancel();position();return;}
    if (video && !busy && !checkingChoice && /(^|\.)udemy\.com$/i.test(location.hostname) && !udemyHelpAccepted) {
      clipboardSession?.cancel(); showUdemyCaptureHelp(); return;
    }
    if (!pro && video) { clipboardSession?.cancel(); showDiscovery(); return; }
    if (busy || checkingChoice || !video || !enabled) { clipboardSession?.cancel(); return; }
    // Clipboard.write must be initiated within the button/key gesture. The
    // promise is fulfilled with the PNG after the capture finishes.
    let clipboard = clipboardSession || beginClipboardCopy();
    let clipboardDone = false;
    if (sharedEnabled && !skipChoice) {
      checkingChoice=true;
      try {
        const result=await chrome.runtime.sendMessage({type:'notebook-list',forVideo:true,media:video.currentSrc,sourceUrl:globalThis.sidePDFVideoLinks.captureSource(video)});
        if (!result?.ok) throw Error(result?.error || 'Could not load notebooks');
        if (result.needsChoice) {
          clipboard?.cancel();
          await showNotebookPicker(true);
          return;
        }
      } catch(err) { clipboard?.cancel(err); status.textContent=button.title=err.message; return; }
      finally {checkingChoice=false;}
    }
    dismissIntro(); shadow.querySelector('.notebook-picker')?.remove();
    busy = true; button.disabled = true;
    const r = video.getBoundingClientRect();
    host.style.visibility = 'hidden';
    let restoreControls = () => {};
    try {
      const sourceUrl=globalThis.sidePDFVideoLinks.captureSource(video),media=video.currentSrc;
      restoreControls = hidePlaybackControls(video);
      // Allow player chrome and our capture button to leave the compositor.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // Prefer the decoded video frame: it contains no webpage borders,
      // player chrome or CSS effects. Some cross-origin players prohibit it.
      let frame;
      try { frame = decodedVideoFrame(video); }
      catch { /* Fall back to the visible player crop. */ }
      if(video.currentSrc!==media || globalThis.sidePDFVideoLinks.captureSource(video)!==sourceUrl)throw Error('The video changed. Try capturing it again.');
      const result = await chrome.runtime.sendMessage({ type: 'video-capture', frame, requireChoice:true, rect: { x:r.x,y:r.y,w:r.width,h:r.height },
        viewport: {w:innerWidth,h:innerHeight}, time:video.currentTime, title: document.title,
        media: video.currentSrc, sourceUrl, copyToClipboard: !!clipboard });
      if (!result?.ok) throw Error(result?.error || 'Capture failed');
      notebookId = result.notebookId;
      button.dataset.state = 'success';
      const copied = clipboard ? await clipboard.complete(frame || result.frame) : null;
      clipboardDone = !!clipboard;
      if (copied?.ok) status.textContent = button.title = 'Added to notebook and copied to clipboard';
      else if (clipboard) status.textContent = button.title = 'Added to notebook · Clipboard copy unavailable';
      else status.textContent = button.title = 'Added to notebook';
      if (result.openViewer) {
        // The capture already exists even if the service worker happened to
        // suspend before opening the editor. Do not turn that into a failed
        // capture notification.
        await chrome.runtime.sendMessage({type:'video-notebook-open',id:notebookId,focusExisting:false}).catch(()=>{});
      }
    } catch (err) {
      if (!clipboardDone) clipboard?.cancel(err);
      button.dataset.state = 'error'; status.textContent = button.title = 'Capture failed: ' + err.message;
    }
    finally { restoreControls(); host.style.visibility = ''; busy = false; button.disabled = false; toastUntil = Date.now()+3000; }
  }
  button.onclick = () => capture();
  function showUdemyCaptureHelp() {
    dismissIntro();
    shadow.querySelector('.udemy-capture-help')?.remove();
    shadow.querySelector('.video-upgrade')?.remove();
    shadow.querySelector('.notebook-picker')?.remove();
    const panel=document.createElement('aside');panel.className='intro udemy-capture-help';
    panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Udemy screenshot tips');
    panel.innerHTML='<strong>Capturing a Udemy video?</strong><p>Udemy may block screenshots or show a black frame when hardware acceleration is on. If that happens, try turning it off:</p><ol><li>Open your browser’s <b>Settings</b> and search for <b>acceleration</b>. In Chrome, go to <b>Settings → System</b>.</li><li>Turn off <b>Use graphics acceleration when available</b> (called <b>hardware acceleration</b> in some browsers).</li><li>Save any work, then select <b>Relaunch</b> or restart your browser. Reopen your Udemy lecture and try the camera again.</li></ol><p class="udemy-help-note">Some protected videos may still block screenshots. SidePDF cannot check this browser setting.</p><div class="upgrade-actions"><button class="udemy-help-continue" type="button">Continue</button><button class="udemy-help-dismiss" type="button">Not now</button></div>';
    panel.querySelector('.udemy-help-continue').onclick=()=>{
      udemyHelpAccepted=true;panel.remove();return capture();
    };
    panel.querySelector('.udemy-help-dismiss').onclick=()=>{panel.remove();button.focus();};
    shadow.append(panel);
    // Keep the instructions within the viewport when the player sits low down.
    const anchor=host.getBoundingClientRect();
    panel.style.position='fixed';panel.style.top='20px';
    panel.style.left=Math.max(16,Math.min(anchor.right-360,innerWidth-376))+'px';panel.style.right='auto';
    panel.querySelector('.udemy-help-continue').focus();
  }
  // Explicit reopening is available without adding another floating control.
  button.addEventListener('contextmenu', event => {event.preventDefault();void showNotebookPicker();});
  function showDiscovery(placement='video_capture') { showVideoPanel(false,placement); }
  function showUpgrade(placement='video_capture') { showVideoPanel(true,placement); }
  function showVideoPanel(pitch,placement='video_capture') {
    dismissIntro();
    shadow.querySelector('.video-upgrade')?.remove();
    shadow.querySelector('.notebook-picker')?.remove();
    const panel=document.createElement('aside');panel.className='intro video-upgrade';
    panel.setAttribute('role','dialog');panel.setAttribute('aria-label',pitch?'Create a video notebook with Pro':'Explore Video Notes');
    const art=chrome.runtime.getURL('viewer/assets/notebook-pro-hero-centered-arrow.png');
    panel.innerHTML=`<button class="video-panel-close" type="button" aria-label="Close Video Notes">×</button>
      <p class="video-eyebrow">Video Notes / SidePDF ${pitch?'Pro':'preview'}</p>
      <div class="video-hero"><div><h2>${pitch?'Make this video your own notebook':'Explore a video notebook'}</h2><p class="video-description">${pitch?'Capture the useful moments. Add your thinking. Keep it all in one place.':'See how video moments, PDF pages and your notes come together.'}</p></div><img src="${art}" alt="" width="180" height="190"></div>
      <ul><li>Capture video moments as editable pages.</li><li>Add notes, drawings and highlights.</li><li>Organise everything in your Notebook library.</li></ul>
      ${pitch?'<p class="video-extras">Also included: slide scanning, editable .sidepdf projects and reusable page layouts.</p>':''}
      <p class="video-message" role="status"></p>
      <div class="upgrade-actions">${pitch?'<a href="'+globalThis.sidePDFUpgrade.pricingUrl(placement==='slide_scanner'?'slide_scanning':'video_notes',placement)+'" target="_blank" rel="noopener noreferrer">Upgrade to Pro ↗</a>':'<button class="video-sample" type="button">Explore free sample</button><button class="video-create" type="button">Create notebook · Pro</button>'}</div>`;
    const sample=panel.querySelector('.video-sample');
    if(sample)sample.onclick=async()=>{
      try{
        const result=await chrome.runtime.sendMessage({type:'notebook-sample-open'});
        if(!result?.ok)throw Error(result?.error || 'Could not open the sample notebook.');
        panel.remove();
      }catch(err){panel.querySelector('.video-message').textContent=err.message;}
    };
    const create=panel.querySelector('.video-create');if(create)create.onclick=()=>showUpgrade(placement);
    if(pitch)panel.querySelector('a').onclick=async event=>{
      event.preventDefault();
      const link=panel.querySelector('a');
      if(link.getAttribute('aria-disabled')==='true')return;
      link.setAttribute('aria-disabled','true');
      try{
        const attribution=globalThis.sidePDFUpgrade.attributionFromUrl(link.href);
        const result=await chrome.runtime.sendMessage({type:'account-upgrade',attribution});
        if(!result?.ok)throw Error(result?.error || 'Could not start the upgrade. Please try again.');
        panel.remove();
      }catch(err){panel.querySelector('.video-message').textContent=err.message;}
      finally{link.removeAttribute('aria-disabled');}
    };
    const close=()=>{panel.remove();button.focus();};
    panel.querySelector('.video-panel-close').onclick=close;
    shadow.append(panel);
    // The top layer avoids clipping by the player's controls or video edges.
    if(typeof panel.showPopover==='function'){panel.setAttribute('popover','manual');panel.showPopover();}
    positionVideoPanel(panel);panel.querySelector(pitch?'a':'.video-sample').focus();
  }
  function positionVideoPanel(panel) {
    const anchor=host.getBoundingClientRect(),width=panel.offsetWidth||Math.min(560,innerWidth-32),height=panel.offsetHeight||400;
    const above=(anchor.top||0)-height-12;
    const top=above>=16 ? above : Math.max(16,Math.min((anchor.bottom||0)+12,innerHeight-height-16));
    panel.style.left=Math.max(16,Math.min(anchor.right-width,innerWidth-width-16))+'px';
    panel.style.top=top+'px';panel.style.right='auto';panel.style.bottom='auto';
  }
  async function showNotebookPicker(captureAfter = false) {
    if (!pro) { showDiscovery(); return; }
    dismissIntro();
    if (!sharedEnabled) {
      if (notebookId) await chrome.runtime.sendMessage({type:'video-notebook-open',id:notebookId}).catch(()=>{});
      return;
    }
    shadow.querySelector('.notebook-picker')?.remove();
    const pageUrl=location.href, media=video?.currentSrc;
    let sourceUrl;
    const validVideo=()=>{try{return location.href===pageUrl && video?.currentSrc===media && globalThis.sidePDFVideoLinks.captureSource(video)===sourceUrl;}catch{return false;}};
    try {
      sourceUrl=globalThis.sidePDFVideoLinks.captureSource(video);
      const result = await chrome.runtime.sendMessage({type:'notebook-list',forVideo:true,media,sourceUrl});
      if (!result?.ok) throw Error(result?.error || 'Could not load notebooks');
      const panel = document.createElement('div'); panel.className = 'intro notebook-picker';
      panel.setAttribute('role','dialog'); panel.setAttribute('aria-label','Choose a SidePDF notebook');
      const heading=document.createElement('div');heading.className='picker-heading';
      const title=document.createElement('div');
      const brand=document.createElement('div');brand.className='picker-brand';brand.textContent='SidePDF · Video Notes';
      const titleText=document.createElement('div');titleText.className='picker-title';titleText.textContent=captureAfter?'Save this moment':'Choose a notebook';
      title.append(brand,titleText);
      const description=document.createElement('p');description.className='picker-description';description.textContent='Keep this video’s screenshots together with your notes. Captured snapshots are copied to your clipboard immediately, ready to paste.';
      const error=document.createElement('p');error.className='picker-error';error.setAttribute('role','alert');
      const label = document.createElement('label'); label.textContent = 'Save to notebook';label.htmlFor='capture-notebook';
      const select = document.createElement('select'); select.setAttribute('aria-label','Capture notebook');select.id='capture-notebook';
      const automatic = document.createElement('option'); automatic.value = ''; automatic.textContent = 'Separate notebook for each video'; select.append(automatic);
      for (const item of result.items) { const option = document.createElement('option'); option.value=item.id; option.textContent=item.title; select.append(option); }
      select.value = result.selected;
      const choose = document.createElement('button'); choose.textContent=captureAfter ? 'Save & capture' : 'Use notebook';choose.className='picker-primary';
      choose.onclick=async()=>{
        if (!validVideo()) {panel.remove();return;}
        choose.disabled=true;
        const clipboard = captureAfter ? beginClipboardCopy() : null;
        try {
          const reply=await chrome.runtime.sendMessage({type:'notebook-select',id:select.value,forVideo:true,media,sourceUrl});
          if (!reply?.ok) throw Error(reply?.error || 'Could not select notebook');
          notebookId=select.value || undefined; panel.remove();
          if(captureAfter && validVideo()) await capture(true, clipboard);
        }catch(err){clipboard?.cancel(err);error.dataset.state='';error.textContent=err.message;choose.disabled=false;}
      };
      const copy = document.createElement('button'); copy.className='picker-copy';
      copy.setAttribute('aria-label','Copy current video frame to clipboard');
      copy.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/></svg>Copy current frame';
      copy.onclick=async()=>{
        if (!validVideo()) {panel.remove();return;}
        const clipboard=beginClipboardCopy();
        if (!clipboard) { error.dataset.state=''; error.textContent='Image copying is unavailable in this browser.'; return; }
        copy.disabled=true; error.textContent=''; error.dataset.state='';
        const r=video.getBoundingClientRect();
        host.style.visibility='hidden';
        let restoreControls=()=>{};
        try {
          restoreControls=hidePlaybackControls(video);
          await animationFrames();
          let frame;
          try { frame=decodedVideoFrame(video); } catch { /* Use the safe visible-video fallback. */ }
          if (!frame) {
            const reply=await chrome.runtime.sendMessage({type:'video-copy-frame',rect:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{w:innerWidth,h:innerHeight},time:video.currentTime,frame});
            if (!reply?.ok) throw Error(reply?.error || 'Could not capture this frame.');
            frame=reply.frame;
          }
          const copied=await clipboard.complete(frame);
          if (!copied?.ok) throw Error(copied?.error || 'Clipboard access was blocked.');
          error.dataset.state='success'; error.textContent='Frame copied to your clipboard.';
        } catch(err) { clipboard.cancel(err); error.dataset.state=''; error.textContent=err.message; }
        finally { restoreControls(); host.style.visibility=''; copy.disabled=false; }
      };
      const input = document.createElement('input'); input.placeholder = 'New course or topic'; input.maxLength=180; input.setAttribute('aria-label','New notebook name');
      const create = document.createElement('button'); create.textContent = captureAfter?'Create & capture':'Create notebook';create.className='picker-create';
      create.onclick = async () => {
        if(!validVideo()){panel.remove();return;}
        if(!input.value.trim()){error.textContent='Enter a name for your notebook.';input.focus();return;}
        error.textContent='';create.disabled=true;
        const clipboard = captureAfter ? beginClipboardCopy() : null;
        try {
          const reply=await chrome.runtime.sendMessage({type:'notebook-create',title:input.value,forVideo:true,media,sourceUrl});
          if (!reply?.ok) throw Error(reply?.error || 'Could not create notebook');
          notebookId=reply.selected; panel.remove();
          if(captureAfter && validVideo()) await capture(true, clipboard);
        } catch(err) { clipboard?.cancel(err); error.dataset.state=''; error.textContent=err.message; create.disabled=false; }
      };
      const open = document.createElement('button'); open.textContent = 'Open selected notebook ↗';open.className='picker-open';
      open.onclick = async () => {
        const id=select.value || notebookId;
        if (!id) { error.textContent='Select a saved notebook to open it.'; return; }
        const reply=await chrome.runtime.sendMessage({type:'video-notebook-open',id});
        if (reply?.ok) panel.remove(); else error.textContent=reply?.error || 'Could not open notebook';
      };
      const close=document.createElement('button'); close.textContent='×';close.className='picker-close';close.setAttribute('aria-label','Close notebook picker');close.onclick=()=>{panel.remove();button.focus();};
      heading.append(title,close);
      const divider=document.createElement('div');divider.className='picker-divider';divider.textContent='OR CREATE NEW';
      const footer=document.createElement('div');footer.className='picker-footer';footer.append(open);
      panel.append(heading,description,label,select,choose,copy,divider,input,create,error,footer);shadow.append(panel);
      const anchor=host.getBoundingClientRect(),below=innerHeight-anchor.bottom-24,above=anchor.top-24;
      const placeAbove=below<420 && above>below;panel.classList.toggle('above',placeAbove);
      panel.style.maxHeight=Math.max(120,placeAbove?above:below)+'px';
      select.focus();
    } catch (err) { status.textContent=button.title=err.message; }
  }
  document.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && e.code === 'KeyS' && !e.repeat && !e.target.isContentEditable && !/INPUT|TEXTAREA/.test(e.target.tagName)) {
      e.preventDefault(); void capture();
    }
  });
  if(scanButton)globalThis.sidePDFSlideScanner?.init({button:scanButton,host,getVideo:()=>sitePolicy.eligibleVideo(video)?video:null,isPro:()=>pro,isEnabled:()=>enabled,isBusy:()=>busy,setBusy:value=>{busy=value;button.disabled=value;},showUpgrade:()=>showDiscovery('slide_scanner'),hideControls:hidePlaybackControls});
  const accessTimer = setInterval(refreshAccess, 3000);
  async function refreshOnReturn() {
    if (document.visibilityState === 'visible') {
      try { await chrome.runtime.sendMessage({type:'account-checkout-return'}); }
      catch { /* The extension may have been reloaded. */ }
    }
    await refreshAccess();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshOnReturn();
  });
  void refreshOnReturn();
  const timer = setInterval(position, 750);
  window.addEventListener('pagehide', () => { clearInterval(timer); clearInterval(accessTimer); }, { once:true });
  position();
})();
