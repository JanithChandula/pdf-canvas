import { proUpgradeUrl } from './pro-promotion.js';
// First-run guided tour — dependency-free coachmarks. Dims the workspace,
// spotlights one target element per step, and shows a popover card with
// Back / Next and a step counter. Runs once, then remembers via localStorage.

import { t } from './i18n.js';

const STORAGE_KEY = 'pdfnt.onboarded.v1';
let autoShown = false; // auto-trigger fires at most once per session
let active = false; // a tour is currently on screen
let pendingResume = null; // set while paused on the "open a file" gate step

function proStep(title,body,targetId,feature){
 return {
  title,body,pro:true,feature,target:()=>document.getElementById(targetId),
  onShow:()=>{
   document.getElementById(targetId)?.classList.add('tour-pro-target');
   try{localStorage.setItem('pdfnt.proLaunch.v1','1');}catch{}
  },
  onHide:()=>document.getElementById(targetId)?.classList.remove('tour-pro-target'),
 };
}

const STEPS = [
  {
    title: t('tourWelcomeTitle'),
    body: t('tourWelcomeBody'),
    target: null, // centered welcome
    art: true, // two-column modal with the illustration
  },
  {
    // Shown only when the tour starts with no PDF open (toolbar-icon launch).
    // The tour pauses here and resumes automatically once a file is opened.
    title: t('tourOpenTitle'),
    body: t('tourOpenBody'),
    target: () => document.getElementById('btn-open'),
    gate: true,
    cta: t('tourOpenCta'),
  },
  {
    title: t('tourToolsTitle'),
    body: t('tourToolsBody'),
    target: () => document.getElementById('tool-group'),
  },
  {
    title: t('tourMarginTitle'),
    body: t('tourMarginBody'),
    target: () => {
      const c = document.querySelector('#pages .page-container');
      return c && c.querySelector('.page-controls');
    },
    onShow: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.add('tour-show-controls'),
    onHide: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.remove('tour-show-controls'),
  },
  {
    // Sits next to the margin step: both are about reshaping the document
    // rather than marking it up.
    title: t('tourInsertTitle'),
    body: t('tourInsertBody'),
    target: () => {
      const c = document.querySelector('#pages .page-container');
      return c && c.querySelector('.page-insert.below');
    },
    onShow: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.add('tour-show-controls'),
    onHide: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.remove('tour-show-controls'),
  },
  {
    title: t('tourImagesTitle'),
    body: t('tourImagesBody'),
    target: () => document.getElementById('btn-add-image'),
  },
  {
    // Just before Save: bookmarks are one of the things Save writes into the
    // PDF. Spotlights the toolbar toggle; the panel itself stays closed so
    // the tour never rearranges the page under the user.
    title: t('tourBookmarksTitle'),
    body: t('tourBookmarksBody'),
    target: () => document.getElementById('btn-bookmarks'),
  },
  {
    // The toolbar step shows where bookmarks are listed; this one shows how
    // to make one. The marker is hover-only, so reveal it on the first page
    // for the length of the step, like the margin and insert-page steps.
    title: t('tourRibbonTitle'),
    body: t('tourRibbonBody'),
    target: () => {
      const c = document.querySelector('#pages .page-container');
      return c && c.querySelector('.page-bookmark');
    },
    onShow: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.add('tour-show-controls'),
    onHide: () =>
      document
        .querySelector('#pages .page-container')
        ?.classList.remove('tour-show-controls'),
  },
  {
    // After the bookmark steps: both are about finding your way back to
    // something. Mentions the shortcut, since Ctrl/Cmd+F is ours here.
    title: t('tourSearchTitle'),
    body: t('tourSearchBody'),
    target: () => document.getElementById('btn-search'),
  },
  {
    title: t('tourSaveTitle'),
    body: t('tourSaveBody'),
    target: () => document.getElementById('btn-export'),
  },
  {
    title:'Make SidePDF yours',
    body:'Themes are free for everyone. Choose seasonal colours, flowers, stars and toolbar patterns. Main action buttons match your theme, while your PDF stays unchanged.',
    target:()=>document.getElementById('btn-themes'),
  },
  proStep('Capture video notes',
    'Enable Video Notes in Settings. On a video page, use the camera icon to capture screenshots into a notebook and add your notes.',
    'btn-settings','Video Notes'),
  proStep('Keep your projects editable',
    'Save a SidePDF project to keep text, images and drawings editable, even after exporting a PDF. Reopen it anytime to continue.',
    'btn-project','Editable projects'),
  proStep('Bring your sources together',
    'Open your notebook library to combine screenshots from different videos, PDF pages and handwritten notes in one place.',
    'btn-notebooks','Notebook library'),
  proStep('Choose a page layout',
    'Apply Cornell notes, lined margins or graph paper to selected pages. Save your own templates and type directly on ruled lines.',
    'btn-layouts','Page layouts'),
  {
    title: t('tourEndTitle'),
    body: t('tourEndBody'),
    target: null, // centered send-off, bookending the welcome
    cta: t('tourEndCta'),
  },
];

// Decorative welcome art, shown only on the first step.
function welcomeArt() {
  const image = document.createElement('img');
  image.src = new URL('./assets/welcome-hero.png', import.meta.url).href;
  image.alt = '';
  image.width = 280;
  image.height = 280;
  return image;
}

function alreadySeen() {
  try {
    return !!localStorage.getItem(STORAGE_KEY);
  } catch {
    return true; // storage blocked → don't nag
  }
}

/**
 * Auto-start the tour once. Called both from the empty viewer (no PDF — the
 * tour begins with the "open a file" gate) and after a PDF loads.
 */
export function maybeStartOnboarding() {
  if (autoShown || alreadySeen()) return;
  autoShown = true;
  startOnboarding();
}

/**
 * Called by openPdf() whenever a document loads. If the tour is paused on the
 * "open a file" gate, this resumes it into the rest of the journey; otherwise
 * it kicks off the (gate-less) tour for a PDF-first launch.
 */
export function onboardingPdfOpened() {
  if (pendingResume) {
    const resume = pendingResume;
    pendingResume = null;
    setTimeout(resume, 300); // let the freshly-built pages settle
    return;
  }
  maybeStartOnboarding();
}

/** True while the tour is on screen, or paused on the "open a file" gate. */
export function onboardingBusy() {
  return active || !!pendingResume;
}

/** Force the tour (replay hook / testing). Always shows unless one is open. */
export function startOnboarding() {
  if (active) return;
  active = true;

  // The "open a file" gate only belongs in a no-PDF launch; once a document
  // is open it's dropped from the journey.
  const hasPdf = !!document.querySelector('#pages .page-container');
  const steps = STEPS.filter((s) => !s.gate || !hasPdf);

  const catcher = div('tour-catcher'); // blocks app interaction during tour
  const spot = div('tour-spotlight');
  const card = div('tour-card');
  const arrow = div('tour-arrow'); // speech-bubble pointer at the target
  const art = div('tour-art'); // illustration panel, welcome step only
  art.append(welcomeArt());
  const main = div('tour-main'); // the text column beside it
  const close = div('tour-close');
  close.setAttribute('role', 'button');
  close.setAttribute('aria-label', t('tourClose'));
  close.textContent = '✕';
  const h = document.createElement('h3');
  const p = document.createElement('p');
  const foot = div('tour-foot');
  const count = div('tour-count');
  const secondary = button('tour-btn secondary');
  const primary = button('tour-btn primary');
  const actions = div('tour-actions');
  actions.append(secondary, primary);
  foot.append(count, actions);
  const upgrade=document.createElement('a');
  upgrade.className='tour-pro-upgrade';upgrade.href=proUpgradeUrl('general','onboarding');
  upgrade.target='_blank';upgrade.rel='noopener noreferrer';upgrade.textContent='Explore SidePDF Pro ↗';upgrade.hidden=true;
  let subscriber=false;
  globalThis.chrome?.runtime?.sendMessage?.({type:'video-settings-get'})?.then(state=>{
    subscriber=!!state?.pro;
    if(subscriber)upgrade.hidden=true;
  }).catch(()=>{});
  main.append(h, p, upgrade, foot);
  card.append(arrow, art, main, close);
  document.body.append(catcher, spot, card);

  let i = 0;
  let cleanup = null;

  function positionFor(step) {
    const target =
      typeof step.target === 'function' ? step.target() : null;
    // View mode and hidden toolbar controls can leave an existing node with
    // no box. Never spotlight that zero-sized box at the viewport origin.
    const bounds=target?.getBoundingClientRect();
    if (bounds?.width>0 && bounds.height>0) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior:'instant' });
      const r = target.getBoundingClientRect();
      const pad = 6;
      spot.style.display = '';
      spot.style.top = r.top - pad + 'px';
      spot.style.left = r.left - pad + 'px';
      spot.style.width = r.width + pad * 2 + 'px';
      spot.style.height = r.height + pad * 2 + 'px';
      catcher.classList.remove('dim');
      placeCard(r);
    } else {
      spot.style.display = 'none';
      catcher.classList.add('dim'); // dim whole screen for centered steps
      placeCard(null);
    }
  }

  function placeCard(r) {
    const gap = 18; // room for the pointer between card and target
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let top;
    let left;
    let side = null; // which edge the pointer goes on
    if (!r) {
      top = (window.innerHeight - ch) / 2;
      left = (window.innerWidth - cw) / 2;
    } else {
      if (r.bottom + gap + ch <= window.innerHeight - 8) {
        top = r.bottom + gap;
        side = 'up'; // card below the target, pointer on its top edge
      } else if (r.top - gap - ch >= 8) {
        top = r.top - gap - ch;
        side = 'down';
      } else {
        top = Math.min(Math.max(8, r.bottom + gap), window.innerHeight - ch - 8);
        side = r.bottom < top ? 'up' : null; // squeezed: only point if honest
      }
      left = r.left + r.width / 2 - cw / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - cw - 8));
    }
    card.style.top = Math.max(8, top) + 'px';
    card.style.left = left + 'px';

    // Slide the pointer along the card's edge so it stays under the target
    // even when the card was clamped to the viewport. Kept clear of the
    // rounded corners, and hidden when it could not point truthfully.
    arrow.className = 'tour-arrow' + (side ? ' ' + side : '');
    if (!side) {
      arrow.style.display = 'none';
    } else {
      arrow.style.display = '';
      const targetMid = r.left + r.width / 2;
      const inset = 18;
      const x = Math.max(inset, Math.min(targetMid - left, cw - inset));
      arrow.style.left = x - 10 + 'px'; // 10 = half the triangle's width
    }
  }

  // Drop the gate step from the journey and advance to what follows it; used
  // when a PDF opens while the tour is paused on the gate.
  function resume() {
    const gateIdx = steps.findIndex((s) => s.gate);
    if (gateIdx >= 0) {
      steps.splice(gateIdx, 1); // the next step now sits at this index
      if (i > steps.length - 1) i = steps.length - 1;
    }
    render();
  }

  function render() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    const step = steps[i];
    // The opening step is a wide two-column modal; the rest are coachmarks.
    card.classList.toggle('with-art', !!step.art);
    card.classList.toggle('pro-step',!!step.pro);
    upgrade.hidden=!step.pro || subscriber;
    upgrade.href=proUpgradeUrl(step.feature || 'general','onboarding');
    h.textContent = step.title;
    if(step.pro){
      const badge=document.createElement('span');badge.className='tour-pro-badge';badge.textContent='PRO';
      h.append(' ',badge);
    }
    p.textContent = step.body;
    count.textContent = t('tourStep', [String(i + 1), String(steps.length)]);
    if (step.onShow) step.onShow();
    cleanup = step.onHide || null;

    // On the gate step the tour waits for a document; expose resume() so
    // onboardingPdfOpened() can continue the moment a file loads.
    pendingResume = step.gate ? resume : null;

    const first = i === 0;
    const last = i === steps.length - 1;
    secondary.textContent = t(first ? 'tourSkip' : 'tourBack');
    primary.textContent = first
      ? t('tourStart')
      : step.gate
        ? step.cta || t('tourOpenCta')
        : last
          ? step.cta || t('tourDone')
          : t('tourNext');

    // Card must be laid out before we can measure it for positioning.
    positionFor(step);
    requestAnimationFrame(() => positionFor(step));
  }

  function finish() {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* storage blocked — tour just won't be remembered */
    }
    active = false;
    pendingResume = null;
    if (cleanup) cleanup();
    catcher.remove();
    spot.remove();
    card.remove();
    window.removeEventListener('resize', onWin, true);
    window.removeEventListener('scroll', onWin, true);
    document.removeEventListener('keydown', onKey, true);
  }

  function onWin() {
    positionFor(steps[i]);
  }
  function onKey(e) {
    if (e.key === 'Escape') finish();
    else if (e.key === 'ArrowRight') primary.click();
    else if (e.key === 'ArrowLeft' && i > 0) secondary.click();
  }

  primary.addEventListener('click', () => {
    // The gate's button opens the file picker instead of advancing; the tour
    // resumes on its own once a document loads.
    if (steps[i].gate) {
      document.getElementById('btn-open')?.click();
      return;
    }
    if (i < steps.length - 1) {
      i++;
      render();
    } else {
      finish();
    }
  });
  secondary.addEventListener('click', () => {
    if (i === 0) finish();
    else {
      i--;
      render();
    }
  });
  close.addEventListener('click', finish);

  window.addEventListener('resize', onWin, true);
  window.addEventListener('scroll', onWin, true);
  document.addEventListener('keydown', onKey, true);
  render();
}

function div(cls) {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
function button(cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  return b;
}

