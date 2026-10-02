// First-run guided tour — dependency-free coachmarks. Dims the workspace,
// spotlights one target element per step, and shows a popover card with
// Back / Next and a step counter. Runs once, then remembers via localStorage.

import { t } from './i18n.js';

const STORAGE_KEY = 'pdfnt.onboarded.v1';
let autoShown = false; // auto-trigger fires at most once per session
let active = false; // a tour is currently on screen
let pendingResume = null; // set while paused on the "open a file" gate step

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
    title: t('tourEndTitle'),
    body: t('tourEndBody'),
    target: null, // centered send-off, bookending the welcome
    cta: t('tourEndCta'),
  },
];

/**
 * Welcome-modal artwork: the document orbited by the things you can put on
 * it. Drawn inline rather than shipped as a PNG — it is flat vector art, so
 * an SVG stays crisp at any size and costs ~3 KB instead of ~1 MB in the
 * package. Palette matches the extension icon (tools/make-icons.html).
 */
function welcomeArt() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 300 340');
  s.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `
    <rect width="300" height="340" fill="#152663"/>
    <g fill="none" stroke="#0d1c4d" stroke-width="1.2">
      <ellipse cx="150" cy="170" rx="58" ry="56"/>
      <ellipse cx="150" cy="170" rx="104" ry="100"/>
      <ellipse cx="150" cy="170" rx="146" ry="141"/>
    </g>
    <g stroke="#0f1f52" stroke-width="2.2" stroke-linejoin="round">
      <!-- the document itself -->
      <path d="M126 128h34l16 16v54a4 4 0 0 1-4 4h-46a4 4 0 0 1-4-4v-66a4 4 0 0 1 4-4z" fill="#4f8ef7"/>
      <path d="M160 128v16h16" fill="#9dc2fb"/>
    </g>
    <text x="150" y="180" text-anchor="middle" fill="#fff"
          font-family="system-ui, sans-serif" font-size="21" font-weight="700">PDF</text>

    <g stroke="#0f1f52" stroke-width="2.2" stroke-linejoin="round">
      <!-- sticky note -->
      <path d="M26 148h44v34l-10 10H26z" fill="#f6c945"/>
      <g stroke="#0f1f52" stroke-width="2" stroke-linecap="round">
        <path d="M36 158h24M36 166h24M36 174h14"/>
      </g>
      <!-- image tile -->
      <rect x="24" y="228" width="52" height="44" rx="5" fill="#f4f5f7"/>
      <path d="M30 264l14-16 10 10 8-8 12 14z" fill="#4f8ef7"/>
      <circle cx="62" cy="242" r="5" fill="#f7a83c"/>
      <!-- text page -->
      <path d="M232 82h30l14 14v44a4 4 0 0 1-4 4h-40a4 4 0 0 1-4-4V86a4 4 0 0 1 4-4z" fill="#f4f5f7"/>
      <g stroke="#4f8ef7" stroke-width="2.4" stroke-linecap="round">
        <path d="M240 100h28M240 108h28"/>
      </g>
      <rect x="240" y="116" width="20" height="8" rx="2" fill="#f6c945"/>
      <!-- highlighter -->
      <path d="M258 214l16-10 14 22-16 10z" fill="#f6b323"/>
      <path d="M272 236l16-10 8 12-16 10z" fill="#2b2b31"/>
      <!-- pen -->
      <path d="M212 24l20-12 10 16-20 12z" fill="#fff"/>
      <path d="M202 30l10-6 6 10-12 4z" fill="#f6c945"/>
      <!-- marker -->
      <path d="M160 220l22-14 10 16-22 14z" fill="#8b5cf6"/>
      <path d="M158 236l6-10 8 12-8 4z" fill="#2b2b31"/>
      <!-- planets -->
      <circle cx="52" cy="40" r="24" fill="#4f8ef7"/>
      <path d="M40 26c8 4 6 12 14 12s10-6 16-2M36 48c10-2 12 6 22 4" stroke="#43b581" stroke-width="7" fill="none" stroke-linecap="round"/>
      <circle cx="52" cy="40" r="24" fill="none"/>
      <circle cx="246" cy="286" r="27" fill="#4f8ef7"/>
      <path d="M232 272c8 4 8 12 16 12s10-6 18-2M228 296c10-2 14 6 24 4" stroke="#43b581" stroke-width="7.5" fill="none" stroke-linecap="round"/>
      <circle cx="246" cy="286" r="27" fill="none"/>
      <!-- ringed planet -->
      <circle cx="122" cy="300" r="17" fill="#5bc45b"/>
      <ellipse cx="122" cy="300" rx="27" ry="9" fill="none"/>
      <!-- coin -->
      <ellipse cx="196" cy="112" rx="16" ry="17" fill="#f6c945"/>
      <ellipse cx="192" cy="112" rx="12" ry="13" fill="none" stroke-width="1.8"/>
      <text x="192" y="118" text-anchor="middle" fill="#0f1f52"
            font-family="system-ui, sans-serif" font-size="13" font-weight="700"
            stroke="none">T</text>
    </g>

    <g fill="#8b5cf6">
      <path d="M108 92l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/>
      <path d="M254 190l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z"/>
    </g>
    <path d="M52 306l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z" fill="#fff"/>
    <circle cx="70" cy="160" r="5" fill="#4f8ef7"/>
    <circle cx="258" cy="158" r="5" fill="#fff"/>
    <circle cx="152" cy="36" r="4" fill="#43b581"/>
    <circle cx="100" cy="246" r="4" fill="#43b581"/>
    <circle cx="200" cy="308" r="5" fill="#4f8ef7"/>
  `;
  return s;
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
  foot.append(count, secondary, primary);
  main.append(h, p, foot);
  card.append(arrow, art, main, close);
  document.body.append(catcher, spot, card);

  let i = 0;
  let cleanup = null;

  function positionFor(step) {
    const target =
      typeof step.target === 'function' ? step.target() : null;
    if (target) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
    h.textContent = step.title;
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

