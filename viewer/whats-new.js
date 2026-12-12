import { proUpgradeUrl } from './pro-promotion.js';
import { fireConfetti } from './confetti.js';
// One compact release tour per installed version. The marker is shared by
// all viewer tabs. First-run onboarding takes priority over announcements.

const KEY = 'pdfnt.whatsNew.version';
const PRO_LAUNCH_KEY = 'pdfnt.proLaunch.v1';
const CHRISTMAS_GIFT_VERSION = '2.1.1';
const CHRISTMAS_GIFT_KEY = 'sidepdf.christmasGift.2026.v1';
let active = false;
export const whatsNewBusy = () => active;

export function shouldShowRelease(previous, version, onboarded, proSeen = false, giftHandled = false) {
  // Some users have already opened 2.1.0 before the gift was added.
  if (version === CHRISTMAS_GIFT_VERSION) return !giftHandled && Boolean(previous || onboarded);
  return Boolean(version && (previous !== version || !proSeen) && (previous || onboarded));
}

export async function initWhatsNew() {
  const version = globalThis.chrome?.runtime?.getManifest?.().version;
  if (!version) return; // dev server is not an installed update
  if (document.visibilityState === 'hidden') {
    document.addEventListener('visibilitychange', function onVisible() {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      void initWhatsNew();
    });
    return;
  }
  const claim = () => {
    if (document.visibilityState === 'hidden') {
      void initWhatsNew();
      return;
    }
    if (active) return;
    try {
      const previous = localStorage.getItem(KEY);
      const onboarded = !!localStorage.getItem('pdfnt.onboarded.v1');
      const proSeen = !!localStorage.getItem(PRO_LAUNCH_KEY);
      const giftRelease = version === CHRISTMAS_GIFT_VERSION;
      const giftHandled = giftRelease && localStorage.getItem(CHRISTMAS_GIFT_KEY) === 'seen';
      // Record fresh installs too, without competing with their welcome tour.
      if (!shouldShowRelease(previous, version, onboarded, proSeen, giftHandled)) {
        localStorage.setItem(KEY, version);
        if(!previous && !onboarded)localStorage.setItem(PRO_LAUNCH_KEY,'1');
        return;
      }
      if (!onboarded) return; // unfinished onboarding takes priority
      showRelease(version);
      if (giftRelease) localStorage.setItem(CHRISTMAS_GIFT_KEY, 'seen');
      localStorage.setItem(PRO_LAUNCH_KEY,'1');
      localStorage.setItem(KEY, version); // closing early also counts as seen
    } catch {
      // Disabled storage must not cause a popup on every open.
    }
  };
  if (navigator.locks) await navigator.locks.request(KEY, claim);
  else claim();
}

export const RELEASE_SLIDES = [
  {feature:'Notebook library',name:'Notebook Library',access:'Free and Pro',title:'Every source. One notebook.',
    body:'Give each course or topic a home for videos, PDF pages and your own notes.',
    benefits:['Find your notebooks by name and pick up where you left off.','Import existing .sidepdf notebooks. A free example is ready to explore.'],
    art:'notebook-pro-hero-centered-arrow.png'},
  {feature:'Video Notes',name:'Video Notes',access:'Free and Pro',title:'Keep the moment. Add your thinking.',
    body:'Capture a video frame as an editable page, with room for your explanation.',
    benefits:['Add notes, drawings and highlights beside each capture.','Click a compact timestamp to return to that moment in the video.'],
    art:'notebook-pro-hero-centered-arrow.png'},
  {feature:'Video Notes',placement:'update_slideshow_slide_scanning',name:'Video Slides',access:'Free and Pro',title:'Turn a lesson into study pages.',
    body:'Scan a recorded video for distinct slides, then choose the ones worth keeping.',
    benefits:['Review thumbnails and leave unwanted frames behind.','Add slides to an existing notebook, edit them or save a PDF.'],
    art:'video-slides-hero.png'},
  {feature:'Editable projects',name:'Editable Projects',access:'Free and Pro',title:'Your notes can keep evolving.',
    body:'Save a portable .sidepdf project and reopen it with your work still editable.',
    benefits:['Revise text, move images and adjust drawings after reopening.','Keep an editable original alongside the PDF you share.'],
    art:'editable-project-hero.png'},
  {feature:'Page layouts',name:'Reusable Layouts',access:'Free and Pro',title:'A little structure. More clarity.',
    body:'Make space for better notes with Cornell, lined, graph and screenshot layouts.',
    benefits:['Choose spacing, colours and margins for selected pages.','Save your own templates and reuse them across your notes.'],
    art:'page-layouts-pro-hero.png'},
  {feature:'Favourite colours',name:'Favourite Colours',title:'Keep your whole palette handy.',
    body:'Save unlimited favourite colours and switch between them in one click.',
    benefits:['Use saved colours across pen, arrow, box and text tools.','Free keeps the mixer, two recent colours, red, blue, green and one custom favourite.'],
    art:'drawing-favourites-pro-hero.png'},
  {feature:'Favourite sizes',name:'Favourite Sizes',title:'Every stroke, just your size.',
    body:'Save unlimited favourite sizes for the way you draw and annotate.',
    benefits:['Keep separate size favourites for the pen, arrow and box.','Free includes basic sizes and one custom favourite per drawing tool.'],
    art:'drawing-favourites-pro-hero.png'},
  {feature:'general',name:'Toolbar Themes',free:true,title:'Make SidePDF feel like yours.',
    body:'A little colour for your workspace. Themes are free for everyone.',
    benefits:['Explore seasonal palettes, including the new Christmas theme.','Choose button colours and patterns, from flowers to snowflakes.'],
    art:'drawing-favourites-pro-hero.png'},
];

const PRO_WELCOME_SLIDE = {
  name:'Welcome', title:'Welcome to SidePDF Pro',
  body:'Your Pro tools are ready. Take a quick tour to see what you can do with them.',
  benefits:[], art:'welcome-hero.png',
};

export function showRelease(version) {
  if (version === CHRISTMAS_GIFT_VERSION) return showChristmasGift();
  showTour(RELEASE_SLIDES, 'What’s new in SidePDF · '+version);
}

export function showProWelcome() {
  showTour([PRO_WELCOME_SLIDE, ...RELEASE_SLIDES], 'SidePDF Pro', true);
}

function showChristmasGift() {
  if(active)return;
  const dialog=document.createElement('dialog');
  dialog.className='whats-new christmas-gift';
  dialog.setAttribute('aria-labelledby','christmas-gift-title');
  dialog.setAttribute('aria-describedby','christmas-gift-description');
  dialog.innerHTML=`<button class="wn-close gift-close" type="button" aria-label="Close Christmas gift">×</button>
    <div class="gift-content">
      <div class="gift-copy">
        <p class="gift-eyebrow">SidePDF ${CHRISTMAS_GIFT_VERSION}</p>
        <div class="gift-announcement" aria-live="polite" aria-atomic="true">
          <h2 id="christmas-gift-title">A small Christmas gift from SidePDF</h2>
          <p id="christmas-gift-description">New PDF tools that work offline, free for everyone.</p>
          <div class="gift-details" hidden>
            <ul><li>Merge, split and compress PDFs.</li><li>Convert PDFs to or from Word and PowerPoint.</li><li>Free to use, with no account needed.</li></ul>
          </div>
        </div>
        <div class="gift-actions"><button class="gift-action" type="button" autofocus>Reveal the gift</button></div>
      </div>
      <div class="gift-scene" aria-hidden="true">
        <img class="gift-art gift-art-closed" src="${new URL('./assets/christmas-gift-closed.webp',import.meta.url).href}" alt="" width="480" height="480" decoding="async">
        <img class="gift-art gift-art-open" src="${new URL('./assets/christmas-gift-open.webp',import.meta.url).href}" alt="" width="480" height="480" decoding="async">
      </div>
    </div>`;
  const get=selector=>dialog.querySelector(selector),action=get('.gift-action');
  let revealed=false;
  const close=()=>dialog.close();
  get('.gift-close').onclick=close;
  action.onclick=()=>{
    if(revealed){
      dialog.close();
      document.getElementById('btn-pdf-tools')?.click();
      return;
    }
    revealed=true;
    dialog.classList.add('gift-revealed');
    get('#christmas-gift-title').textContent='Offline PDF Tools';
    get('#christmas-gift-description').textContent='Files are processed in your browser and never uploaded.';
    get('.gift-details').hidden=false;
    action.textContent='Open PDF Tools';
    // Keep keyboard focus on the same action as its purpose changes.
    action.focus();
    fireConfetti(dialog);
  };
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('close',()=>{active=false;dialog.remove();},{once:true});
  document.body.append(dialog);dialog.showModal();active=true;action.focus();
}

function showTour(slides, heading, welcome = false) {
  if(active)return;
  const dialog=document.createElement('dialog');
  dialog.className='whats-new release-tour';
  if(welcome)dialog.classList.add('pro-welcome-tour');
  dialog.setAttribute('aria-labelledby','whats-new-title');
  dialog.innerHTML=`<div class="wn-heading"><span class="wn-version"></span><button class="wn-close" type="button" aria-label="${welcome?'Close Pro walkthrough':'Close update tour'}">×</button></div>
    <section class="release-slide" aria-roledescription="slide"><div class="release-hero"><div><p class="release-feature"></p><h2 id="whats-new-title"></h2><p class="release-copy"></p></div><img class="release-art" alt="" width="180" height="180"></div><ul class="release-benefits"></ul></section>
    <div class="release-progress"><div class="release-dots" role="group" aria-label="Tour slides"></div><span class="wn-count" aria-live="polite" aria-atomic="true"></span></div>
    <footer><a class="release-upgrade" target="_blank" rel="noopener noreferrer">Explore Pro ↗</a><div class="release-navigation"><button class="wn-back" type="button">Back</button><button class="wn-next" type="button">Next →</button></div></footer>`;
  const get=selector=>dialog.querySelector(selector),dots=get('.release-dots');
  let index=0,pro=welcome;
  get('.wn-version').textContent=heading;
  function render(){
    const slide=slides[index];
    const intro=welcome && index===0;
    get('.release-feature').hidden=intro;
    get('.release-feature').textContent=slide.name+' / '+(slide.access || (slide.free?'Free':'SidePDF Pro'));
    get('#whats-new-title').textContent=slide.title;
    get('.release-copy').textContent=slide.body;
    get('.release-art').src=new URL('./assets/'+slide.art,import.meta.url).href;
    const list=get('.release-benefits');list.replaceChildren();
    list.hidden=slide.benefits.length===0;
    for(const benefit of slide.benefits){const li=document.createElement('li');li.textContent=benefit;list.append(li);}
    get('.release-slide').setAttribute('aria-label',slide.name+', slide '+(index+1)+' of '+slides.length);
    get('.wn-count').textContent=(index+1)+' of '+slides.length;
    get('.wn-back').disabled=index===0;
    get('.wn-next').textContent=intro?'Start walkthrough →':index===slides.length-1?'Done':'Next →';
    const upgrade=get('.release-upgrade');upgrade.hidden=pro || index!==slides.length-1;
    if(!welcome){
      upgrade.textContent='Explore Pro ↗';
      upgrade.href=proUpgradeUrl(slide.feature,slide.placement || 'update_slideshow');
    }
    [...dots.children].forEach((dot,i)=>{
      if(i===index)dot.setAttribute('aria-current','step');else dot.removeAttribute('aria-current');
    });
  }
  for(const [i,slide] of slides.entries()){
    const dot=document.createElement('button');dot.type='button';dot.className='release-dot';
    dot.setAttribute('aria-label','Go to slide '+(i+1)+': '+slide.name);
    dot.onclick=()=>{index=i;render();};dots.append(dot);
  }
  const close=()=>dialog.close();
  get('.wn-close').onclick=close;
  get('.wn-back').onclick=()=>{if(index>0){index--;render();}};
  get('.wn-next').onclick=()=>{if(index===slides.length-1)close();else{index++;render();}};
  get('.release-upgrade').onclick=close;
  dialog.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)return;
    const direction=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
    if(direction){event.preventDefault();index=Math.max(0,Math.min(slides.length-1,index+direction));render();}
  });
  dialog.addEventListener('close',()=>{active=false;dialog.remove();},{once:true});
  render();document.body.append(dialog);dialog.showModal();active=true;
  if(welcome)return;
  // Subscribers get the same tour, with no upgrade links.
  globalThis.chrome?.runtime?.sendMessage?.({type:'video-settings-get'})?.then(state=>{
    if(!state?.pro)return;
    pro=true;render();
  }).catch(()=>{});
}
