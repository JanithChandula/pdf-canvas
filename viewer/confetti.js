// One-shot celebration for a moment the user actually earned.
//
// This used to fire at the end of the first-run tour, which rewarded clicking
// "Next" six times — nothing the user had accomplished. It now fires on the
// first successful Save, when their annotations become real, permanent page
// content in a file they own. That is the product's promise landing, and it
// is worth marking exactly once.

const KEY = 'pdfnt.celebrated.v1';

/** True the first time it is asked, false ever after. */
function firstTime() {
  try {
    if (localStorage.getItem(KEY)) return false;
    localStorage.setItem(KEY, '1');
    return true;
  } catch {
    return false; // storage blocked: skip rather than repeat every save
  }
}

/** Fire once, ever. Later saves are silent. */
export function celebrateFirstSave() {
  if (!firstTime()) return;
  fireConfetti();
}

/** Test hook: forget that it has fired. */
export function resetCelebration() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// A tiny dependency-free burst: colourful squares fired outward from the
// upper-middle, pulled down by gravity, fading over ~2.6s. The canvas removes
// itself when done, so it can outlive whatever triggered it.
export function fireConfetti(container = document.body) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'celebrate-confetti';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = () => window.innerWidth;
  const hh = () => window.innerHeight;
  canvas.width = w() * dpr;
  canvas.height = hh() * dpr;
  canvas.style.width = w() + 'px';
  canvas.style.height = hh() + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  container.appendChild(canvas);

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
  function frame(now) {
    if (!canvas.isConnected) return;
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
    if (t < DURATION && alive > 0) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
}
