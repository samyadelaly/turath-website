#!/usr/bin/env node
/**
 * TURATH — mobile bottom stack (installed app only)
 *
 * Problem: on a phone the cards strip, the description and the dash row are three
 * separately positioned absolute elements. The description is bottom-pinned and grows
 * upward, so a longer text runs into the card strip (measured: 2px overlap at 5 lines,
 * 28.7px at 7 lines).
 *
 * Fix: keep every position exactly as it is, and lift the card strip by the amount the
 * description exceeds the standard 4-line height (69px = 4 x 17.25). Short text leaves
 * the cards at the standard height; longer text raises them; the dash row never moves.
 *
 * Scope: the installed app only (@media display-mode: standalone, portrait, <=1024px).
 * In a normal browser tab nothing is added to the cascade and the runtime is a no-op,
 * so the tab layout stays pixel-identical.
 *
 * Touches:
 *   - src/style.css            (canonical rule, compiled into the hashed stylesheet)
 *   - public/products/*.html   (inline style + runtime, so the change ships without a rebuild)
 *
 * Dash shape, width, count and the existing per-page clamps are NOT touched.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PRODUCTS = path.join(ROOT, 'public', 'products');

const MARKER = 'turath-bottom-stack';

const CSS = `
    /* ${MARKER}: installed app only. Cards rise by exactly the description's growth.
       -22px is the offset the page already applies (@media max-width:767px); it is kept
       verbatim so a short description renders exactly as it does today. */
    @media (display-mode: standalone) and (max-width: 1024px) and (orientation: portrait) {
      body:has(#product-gallery-thumbs) main > div #product-gallery-thumbs {
        transform: translate(-50%, calc(-22px - var(--turath-desc-extra, 0px))) !important;
      }
    }
`;

const SCRIPT = `
<script id="${MARKER}">
/* ${MARKER}: installed app only. Raises the card strip when the description grows past
   the standard 4-line height, and lets it sit back at the standard height when shorter.
   The dash row is never touched. No-op in a normal browser tab. */
(function () {
  var MQ = '(display-mode: standalone) and (max-width: 1024px) and (orientation: portrait)';
  var BASE = 69; /* px — 4 lines at 12.5px font / 1.38 line-height */
  var mq = window.matchMedia ? window.matchMedia(MQ) : null;

  function rootEl() { return document.querySelector('main > div'); }
  function descEl() { return document.getElementById('slider-desc'); }

  function sync() {
    var root = rootEl();
    var desc = descEl();
    if (!root || !desc) return;
    if (!mq || !mq.matches) {
      root.style.removeProperty('--turath-desc-extra');
      return;
    }
    var h = Math.round(desc.getBoundingClientRect().height * 100) / 100;
    var extra = h - BASE;
    if (!(extra > 0)) extra = 0;
    root.style.setProperty('--turath-desc-extra', extra + 'px');
  }

  function start() {
    sync();
    var desc = descEl();
    if (window.ResizeObserver && desc) {
      try { new ResizeObserver(sync).observe(desc); } catch (e) {}
    }
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
    /* the slider swaps the text without a resize */
    document.addEventListener('click', function () {
      setTimeout(sync, 60);
      setTimeout(sync, 320);
    }, true);
    document.addEventListener('keydown', function () { setTimeout(sync, 60); }, true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
  window.addEventListener('load', sync);
})();
</script>
`;

function patchPage(file) {
  const abs = path.join(PRODUCTS, file);
  let html = fs.readFileSync(abs, 'utf8');
  if (html.indexOf(MARKER) !== -1) return 'already patched';

  const styleOpen = html.indexOf('<style id="turath-product-gallery-css">');
  if (styleOpen === -1) return 'skipped: no gallery css block';
  const styleClose = html.indexOf('</style>', styleOpen);
  if (styleClose === -1) return 'skipped: unterminated style block';

  const bodyClose = html.lastIndexOf('</body>');
  if (bodyClose === -1) return 'skipped: no </body>';

  html = html.slice(0, styleClose) + CSS + html.slice(styleClose);
  const bodyClose2 = html.lastIndexOf('</body>');
  html = html.slice(0, bodyClose2) + SCRIPT + html.slice(bodyClose2);
  fs.writeFileSync(abs, html, 'utf8');
  return 'patched';
}

function patchSourceCss() {
  const cssPath = path.join(ROOT, 'src', 'style.css');
  let css = fs.readFileSync(cssPath, 'utf8');
  if (css.indexOf(MARKER) !== -1) return 'already patched';
  const anchor = 'body:has(#product-gallery-thumbs) main>div #product-gallery-thumbs{bottom:calc(96px + var(--turath-pwa-bottom))!important}';
  const rule = 'body:has(#product-gallery-thumbs) main>div #product-gallery-thumbs{transform:translate(-50%,calc(-22px - var(--turath-desc-extra, 0px)))!important}';
  if (css.indexOf(anchor) === -1) {
    // fall back: append inside a standalone block at the end of the file
    css += `\n/* ${MARKER} */\n@media (display-mode:standalone) and (max-width:1024px) and (orientation:portrait){${rule}}\n`;
  } else {
    css = css.replace(anchor, anchor + '\n/* ' + MARKER + ' */\n@media (display-mode:standalone) and (max-width:1024px) and (orientation:portrait){' + rule + '}');
  }
  fs.writeFileSync(cssPath, css, 'utf8');
  return 'patched';
}

const files = fs.readdirSync(PRODUCTS).filter(function (f) { return f.endsWith('.html'); });
const tally = {};
files.forEach(function (f) {
  const r = patchPage(f);
  tally[r] = (tally[r] || 0) + 1;
});
console.log('src/style.css:', patchSourceCss());
console.log('pages:', files.length, tally);
