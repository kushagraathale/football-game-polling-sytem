import { SCENES } from './scenes.js';

/**
 * The pitch is one photo-like render behind the page. A `.field` element marks the gap that the
 * pitch should fill, and everything with data-side/data-code inside it is pinned to that position.
 */
const backdrop = document.getElementById('scene');
const image = backdrop.querySelector('.scene-image');
let field = null;

const observer = new ResizeObserver(() => fit());
window.addEventListener('resize', () => fit());

/** Show a scene ('dusk', 'above', or null for the plain blurred one) behind the current page. */
export function showScene(name) {
  observer.disconnect();
  backdrop.dataset.scene = name ?? 'plain';
  field = name ? document.querySelector('.field') : null;
  if (!field) return;
  observer.observe(field);
  observer.observe(document.body);
  fit();
}

function fit() {
  if (!field?.isConnected) return;
  const scene = SCENES[backdrop.dataset.scene];
  const [left, top, right, bottom] = scene.bounds.map((n) => n / 100);
  const area = field.getBoundingClientRect();
  // Never let the pitch grow wider than its gap, or taller than it.
  const width = Math.min(area.width / (right - left), (area.height / (bottom - top)) * scene.ratio);
  const height = width / scene.ratio;
  const x = area.left + area.width / 2 - ((left + right) / 2) * width;
  const y = area.top + area.height / 2 - ((top + bottom) / 2) * height;
  const page = backdrop.getBoundingClientRect();

  image.style.width = `${width}px`;
  image.style.height = `${height}px`;
  image.style.transform = `translate(${x - page.left}px, ${y - page.top}px)`;

  for (const el of field.querySelectorAll('[data-code]')) {
    const [px, py] = scene[el.dataset.side][el.dataset.code];
    el.style.left = `${x + (px / 100) * width - area.left}px`;
    el.style.top = `${y + (py / 100) * height - area.top}px`;
  }
}
