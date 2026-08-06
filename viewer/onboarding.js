// First-run guided tour — dependency-free coachmarks. Dims the workspace,
// spotlights one target element per step, and shows a popover card with
// Back / Next and a step counter. Runs once, then remembers via localStorage.

const STORAGE_KEY = 'pdfnt.onboarded.v1';
let autoShown = false; // auto-trigger fires at most once per session
let active = false; // a tour is currently on screen
let pendingResume = null; // set while paused on the "open a file" gate step

const STEPS = [
  {
    title: 'Welcome to PDF Note Taker 👋',
    body: 'Turn any PDF into a notebook — handwrite, highlight, add notes and images, then save it all back into the file. Here’s a 30-second tour.',
    target: null, // centered welcome
  },
  {
    // Shown only when the tour starts with no PDF open (toolbar-icon launch).
    // The tour pauses here and resumes automatically once a file is opened.
    title: 'Open a PDF to begin',
    body: 'This is your workspace once a document is open. Click “Open a PDF” below to pick a file from your computer — the tour continues automatically once it loads.',
    target: () => document.getElementById('btn-open'),
    gate: true,
    cta: 'Open a PDF',
  },
  {
    title: 'Your annotation tools',
    body: 'Pen for handwriting, arrows to point things out, a highlighter, text notes, and an eraser. The colour and size next to them apply to the active tool.',
    target: () => document.getElementById('tool-group'),
  },
  {
    title: 'Stretch a page for notes',
    body: 'The signature feature: hover any page and press “+ margin” to widen it, opening blank space beside the text to write your notes in.',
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
    title: 'Add images',
    body: 'Insert screenshots or diagrams with the image button — or just drag-and-drop or paste them straight onto the page.',
    target: () => document.getElementById('btn-add-image'),
  },
  {
    title: 'Save into the PDF',
    body: 'When you’re done, Save bakes everything into the PDF file itself so it opens in any reader. Your work also auto-saves as a draft in this browser while you edit.',
    target: () => document.getElementById('btn-export'),
  },
  {
    title: 'You’re all set! 🎉',
    body: 'That’s the tour. Pick a tool and start marking up your PDF — your work saves automatically as you go. Happy annotating!',
    target: null, // centered send-off, bookending the welcome
    cta: 'Start annotating',
    confetti: true,
  },
];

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
  const close = div('tour-close');
  close.setAttribute('role', 'button');
  close.setAttribute('aria-label', 'Close tour');
  close.textContent = '✕';
  const h = document.createElement('h3');
  const p = document.createElement('p');
  const foot = div('tour-foot');
  const count = div('tour-count');
  const secondary = button('tour-btn secondary');
  const primary = button('tour-btn primary');
  foot.append(count, secondary, primary);
  card.append(close, h, p, foot);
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
    const gap = 14;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let top;
    let left;
    if (!r) {
      top = (window.innerHeight - ch) / 2;
      left = (window.innerWidth - cw) / 2;
    } else {
      if (r.bottom + gap + ch <= window.innerHeight - 8) top = r.bottom + gap;
      else if (r.top - gap - ch >= 8) top = r.top - gap - ch;
      else top = Math.min(Math.max(8, r.bottom + gap), window.innerHeight - ch - 8);
      left = r.left + r.width / 2 - cw / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - cw - 8));
    }
    card.style.top = Math.max(8, top) + 'px';
    card.style.left = left + 'px';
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
    h.textContent = step.title;
    p.textContent = step.body;
    count.textContent = `${i + 1} of ${steps.length}`;
    if (step.onShow) step.onShow();
    cleanup = step.onHide || null;

    // On the gate step the tour waits for a document; expose resume() so
    // onboardingPdfOpened() can continue the moment a file loads.
    pendingResume = step.gate ? resume : null;

    const first = i === 0;
    const last = i === steps.length - 1;
    secondary.textContent = first ? 'Skip' : 'Back';
    primary.textContent = first
      ? 'Show me around'
      : step.gate
        ? step.cta || 'Open a PDF'
        : last
          ? step.cta || 'Done'
          : 'Next';

    if (step.confetti) fireConfetti();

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

// A tiny dependency-free confetti burst: colourful squares fired outward from
// the upper-middle, pulled down by gravity, fading over ~2.6s. The canvas
// removes itself when done (or when no particles remain), so it can outlive
// the card gracefully as the user starts working.
function fireConfetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'tour-confetti';
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = () => window.innerWidth;
  const hh = () => window.innerHeight;
  canvas.width = w() * dpr;
  canvas.height = hh() * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  document.body.appendChild(canvas);

  const colors = ['#3b82f6', '#ef4444', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#eab308'];
  const cx = w() / 2;
  const cy = hh() * 0.4;
  const parts = Array.from({ length: 150 }, (_, i) => {
    const a = Math.random() * Math.PI * 2;
    const speed = 4 + Math.random() * 8;
    return {
      x: cx,
      y: cy,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 6, // biased upward, then gravity takes over
      size: 5 + Math.random() * 6,
      color: colors[i % colors.length],
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 0.35,
    };
  });

  const start = performance.now();
  const DURATION = 2600;
  let raf = 0;
  function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, w(), hh());
    let alive = 0;
    const alpha = Math.max(0, 1 - t / DURATION);
    for (const p of parts) {
      p.vy += 0.18; // gravity
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      if (alpha <= 0 || p.y > hh() + 40) continue;
      alive++;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    if (t < DURATION && alive > 0) raf = requestAnimationFrame(frame);
    else canvas.remove();
  }
  raf = requestAnimationFrame(frame);
}
