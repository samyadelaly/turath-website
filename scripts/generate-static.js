import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { loadMergedCatalog } from './lib/product-catalog-loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const BASE_URL = 'https://www.turath-egypt.com';

const publicDir = path.join(rootDir, 'public');
const productsOutputDir = path.join(publicDir, 'products');
const distDir = path.join(rootDir, 'dist');
const distProductsOutputDir = path.join(distDir, 'products');
const productsDataPath = path.join(rootDir, 'data', 'products.json');

// Mobile, installed app only: the card strip rises by exactly the amount the description
// grows past the standard four lines, and sits back at the standard height when shorter.
// Position only: the dash row, its width, its count and the text are untouched, and the
// rule is inert in a normal browser tab. Appended to every generated product page so a
// rebuild cannot drop it.
const MOBILE_BOTTOM_STACK_CSS = `/* turath-bottom-stack: installed app only. Cards rise by exactly the description's growth.
       -22px is the offset the page already applies (@media max-width:767px); it is kept
       verbatim so a short description renders exactly as it does today. */
    @media (display-mode: standalone) and (max-width: 1024px) and (orientation: portrait) {
      body:has(#product-gallery-thumbs) main > div #product-gallery-thumbs {
        transform: translate(-50%, calc(-22px - var(--turath-desc-extra, 0px))) !important;
      }
    }`;
const MOBILE_BOTTOM_STACK_JS = `/* turath-bottom-stack: installed app only. Raises the card strip when the description grows past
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
})();`;
function appendMobileBottomStack(html) {
  if (html.includes('id="turath-bottom-stack"')) return html;
  const styleTag = `<style id="turath-bottom-stack-css">${MOBILE_BOTTOM_STACK_CSS}</style>`;
  const scriptTag = `<script id="turath-bottom-stack">${MOBILE_BOTTOM_STACK_JS}</script>`;
  return html.replace('</body>', `${styleTag}\n${scriptTag}\n</body>`);
}

// Ensure output directories exist
fs.mkdirSync(productsOutputDir, { recursive: true });
if (fs.existsSync(distDir)) {
  fs.mkdirSync(distProductsOutputDir, { recursive: true });
}

// Extract actual compiled CSS asset path produced by Vite from dist/index.html
const distIndexHtmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(distIndexHtmlPath)) {
  console.error('\n[FATAL ERROR] dist/index.html not found! Vite build must complete successfully before running generate-static.js.\n');
  process.exit(1);
}

const distIndexHtml = fs.readFileSync(distIndexHtmlPath, 'utf8');
const cssLinkMatch = distIndexHtml.match(/<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']*style-[^"']+\.css)["'][^>]*>/i)
  || distIndexHtml.match(/<link\s+[^>]*href=["']([^"']*style-[^"']+\.css)["'][^>]*rel=["']stylesheet["'][^>]*>/i);

if (!cssLinkMatch || !cssLinkMatch[1]) {
  console.error('\n[FATAL ERROR] Could not find a valid compiled CSS stylesheet link (style-*.css) in dist/index.html!\n');
  process.exit(1);
}

const rawCssHref = cssLinkMatch[1];
const compiledCssFileName = path.basename(rawCssHref);
const physicalCssPath = path.join(distDir, 'assets', compiledCssFileName);

if (!fs.existsSync(physicalCssPath)) {
  console.error(`\n[FATAL ERROR] Extracted CSS asset file "${compiledCssFileName}" does not exist in ${path.join(distDir, 'assets')}!\n`);
  process.exit(1);
}

console.log(`[generate-static] Successfully resolved compiled CSS from dist/index.html: ${compiledCssFileName}`);


function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, ' ')
    .trim();
}

// Manufacturing and delivery are two separate facts the owner states once per product
// page: the making takes 10 to 25 days, and delivery is quoted by destination because
// TURATH ships worldwide. The line is appended only when it is not already there, so a
// page can never carry it twice.
const MANUFACTURING_DELIVERY_EN = 'Manufacturing time is 10 to 25 days. Delivery is quoted by destination; we ship worldwide.';
const MANUFACTURING_DELIVERY_AR = 'مدة التصنيع من ١٠ إلى ٢٥ يوم. التوصيل بيتحدد حسب المكان، وبنشحن لكل أنحاء العالم.';

function withManufacturingAndDelivery(description, closingLine) {
  const text = String(description || '').trim();
  if (!text) return closingLine;
  if (text.includes(closingLine)) return text;
  return `${text} ${closingLine}`;
}

// Meta descriptions are built from whole sentences. A description that stops at a
// comma reads as broken in search results, so the first sentence is always kept
// intact and further sentences are added only while they still fit the limit.
function buildMetaDescription(text, limit = 160) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const sentences = normalized.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [normalized];
  let result = '';
  for (const sentence of sentences) {
    const next = (result ? result + ' ' : '') + sentence.trim();
    if (result && next.length > limit) break;
    result = next;
    if (result.length >= limit) break;
  }
  return result || normalized;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath.split('?')[0]).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.gif':
      return 'image/gif';
    case '.jpg':
    case '.jpeg':
    default:
      return 'image/jpeg';
  }
}

// ---------------------------------------------------------------------------
// Product page payload helpers
//
// Product pages are generated from a category page, so they used to inherit the
// category's whole inline data set: sliderData / masterpiecesData / filmsData and
// __turathCatalog (up to ~125 KB of a ~200 KB page, repeated on every product URL).
// Each product page now keeps only its own record; the rest of the collection is
// written once per category to /data/<slug>-slides.json and fetched only when a
// visitor actually asks for another product.
// ---------------------------------------------------------------------------
const SLIDE_DECL_PATTERNS = [
  /const\s+sliderData\s*=/,
  /const\s+masterpiecesData\s*=/,
  /const\s+filmsData\s*=/
];

function findJsArrayLiteral(html, declPattern) {
  const match = declPattern.exec(html);
  if (!match) return null;
  const nameMatch = /(?:const|var|let)\s+([A-Za-z_$][\w$]*)\s*=/.exec(match[0]);
  const literalStart = match.index + match[0].length;
  if (!/^\s*\[/.test(html.slice(literalStart, literalStart + 40))) return null;
  const start = html.indexOf('[', literalStart);
  if (start < 0) return null;
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return { name: nameMatch ? nameMatch[1] : '', start, end: i + 1, text: html.slice(start, i + 1) };
      }
    }
  }
  return null;
}

function parseJsArrayLiteral(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch (error) { /* fall through to the JS parser */ }
  try { return vm.runInNewContext('(' + text + ')'); } catch (error) { return null; }
}

function pruneCatalogToActiveItems(html, activeItems, label) {
  const literal = findJsArrayLiteral(html, /var\s+__turathCatalog\s*=/);
  if (!literal) return html;
  const entries = parseJsArrayLiteral(literal.text);
  if (!Array.isArray(entries)) {
    throw new Error('[generate-static] Could not parse __turathCatalog in ' + label);
  }
  const activeIds = new Set((activeItems || []).map(item => item && item.id).filter(Boolean));
  const activeSheetIds = new Set((activeItems || []).map(item => item && item.sheetProductId).filter(Boolean));
  const filtered = entries.filter(entry => entry && (
    activeIds.has(entry.id) ||
    activeSheetIds.has(entry.id) ||
    (entry.sheetProductId && activeSheetIds.has(entry.sheetProductId))
  ));
  if (filtered.length !== entries.length) {
    console.log('[generate-static] Removed ' + (entries.length - filtered.length) + ' retired __turathCatalog entr' +
      (entries.length - filtered.length === 1 ? 'y' : 'ies') + ' from ' + label);
    return html.slice(0, literal.start) + JSON.stringify(filtered) + html.slice(literal.end);
  }
  return html;
}

function mergeApprovedCopyIntoSlides(slides, catalogItems, categorySlug, requireAll = true) {
  const byId = new Map((catalogItems || []).filter(item => item && item.id).map(item => [item.id, item]));
  const bySheetId = new Map((catalogItems || []).filter(item => item && item.sheetProductId).map(item => [item.sheetProductId, item]));
  const matched = new Set();

  const merged = slides.map(slide => {
    if (!slide) return slide;
    const product = byId.get(slide.id)
      || (slide.sheetProductId && bySheetId.get(slide.sheetProductId));
    if (!product) return slide;
    matched.add(product.id);

    const title = product.title || slide.titleEn || slide.title || '';
    const titleAr = product.titleAr || slide.titleAr || '';
    const description = product.description || product.desc || slide.descEn || slide.desc || '';
    const descriptionAr = product.descriptionAr || product.descAr || slide.descAr || slide.descriptionAr || '';

    return {
      ...slide,
      title,
      titleEn: title,
      titleAr,
      desc: description,
      description,
      descEn: description,
      descriptionEn: description,
      descAr: descriptionAr,
      descriptionAr
    };
  });

  if (requireAll) {
    const missing = (catalogItems || []).filter(item => item && item.id && !matched.has(item.id)).map(item => item.id);
    if (missing.length) {
      throw new Error('[generate-static] Visible slide copy sync mismatch for ' + categorySlug + ': ' + missing.join(', '));
    }
  }
  return merged;
}

// Update only the text fields in the category's existing data arrays. All image,
// desktop image, gallery, ordering, and navigation fields remain exactly as authored.
function syncCategoryVisibleCopy(html, catalogItems, categorySlug) {
  if (categorySlug === 'action') return html;

  let slideDecl = null;
  for (const pattern of SLIDE_DECL_PATTERNS) {
    slideDecl = findJsArrayLiteral(html, pattern);
    if (slideDecl) break;
  }
  if (!slideDecl) {
    throw new Error('[generate-static] Missing visible slide data in ' + categorySlug);
  }

  const slides = parseJsArrayLiteral(slideDecl.text);
  if (!Array.isArray(slides)) {
    throw new Error('[generate-static] Invalid visible slide data in ' + categorySlug);
  }
  const syncedSlides = mergeApprovedCopyIntoSlides(slides, catalogItems, categorySlug, true);
  html = html.slice(0, slideDecl.start) + JSON.stringify(syncedSlides) + html.slice(slideDecl.end);

  // Keep the auxiliary catalog in step with the visible slides as well.
  const catalogDecl = findJsArrayLiteral(html, /var\s+__turathCatalog\s*=/);
  if (catalogDecl) {
    const catalog = parseJsArrayLiteral(catalogDecl.text);
    if (Array.isArray(catalog)) {
      const syncedCatalog = mergeApprovedCopyIntoSlides(catalog, catalogItems, categorySlug, false);
      html = html.slice(0, catalogDecl.start) + JSON.stringify(syncedCatalog) + html.slice(catalogDecl.end);
    }
  }
  return html;
}

function writeCategoryDataFiles(slug, inherited) {
  const payload = JSON.stringify({
    category: slug,
    count: inherited.items.length,
    items: inherited.items,
    catalog: inherited.catalog || []
  });
  const targets = [path.join(publicDir, 'data')];
  if (fs.existsSync(distDir)) targets.push(path.join(distDir, 'data'));
  for (const dir of targets) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${slug}-slides.json`), payload, 'utf8');
  }
}

function buildProductDataBootstrap({ productId, categorySlug, slideCount }) {
  return `
  <script>
    /* TURATH product page payload: only this product's record is inlined.
       The rest of the collection is fetched on demand from the category payload. */
    window.__TURATH_PAGE = {
      productId: ${JSON.stringify(productId)},
      categorySlug: ${JSON.stringify(categorySlug)},
      categoryDataUrl: ${JSON.stringify(`/data/${categorySlug}-slides.json`)},
      slideCount: ${Number(slideCount) || 0}
    };
    var __turathSlideCount = window.__TURATH_PAGE.slideCount;
    window.__turathEnsureCategoryData = function () {
      if (window.__turathCategoryPromise) return window.__turathCategoryPromise;
      window.__turathCategoryPromise = fetch(window.__TURATH_PAGE.categoryDataUrl, { credentials: 'same-origin' })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) {
          if (!payload || !Array.isArray(payload.items) || payload.items.length < 2) return false;
          if (typeof sliderData === 'undefined' || !sliderData || typeof sliderData.splice !== 'function') return false;
          sliderData.splice(0, sliderData.length);
          payload.items.forEach(function (entry) { sliderData.push(entry); });
          if (Array.isArray(payload.catalog) && typeof __turathCatalog !== 'undefined' && __turathCatalog) {
            __turathCatalog.length = 0;
            payload.catalog.forEach(function (entry) { __turathCatalog.push(entry); });
          }
          return true;
        })
        .catch(function () { return false; });
      return window.__turathCategoryPromise;
    };
    (function restoreRequestedProduct() {
      try {
        var params = new URLSearchParams(window.location.search);
        var requested = params.get('product') || params.get('item');
        if (!requested) return;
        if (requested.toLowerCase() === window.__TURATH_PAGE.productId.toLowerCase()) return;
        var numbered = /-item-(\\d+)$/i.exec(requested);
        var target = numbered ? parseInt(numbered[1], 10) - 1 : parseInt(requested, 10) - 1;
        if (isNaN(target) || target < 0) return;
        window.addEventListener('load', function () {
          window.__turathEnsureCategoryData().then(function (loaded) {
            if (!loaded || target >= sliderData.length) return;
            var ownIndex = sliderData.findIndex(function (entry) { return entry && entry.id === window.__TURATH_PAGE.productId; });
            if (ownIndex >= 0) currentIndex = ownIndex;
            updateSlider(target);
          });
        });
      } catch (error) { /* the page still shows its own product */ }
    })();
  </script>`;
}

function buildTrimmedProductPage(html, inherited, item, index, cat) {
  const own = inherited.items.find((entry) => entry && (
    entry.id === item.id || (item.sheetProductId && entry.sheetProductId === item.sheetProductId)
  )) || inherited.items[index];
  if (!own) return html;

  let output = html;
  const declPattern = new RegExp(`const\\s+${inherited.declName}\\s*=`);
  const slideLiteral = findJsArrayLiteral(output, declPattern);
  if (!slideLiteral) return html;

  const scriptStart = output.lastIndexOf('<script', slideLiteral.start);
  if (scriptStart >= 0) {
    output = output.slice(0, scriptStart)
      + buildProductDataBootstrap({ productId: item.id, categorySlug: cat.slug, slideCount: inherited.items.length })
      + '\n  ' + output.slice(scriptStart);
  }

  const slideAfterBootstrap = findJsArrayLiteral(output, declPattern);
  if (slideAfterBootstrap) {
    output = output.slice(0, slideAfterBootstrap.start)
      + '[' + JSON.stringify(own) + ']'
      + output.slice(slideAfterBootstrap.end);
  }

  const catalogLiteral = findJsArrayLiteral(output, /var\s+__turathCatalog\s*=/);
  if (catalogLiteral) {
    const ownCatalog = Array.isArray(inherited.catalog)
      ? (inherited.catalog.find((entry) => entry && entry.id === item.id) || inherited.catalog[index] || null)
      : null;
    output = output.slice(0, catalogLiteral.start)
      + (ownCatalog ? '[' + JSON.stringify(ownCatalog) + ']' : '[]')
      + output.slice(catalogLiteral.end);
  }

  const hasDashLoop = output.includes('sliderData.forEach((_, idx) => {');
  // Keep the dash row identical: one dash per product in the collection, not per inlined record.
  output = output.replace(
    'sliderData.forEach((_, idx) => {',
    "const __turathDashCount = (typeof __turathSlideCount === 'number' && __turathSlideCount > 0) ? __turathSlideCount : sliderData.length;\n    Array.from({ length: __turathDashCount }).forEach((_, idx) => {"
  );

  // A dash that points outside the inlined record loads the rest of the collection on demand.
  output = output.replace(
    "dash.addEventListener('click', () => updateSlider(idx));",
    `dash.addEventListener('click', () => {
        if (idx === currentIndex) return;
        if (sliderData[idx]) { updateSlider(idx); return; }
        if (typeof window.__turathEnsureCategoryData !== 'function') return;
        window.__turathEnsureCategoryData().then((loaded) => {
          if (!loaded) return;
          const ownIndex = sliderData.findIndex((entry) => entry && entry.id === window.__TURATH_PAGE.productId);
          if (ownIndex >= 0) currentIndex = ownIndex;
          updateSlider(idx);
        });
      });`
  );

  // Never rewrite the pre-rendered neighbour links from a one-record array.
  output = output.replace(
    'if (__catalogArr && __catalogArr.length) {',
    'if (__catalogArr && __catalogArr.length > 1) {'
  );

  if (hasDashLoop && !output.includes('__turathDashCount')) {
    throw new Error(`[generate-static] Product page dash guard did not apply for ${item.id}`);
  }
  if (hasDashLoop && !output.includes('__turathEnsureCategoryData().then')) {
    throw new Error(`[generate-static] Product page lazy loader did not attach for ${item.id}`);
  }

  return output;
}

function demoteExtraH1Headings(html) {
  return html.replace(/<h1(\s[^>]*)?>([\s\S]*?)<\/h1>/gi, (match, attrs, inner) => {
    if (attrs && /id\s*=\s*["']slider-title["']/i.test(attrs)) return match;
    return `<h2${attrs || ''}>${inner}</h2>`;
  });
}

// Categories definitions matching all HTML pages and metadata
const CATEGORIES = [
  {
    slug: 'lighting',
    file: 'lighting.html',
    title: 'Lighting Fixtures',
    titleAr: 'وحدات إضاءة وثريات نحاسية فاخرة',
  },
  {
    slug: 'mirrors',
    file: 'mirrors.html',
    title: 'Brass & Copper Mirrors',
    titleAr: 'مرايا من النحاس الأصفر والأحمر',
  },
  {
    slug: 'tables',
    file: 'tables.html',
    title: 'Tables & Consoles',
    titleAr: 'طاولات وكونسول نحاسي فاخر',
  },
  {
    slug: 'handles',
    file: 'handles.html',
    title: 'Bespoke Brass Handles',
    titleAr: 'مقابض أبواب نحاسية فاخرة',
  },
  {
    slug: 'handrails',
    file: 'handrails.html',
    title: 'Custom Handrails',
    titleAr: 'درابزين سلالم نحاسي مخصص',
  },
  {
    slug: 'decor',
    file: 'decor.html',
    title: 'Decorative Objects',
    titleAr: 'تحف وصواني ديكور نحاسية',
  },
  {
    slug: 'wall-art',
    file: 'wall-art.html',
    title: 'Brass & Copper Wall Art',
    titleAr: 'لوحات جدارية من النحاس الأصفر والأحمر',
  },
  {
    slug: 'partitions',
    file: 'partitions.html',
    title: 'Partitions & Bookcases',
    titleAr: 'قواطع ومكتبات نحاسية',
  },
  {
    slug: 'tableware',
    file: 'tableware.html',
    title: 'Luxury Tableware',
    titleAr: 'أدوات مائدة وأواني ضيافة نحاسية',
  },
  {
    slug: 'masterpieces',
    file: 'masterpieces.html',
    title: 'Signature Masterpieces',
    titleAr: 'روائع نحاسية فنية نادرة',
  },
  {
    slug: 'action',
    file: 'action.html',
    title: 'Turath in Action',
    titleAr: 'حرفية النحاس في ورشة تراث',
  }
];

if (!fs.existsSync(productsDataPath)) {
  console.error(`Error: Products data file not found at ${productsDataPath}`);
  process.exit(1);
}

const productsData = loadMergedCatalog(rootDir);

function sanitizeUnsupportedMaterialClaims(value) {
  return String(value || '')
    .replace(/\b99\.9%\s*(?:pure\s*)?(?:red\s*)?copper\b/gi, 'Red Copper')
    .replace(/\bhigh[-\s]?purity\s+brass\b/gi, 'Yellow Brass')
    .replace(/\bbrass\s*\(\s*CuZn40\s*\)/gi, 'Yellow Brass')
    .replace(/\s*\(\s*CuZn40\s*\)/gi, '')
    .replace(/\s*\(\s*99\.9%\s*\)/gi, '')
    .replace(/\b(?:pure|solid)\s+(?:pure\s+)?(?:red\s+)?copper\b/gi, 'Red Copper')
    .replace(/\b(?:pure|solid)\s+brass\b/gi, 'Yellow Brass')
    .replace(/نحاس\s+أصفر\s+عالي\s+النقاء(?:\s*100\s*%?)?/g, 'نحاس أصفر')
    .replace(/نحاس\s+أحمر\s+عالي\s+النقاء(?:\s*100\s*%?)?/g, 'نحاس أحمر')
    .replace(/نحاس خالص/g, 'نحاس')
    .replace(/نحاس أحمر نقي/g, 'نحاس أحمر')
    .replace(/النحاس الأصفر المصمت|نحاس أصفر مصمت/g, 'النحاس الأصفر')
    .replace(/النحاس الأحمر المصمت|نحاس أحمر مصمت/g, 'النحاس الأحمر')
    .replace(/\s*مصمت(?:\s*100\s*%?)?/g, '')
    .replace(/\s*100\s*%\s+(?=(?:pure|solid|real|brass|copper|red\s+copper|yellow\s+brass|نحاس|مصمت|خالص|نقي|أصفر|أحمر|يدوي|طبيعي))/gi, ' ')
    .replace(/عضوي(?:ة)?/g, 'انسيابي')
    .replace(/قرصة زجاجية/g, 'سطح زجاجي')
    .replace(/القاهرة التاريخية/g, 'الجمالية، القاهرة')
    .replace(/القاهرة المعز/g, 'القاهرة')
    .replace(/Historic Cairo/gi, 'El-Gamaliya, Cairo');
}

function sanitizeObjectStrings(value) {
  if (Array.isArray(value)) {
    value.forEach(sanitizeObjectStrings);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (typeof value[key] === 'string') {
      value[key] = sanitizeUnsupportedMaterialClaims(value[key]);
    } else {
      sanitizeObjectStrings(value[key]);
    }
  }
}

function isGenericArabicDescription(value) {
  return /تقوم فكرة|يرتكز تصميم|تتميز هذه القطعة بتفاصيل|تتميز هذه الوحدة بتفاصيل|تقدم هذه القطعة|يرتكز هذا العمل|تتميز هذه المرآة بتكوين|يتميز هذا الدرابزين بتفاصيل|تتميز هذه القطعة من الإضاءة/.test(String(value || ''));
}

function isGenericProductDescription(value) {
  return /defined by|defining feature of this|design details of|design centres on|brings together the design details|created as a distinctive lighting piece|hand-made brass-framed mirror, made to order|made to order in any size you need|this mirror centres on|this mirror design centres on|this table or console is distinguished by|this balustrade design is distinguished|this door pull is distinguished|this screen or shelving design is distinguished|this signature piece is distinguished|this featured turath design defined|this handcrafted decorative object defined|this interior feature defined|this tableware design defined|this wall piece is distinguished/i.test(String(value || ''));
}

function isSubstantiveLegacyDescription(value) {
  const description = sanitizeUnsupportedMaterialClaims(value).trim();
  if (description.length < 70) return false;
  if (/hand-made brass-framed mirror, made to order|hand-forged brass (?:ceiling light|chandelier|wall light), made to order|made to order in any size you need/i.test(description)) return false;
  return true;
}

sanitizeObjectStrings(productsData);

// Re-read the two source files by stable ID, but apply the approved terminology
// sanitizer to their descriptions. This preserves the author's wording otherwise
// while removing unverified purity and outdated-location claims before output.
const approvedDescriptions = (() => {
  const rawByKey = new Map();
  const collect = (items) => {
    for (const item of items || []) {
      if (!item || !item.id) continue;
      const en = sanitizeUnsupportedMaterialClaims(item.description || item.desc || '').trim();
      const ar = sanitizeUnsupportedMaterialClaims(item.descriptionAr || item.descAr || '').trim();
      if (en || ar) rawByKey.set(item.sheetProductId || item.id, { en, ar });
    }
  };
  for (const file of ['products.json', 'generated-products.json']) {
    const filePath = path.join(rootDir, 'data', file);
    if (!fs.existsSync(filePath)) continue;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    for (const category of Object.values(data.categories || {})) collect(category.items);
    collect(data.items);
  }
  const map = new Map();
  for (const category of Object.values(productsData.categories || {})) {
    for (const item of category.items || []) {
      if (!item || !item.id) continue;
      const entry = rawByKey.get(item.sheetProductId || item.id) || rawByKey.get(item.id);
      if (entry) map.set(item.id, entry);
    }
  }
  return map;
})();

// Use the maintained Arabic catalogue for product-specific descriptions, matched only
// by stable product ID. Ignore retired rows naturally because they are absent from the
// active merged catalogue; never import the catalogue's unverified specifications.
function parseCsvRows(input) {
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(value); value = ''; }
    else if (ch === '\n') { row.push(value.replace(/\r$/, '')); rows.push(row); row = []; value = ''; }
    else value += ch;
  }
  if (value || row.length) { row.push(value.replace(/\r$/, '')); rows.push(row); }
  return rows;
}

function loadCuratedArabicDescriptions() {
  const csvPath = path.join(rootDir, 'تراث_كتالوج_المنتجات_العربي.csv');
  if (!fs.existsSync(csvPath)) return new Map();
  const rows = parseCsvRows(fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, ''));
  const headers = (rows.shift() || []).map(value => value.trim());
  const idIndex = headers.indexOf('معرف المنتج');
  const descriptionIndex = headers.indexOf('الوصف');
  if (idIndex < 0 || descriptionIndex < 0) return new Map();
  const descriptions = new Map();
  for (const row of rows) {
    const id = String(row[idIndex] || '').trim();
    const description = String(row[descriptionIndex] || '').trim();
    if (id && description && !descriptions.has(id)) descriptions.set(id, sanitizeUnsupportedMaterialClaims(description));
  }
  return descriptions;
}

const curatedArabicDescriptions = loadCuratedArabicDescriptions();
let curatedArabicDescriptionCount = 0;
for (const [categorySlug, category] of Object.entries(productsData.categories || {})) {
  if (categorySlug === 'action') continue;
  for (const product of category.items || []) {
    const curated = curatedArabicDescriptions.get(product.id);
    const dataArabic = String(product.descriptionAr || product.descAr || '').trim();
    // The approved Arabic in the product data is the source of truth; the curated
    // catalogue is only a fallback for products whose data carries no usable Arabic.
    if (curated && !product.isAutoGenerated && (!dataArabic || isGenericArabicDescription(dataArabic))) {
      product.descriptionAr = curated;
      curatedArabicDescriptionCount++;
    }
  }
}
console.log(`[generate-static] Applied ${curatedArabicDescriptionCount} ID-matched Arabic product descriptions; retired catalogue rows were ignored.`);

function preserveCategorySeoMetadata(html) {
  // Category pages retain their own canonical/title/description. Product-specific
  // metadata lives on the dedicated /products/<id>/ SSG page instead.
  const guard = `if (!item) return;
      if (window.history && window.history.replaceState && item.id) {
        var selectedUrl = new URL(window.location.href);
        selectedUrl.searchParams.set('product', item.id);
        window.history.replaceState({ productId: item.id }, '', selectedUrl.toString());
      }
      return;`;
  return html.replace(
    /function\s+updateTurathDynamicMeta\s*\(\s*item\s*\)\s*\{\s*if\s*\(!item\)\s*return;/,
    `function updateTurathDynamicMeta(item) {
      ${guard}`
  );
}

function rebuildCategoryCollectionSchema(html, cat, catItems, isArabic = false) {
  if (cat.slug === 'action') return html;

  const schemaMatch = html.match(/<!-- CollectionPage[\s\S]*?<script type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  if (!schemaMatch) {
    throw new Error('[generate-static] Missing CollectionPage JSON-LD in ' + cat.file + (isArabic ? '-ar' : ''));
  }

  let schema;
  try {
    schema = JSON.parse(schemaMatch[1].trim());
  } catch (error) {
    throw new Error('[generate-static] Invalid category JSON-LD in ' + cat.file + ': ' + error.message);
  }

  const graph = Array.isArray(schema['@graph']) ? schema['@graph'] : [schema];
  const collectionPage = graph.find(node => node && node['@type'] === 'CollectionPage');
  if (!collectionPage) {
    throw new Error('[generate-static] CollectionPage node missing in ' + cat.file);
  }

  collectionPage.mainEntity = {
    '@type': 'ItemList',
    name: (isArabic ? cat.titleAr : cat.title) + ' Collection',
    numberOfItems: catItems.length,
    itemListElement: catItems.map((item, index) => {
      let productUrl;
      if (cat.slug === 'action' || item.categorySlug === 'action' || /^action-item-\d+$/i.test(item.id)) {
        productUrl = BASE_URL + '/products/' + item.id + '/' + (isArabic ? '?lang=ar' : '');
      } else {
        const canonicalEnUrl = item.isShowcaseOf
          || (item.canonicalUrl ? BASE_URL + item.canonicalUrl : BASE_URL + '/products/' + item.id + '/');
        productUrl = isArabic
          ? canonicalEnUrl.replace(BASE_URL + '/products/', BASE_URL + '/ar/products/')
          : canonicalEnUrl;
      }
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: isArabic ? (item.titleAr || item.title) : item.title,
        item: productUrl
      };
    })
  };

  const updatedJson = JSON.stringify(schema, null, 2);
  return html.replace(
    /(<!-- CollectionPage[\s\S]*?<script type=["']application\/ld\+json["']>)[\s\S]*?(<\/script>)/i,
    '$1\n' + updatedJson + '\n  $2'
  );
}


// Extract action videos and posters from action.html
let actionFilms = [];
const distActionHtmlPath = path.join(distDir, 'action.html');
const actionHtmlPath = fs.existsSync(distActionHtmlPath) ? distActionHtmlPath : path.join(rootDir, 'action.html');
if (fs.existsSync(actionHtmlPath)) {
  const actionContent = fs.readFileSync(actionHtmlPath, 'utf8');
  const filmsMatch = actionContent.match(/const\s+filmsData\s*=\s*(\[[\s\S]*?\]);/);
  if (filmsMatch) {
    try {
      actionFilms = eval(filmsMatch[1]);
    } catch (e) {}
  }
}

let totalGenerated = 0;

for (const cat of CATEGORIES) {
  const distCatPath = path.join(distDir, cat.file);
  const rootCatPath = path.join(rootDir, cat.file);
  const categoryFilePath = fs.existsSync(distCatPath) ? distCatPath : rootCatPath;
  if (!fs.existsSync(categoryFilePath)) continue;

  let baseHtml = sanitizeUnsupportedMaterialClaims(preserveCategorySeoMetadata(fs.readFileSync(categoryFilePath, 'utf8')));
  const catItems = (productsData.categories[cat.slug] && productsData.categories[cat.slug].items) || [];
  baseHtml = pruneCatalogToActiveItems(baseHtml, catItems, cat.file);

  // Preserve approved product wording while applying only the approved material/location
  // terminology sanitizer, then append the owner's manufacturing-time and destination-based
  // shipping statement. Shipping duration is never promised; it depends on destination.
  if (cat.slug !== 'action') {
    for (const product of catItems) {
      const approved = approvedDescriptions.get(product.id);
      const english = (approved && approved.en)
        || String(product.description || product.desc || '').trim()
        || product.title;
      const arabic = (approved && approved.ar)
        || String(product.descriptionAr || product.descAr || '').trim()
        || product.titleAr
        || product.title;
      product.description = withManufacturingAndDelivery(english, MANUFACTURING_DELIVERY_EN);
      product.descriptionAr = withManufacturingAndDelivery(arabic, MANUFACTURING_DELIVERY_AR);
    }
  }

  // Keep category metadata canonical and static; the query parameter still selects
  // the requested slide, while each work has its own standalone SSG URL.
  if (cat.slug !== 'action') {
    baseHtml = syncCategoryVisibleCopy(baseHtml, catItems, cat.slug);
    baseHtml = rebuildCategoryCollectionSchema(baseHtml, cat, catItems, false);
    // The collection page lands on its first product, so its visible description follows
    // the same approved copy instead of the template's old generic sentence.
    if (catItems[0]) {
      baseHtml = baseHtml.replace(
        /(<p\s+id="slider-desc"[^>]*>)[\s\S]*?(<\/p>)/i,
        (_match, open, close) => `${open}${escapeHtml(catItems[0].description || '')}${close}`
      );
    }
  }
  if (fs.existsSync(distCatPath)) fs.writeFileSync(distCatPath, baseHtml, 'utf8');

  const arabicCategoryPath = path.join(distDir, cat.slug + '-ar.html');
  if (fs.existsSync(arabicCategoryPath)) {
    let arabicHtml = sanitizeUnsupportedMaterialClaims(preserveCategorySeoMetadata(fs.readFileSync(arabicCategoryPath, 'utf8')));
    arabicHtml = pruneCatalogToActiveItems(arabicHtml, catItems, cat.slug + '-ar.html');
    if (cat.slug !== 'action') {
      arabicHtml = arabicHtml
        .replace(/prevBtn\.href = '\/products\/' \+ __prevItem\.id \+ '\/';/g, "prevBtn.href = '/products/' + __prevItem.id + '/?lang=ar';")
        .replace(/nextBtn\.href = '\/products\/' \+ __nextItem\.id \+ '\/';/g, "nextBtn.href = '/products/' + __nextItem.id + '/?lang=ar';");
    }
    if (cat.slug !== 'action') {
      arabicHtml = syncCategoryVisibleCopy(arabicHtml, catItems, cat.slug);
      arabicHtml = rebuildCategoryCollectionSchema(arabicHtml, cat, catItems, true);
      if (catItems[0]) {
        arabicHtml = arabicHtml.replace(
          /(<p\s+id="slider-desc"[^>]*>)[\s\S]*?(<\/p>)/i,
          (_match, open, close) => `${open}${escapeHtml(catItems[0].descriptionAr || '')}${close}`
        );
      }
    }
    fs.writeFileSync(arabicCategoryPath, arabicHtml, 'utf8');
  }

  // Parse the category-wide data arrays once. They are identical on every product page,
  // and every product page now keeps only its own record.
  let inheritedData = null;
  if (cat.slug !== 'action') {
    for (const pattern of SLIDE_DECL_PATTERNS) {
      const found = findJsArrayLiteral(baseHtml, pattern);
      if (!found) continue;
      const items = parseJsArrayLiteral(found.text);
      if (!Array.isArray(items) || items.length < 2) continue;
      const catalogFound = findJsArrayLiteral(baseHtml, /var\s+__turathCatalog\s*=/);
      inheritedData = {
        declName: found.name,
        items,
        catalog: catalogFound ? parseJsArrayLiteral(catalogFound.text) : null
      };
      break;
    }
    if (inheritedData) {
      // The category HTML contains legacy slide descriptions. Product data is the
      // source of truth: synchronize every matching slide before writing the lazy
      // category payload used by standalone product pages and gallery navigation.
      const productsById = new Map(catItems.filter((product) => product && product.id).map((product) => [product.id, product]));
      const productsBySheetId = new Map(catItems.filter((product) => product && product.sheetProductId).map((product) => [product.sheetProductId, product]));
      const syncDescription = (entry) => {
        if (!entry) return false;
        const product = productsById.get(entry.id)
          || (entry.sheetProductId && productsBySheetId.get(entry.sheetProductId));
        if (!product) return false;

        const english = product.description || product.desc || '';
        const arabic = product.descriptionAr || product.descAr || '';
        if (product.title) {
          entry.title = product.title;
          entry.titleEn = product.title;
        }
        if (product.titleAr) {
          entry.titleAr = product.titleAr;
        }
        if (english) {
          entry.desc = english;
          entry.description = english;
          entry.descEn = english;
          entry.descriptionEn = english;
        }
        if (arabic) {
          entry.descAr = arabic;
          entry.descriptionAr = arabic;
        }
        return true;
      };

      const syncedSlides = inheritedData.items.filter(syncDescription).length;
      if (syncedSlides !== catItems.length) {
        throw new Error(`[generate-static] Description sync mismatch for ${cat.slug}: matched ${syncedSlides} of ${catItems.length} catalog products`);
      }
      if (Array.isArray(inheritedData.catalog)) {
        inheritedData.catalog.forEach(syncDescription);
      }
      writeCategoryDataFiles(cat.slug, inheritedData);
    }
  }

  for (let idx = 0; idx < catItems.length; idx++) {
    const item = catItems[idx];
    const productId = item.id;
    const prevItem = catItems[(idx - 1 + catItems.length) % catItems.length];
    const nextItem = catItems[(idx + 1) % catItems.length];

    const isActionVideo = cat.slug === 'action';
    const fullProductUrl = `${BASE_URL}/products/${productId}/`;
    const arabicProductUrl = `${BASE_URL}/ar/products/${productId}/`;
    const canonicalTargetUrl = item.isShowcaseOf || (item.canonicalUrl ? `${BASE_URL}${item.canonicalUrl}` : fullProductUrl);
    const arabicCanonicalTargetUrl = canonicalTargetUrl.startsWith(`${BASE_URL}/products/`)
      ? canonicalTargetUrl.replace(`${BASE_URL}/products/`, `${BASE_URL}/ar/products/`)
      : arabicProductUrl;
    const fullImageUrl = `${BASE_URL}${isActionVideo ? (item.videoPoster || item.image) : item.image}`;
    const fullVideoUrl = isActionVideo && item.videoUrl ? `${BASE_URL}${encodeURI(item.videoUrl)}` : '';
    const imageMimeType = getMimeType(isActionVideo ? (item.videoPoster || item.image) : item.image);
    const bilingualDesc = `${item.desc || item.description || ''} — ${item.descAr || item.descriptionAr || ''}`.trim();
    const titleSuffix = ' | TURATH';
    let seoTitleBase = item.title.trim();
    if (escapeHtml(`${seoTitleBase}${titleSuffix}`).length > 60) {
      const titleWords = seoTitleBase.split(/\s+/);
      while (titleWords.length > 1) {
        titleWords.pop();
        const candidate = `${titleWords.join(' ')}…`;
        if (escapeHtml(`${candidate}${titleSuffix}`).length <= 60) {
          seoTitleBase = candidate;
          break;
        }
      }
    }
    const seoTitle = `${seoTitleBase}${titleSuffix}`;
    const rawSeoDescription = (item.desc || item.description || '').trim();
    // Whole sentences only: no meta description stops mid-sentence.
    const seoDescription = buildMetaDescription(rawSeoDescription);
    const arabicSeoTitle = `${String(item.titleAr || item.title).trim()} | TURATH`;
    const arabicSeoDescription = buildMetaDescription(String(item.descriptionAr || item.descAr || item.titleAr || item.title).trim());
    const imageAlt = `${item.title} - ${item.titleAr} | Handcrafted metalwork by TURATH`;

    // WhatsApp pre-filled text
    const waText = encodeURIComponent(`مرحباً ورشة تراث مصر، أود الاستفسار عن: ${item.title} (${item.titleAr})\nالرابط: ${fullProductUrl}`);
    const waLink = `https://wa.me/201016771010?text=${waText}`;

    // Start from the category baseHtml so it retains the exact full-screen luxury UI
    let pageHtml = baseHtml;

    // (a) Keep only this product's record inline; the collection payload loads on demand.
    if (inheritedData) {
      pageHtml = buildTrimmedProductPage(pageHtml, inheritedData, item, idx, cat);
    }

    // Standalone product pages must not inherit the category-wide hidden catalog (from main PR #21).
    pageHtml = pageHtml.replace(
      /\s*<!-- Semantic Crawlable Catalog Index[\s\S]*?<\/nav>/i,
      ''
    );

    // 1. Ensure <base href="/"> is in <head>
    if (!pageHtml.includes('<base href="/">')) {
      pageHtml = pageHtml.replace('<head>', '<head>\n  <base href="/">');
    }

    // Ensure product page links to the verified compiled CSS asset
    pageHtml = pageHtml.replace(
      /<link\s+rel=["']stylesheet["']\s+crossorigin\s+href=["'][^"']*style-[^"']+\.css["']\s*\/?>/i,
      `<link rel="stylesheet" crossorigin href="./assets/${compiledCssFileName}">`
    ).replace(
      /<link\s+rel=["']stylesheet["']\s+href=["'][^"']*(?:\.\/)?src\/style\.css["']\s*\/?>/i,
      `<link rel="stylesheet" crossorigin href="./assets/${compiledCssFileName}">`
    );

    // Normalize Service Worker registration line to LF to prevent trailing carriage return whitespace in git diff
    pageHtml = pageHtml.replace(
      /([^\n\r]*navigator\.serviceWorker\.register[^\n\r]*)\r\n/g,
      '$1\n'
    );

    // 2. Remove inherited category-level hreflang tags from standalone product pages
    pageHtml = pageHtml.replace(/\s*<link\s+rel=["']alternate["']\s+hreflang=["'][^"']*["']\s+href=["'][^"']*["']\s*\/?>/gi, '');
    pageHtml = pageHtml.replace(/\s*<link\s+rel=["']alternate["']\s+href=["'][^"']*["']\s+hreflang=["'][^"']*["']\s*\/?>/gi, '');

    // 3. Set Canonical URL (Self-Referencing or Primary Product Target for Showcase Duplicates)
    pageHtml = pageHtml.replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${canonicalTargetUrl}"`);

    // 4. Set unique concise <title> (<=60 chars) and meta description (<=155 chars)
    pageHtml = pageHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(seoTitle)}</title>`);
    pageHtml = pageHtml.replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${escapeHtml(seoDescription)}"`);

    // 5. Update Open Graph and Twitter Card tags with product-specific image and alt
    pageHtml = pageHtml.replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${canonicalTargetUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${escapeHtml(seoTitle)}"`);
    pageHtml = pageHtml.replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${escapeHtml(seoDescription)}"`);
    pageHtml = pageHtml.replace(/<meta\s+property="og:image"\s+content="[^"]*"/i, `<meta property="og:image" content="${fullImageUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+property="og:image:secure_url"\s+content="[^"]*"/i, `<meta property="og:image:secure_url" content="${fullImageUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"/i, `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}"`);
    const ogType = isActionVideo ? 'video.other' : 'website';
    pageHtml = pageHtml.replace(/<meta\s+property="og:type"\s+content="[^"]*"/i, `<meta property="og:type" content="${ogType}"`);

    pageHtml = pageHtml.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${canonicalTargetUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${escapeHtml(seoTitle)}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${escapeHtml(seoDescription)}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"/i, `<meta name="twitter:image" content="${fullImageUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:image:alt"\s+content="[^"]*"/i, `<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}"`);

    // 6. Inject truthful WebPage/CreativeWork or VideoObject JSON-LD (no fabricated prices, reviews, or upload dates)
    const organizationSchema = {
      "@type": "Organization",
      "@id": `${BASE_URL}/#organization`,
      "name": "تراث | TURATH",
      "alternateName": ["TURATH", "TURATH Egypt", "ورشة تراث"],
      "description": "ورشة تراث مصرية متخصصة في المشغولات اليدوية النحاسية والأعمال الفنية.",
      "url": `${BASE_URL}/`,
      "logo": `${BASE_URL}/turath-brand-logo.jpg`,
      "areaServed": "Worldwide"
    };
    const breadcrumbSchema = {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "TURATH Home", "item": `${BASE_URL}/` },
        { "@type": "ListItem", "position": 2, "name": cat.title, "item": `${BASE_URL}/${cat.file.replace(/\.html$/, '')}` },
        { "@type": "ListItem", "position": 3, "name": item.title, "item": canonicalTargetUrl }
      ]
    };
    // TURATH pages document handcrafted gallery artworks, not retail offers.
    // The node is a schema.org CreativeWork carrying only verified descriptive facts
    // and valid CreativeWork properties (no SKU, Offer, price, availability, rating,
    // review, brand, or Product category).
    const schemaImages = [];
    const addSchemaImage = (src) => {
      if (!src) return;
      const absolute = /^https?:/i.test(src) ? src : `${BASE_URL}${src}`;
      if (!schemaImages.includes(absolute)) schemaImages.push(absolute);
    };
    addSchemaImage(item.image || item.src);
    const galleryEntry = productsData.galleriesById?.[item.id] || (item.sheetProductId ? productsData.galleriesById?.[item.sheetProductId] : null) || null;
    const schemaGallery = galleryEntry?.gallery || [];
    schemaGallery.slice(0, 4).forEach((media) => addSchemaImage(media?.desktopSrc || media?.src));
    if (!schemaImages.length) addSchemaImage(fullImageUrl);

    const productEntitySchema = {
      "@type": "CreativeWork",
      "@id": `${fullProductUrl}#item`,
      "name": item.title,
      "description": (item.description || item.desc || '').trim(),
      "about": { "@type": "Thing", "name": cat.title },
      "creator": { "@id": `${BASE_URL}/#organization` },
      "image": schemaImages,
      "url": canonicalTargetUrl,
      "mainEntityOfPage": { "@id": `${fullProductUrl}#webpage` }
    };
    if (item.material) {
      productEntitySchema.material = item.material;
      productEntitySchema.disambiguatingDescription = `Material recorded in the TURATH catalog: ${item.material}.`;
    }
    if (item.titleAr) {
      productEntitySchema.alternateName = item.titleAr;
    }

    const productPageSchema = {
      "@type": "WebPage",
      "@id": `${fullProductUrl}#webpage`,
      "url": canonicalTargetUrl,
      "name": seoTitle,
      "description": bilingualDesc,
      "inLanguage": "en",
      "isPartOf": {
        "@type": "CollectionPage",
        "url": `${BASE_URL}/${cat.file.replace(/\.html$/, '')}`
      },
      "mainEntity": { "@id": `${fullProductUrl}#item` },
      "publisher": { "@id": `${BASE_URL}/#organization` }
    };

    const videoSchema = {
      "@type": "VideoObject",
      "@id": `${fullProductUrl}#video`,
      "name": item.title,
      "description": bilingualDesc,
      "thumbnailUrl": [fullImageUrl],
      "contentUrl": fullVideoUrl,
      "url": fullProductUrl,
      "publisher": { "@id": `${BASE_URL}/#organization` },
      "creator": { "@id": `${BASE_URL}/#organization` }
    };
    if (item.titleAr) {
      videoSchema.alternateName = item.titleAr;
    }

    const jsonLdGraph = isActionVideo
      ? { "@context": "https://schema.org", "@graph": [organizationSchema, breadcrumbSchema, videoSchema] }
      : { "@context": "https://schema.org", "@graph": [organizationSchema, breadcrumbSchema, productPageSchema, productEntitySchema] };

    const productJsonLd = `
  <!-- WebPage & Product JSON-LD Schema for portfolio work -->
  <script type="application/ld+json">
  ${JSON.stringify(jsonLdGraph, null, 2)}
  </script>
`;

    // Replace category CollectionPage schema with portfolio WebPage/Product schema
    if (/<!-- CollectionPage[\s\S]*?<\/script>/i.test(pageHtml)) {
      pageHtml = pageHtml.replace(/<!-- CollectionPage[\s\S]*?<\/script>/i, productJsonLd.trim());
    } else {
      pageHtml = pageHtml.replace('</head>', `${productJsonLd}\n</head>`);
    }

    // 6. Pre-render initial Product Content in the DOM:
    // Back button in Top Navbar points to category collection
    pageHtml = pageHtml.replace(
      /<a\s+href="[^"]*"\s+class="[^"]*arrow-turath[^"]*"\s+aria-label="[^"]*">/,
      `<a href="/${cat.slug}" class="justify-self-start arrow-turath text-[#D7C797] text-3xl font-light hover:opacity-70 transition-opacity cursor-pointer leading-none" aria-label="Back to ${escapeHtml(cat.title)} Collection">`
    );

    const itemSrc = item.image || item.src || '';
    const galleryHero = (productsData.galleriesById?.[item.id] || (item.sheetProductId ? productsData.galleriesById?.[item.sheetProductId] : null))?.gallery?.[0] || null;
    const galleryDesktopSrc = galleryHero?.desktopSrc || '';
    const fallbackDesktopSrc = item._cmsManaged || galleryHero
      ? itemSrc
      : (itemSrc ? itemSrc.replace(/\.jpg$/, '-desktop.jpg') : '');
    const desktopSrc = item.desktopSrc || item.desktopImage || galleryDesktopSrc || fallbackDesktopSrc;
    const itemDesc = item.desc || item.description || '';

    // WhatsApp button with product-specific inquiry
    pageHtml = pageHtml.replace(
      /id="product-wa-btn"\s+href="[^"]*"/,
      `id="product-wa-btn" href="${waLink}"`
    );

    // Initial Title & Description
    pageHtml = pageHtml.replace(
      /<h1\s+id="slider-title"[^>]*>[\s\S]*?<\/h1>/i,
      `<h1 id="slider-title" class="text-lg md:text-xl lg:text-3xl xl:text-4xl font-bold tracking-[0.2em] text-white uppercase text-center drop-shadow-md">${escapeHtml(item.title)}</h1>`
    );
    pageHtml = pageHtml.replace(
      /<p\s+id="slider-desc"[^>]*>[\s\S]*?<\/p>/i,
      `<p id="slider-desc" class="text-white/90 text-sm md:text-base lg:text-lg font-light tracking-wide text-center max-w-md lg:max-w-2xl drop-shadow-md leading-relaxed min-h-[3rem]">${escapeHtml(itemDesc)}</p>`
    );

    // Initial Media (image / desktop source or video)
    if (cat.slug === 'action') {
      const film = actionFilms[idx] || {};
      const videoSrc = film.src || item.video || item.src || '';
      const videoPoster = film.poster || item.poster || itemSrc || '';
      pageHtml = pageHtml.replace(
        /<video\s+id="slider-video"[^>]*>[\s\S]*?<\/video>/i,
        `<video id="slider-video" src="${videoSrc}" poster="${videoPoster}" playsinline loop autoplay muted class="w-full h-full object-cover lg:object-contain transition-opacity duration-300"></video>`
      );
    } else {
      pageHtml = pageHtml.replace(
        /<source\s+id="slider-source-desktop"[^>]*srcset="[^"]*"/i,
        `<source id="slider-source-desktop" media="(min-width: 1024px)" srcset="${desktopSrc}"`
      );
      pageHtml = pageHtml.replace(
        /<img\s+id="slider-image"[^>]*src="[^"]*"/i,
        `<img id="slider-image" src="${itemSrc}"`
      );
      pageHtml = pageHtml.replace(
        /<img\s+id="slider-image"([^>]*)alt="[^"]*"/i,
        `<img id="slider-image"$1alt="${escapeHtml(imageAlt)}"`
      );
    }

    // 7. Navigation Arrows: semantic <a> tags with exact previous & next product URLs and descriptive aria-label
    pageHtml = pageHtml.replace(
      /<a\s+id="prev-btn"[^>]*>([\s\S]*?)<\/a>/i,
      `<a id="prev-btn" href="/products/${prevItem.id}/" class="nav-arrow-turath text-white/90 hover:text-[#D7C797] text-3xl md:text-4xl font-light transition-colors pointer-events-auto cursor-pointer" aria-label="Previous item: ${escapeHtml(prevItem.title)}">$1</a>`
    );
    pageHtml = pageHtml.replace(
      /<a\s+id="next-btn"[^>]*>([\s\S]*?)<\/a>/i,
      `<a id="next-btn" href="/products/${nextItem.id}/" class="nav-arrow-turath text-white/90 hover:text-[#D7C797] text-3xl md:text-4xl font-light transition-colors pointer-events-auto cursor-pointer" aria-label="Next item: ${escapeHtml(nextItem.title)}">$1</a>`
    );

    // 8. Semantic fallback text inside <noscript> for crawlers
    const productNoscript = `
  <noscript>
    <div class="sr-only">
      <h1>${escapeHtml(item.title)} — ${escapeHtml(item.titleAr)}</h1>
      <p>${escapeHtml(bilingualDesc)}</p>
      <p>Material: ${escapeHtml(item.material || 'Handcrafted brass and copper')}. Handcrafted at TURATH's workshop in Wekalet Kahla, Bab El-Nasr, El-Gamaliya, Cairo, Egypt. Custom bespoke fabrication.</p>
      <nav aria-label="Product Navigation">
        <a href="/products/${prevItem.id}/">Previous: ${escapeHtml(prevItem.title)}</a>
        <a href="/products/${nextItem.id}/">Next: ${escapeHtml(nextItem.title)}</a>
        <a href="/${cat.slug}">Back to ${escapeHtml(cat.title)}</a>
      </nav>
    </div>
  </noscript>
`;
    if (pageHtml.includes('<!-- Semantic Crawlable Catalog Index')) {
      pageHtml = pageHtml.replace('<!-- Semantic Crawlable Catalog Index', `${productNoscript}\n  <!-- Semantic Crawlable Catalog Index`);
    } else {
      pageHtml = pageHtml.replace('</body>', `${productNoscript}\n</body>`);
    }

    // 9. Initialize slider script with currentIndex = idx
    if (cat.slug === 'action') {
      pageHtml = pageHtml.replace(
        /let\s+currentIndex\s*=\s*\(!isNaN\(initialFilm\)[^;]+;/,
        `let currentIndex = ${idx};`
      );
    } else {
      pageHtml = pageHtml.replace(
        /let\s+initialIndex\s*=\s*0;/,
        `let initialIndex = ${inheritedData ? 0 : idx};`
      );
    }

    // 10. Standalone Product Page JavaScript Optimization:
    // A. Prevent updateTurathDynamicMeta from mutating canonical tag or pushing ?product= query params on standalone product pages
    pageHtml = pageHtml.replace(
      /function\s+updateTurathDynamicMeta\s*\(\s*item\s*\)\s*\{/g,
      `function updateTurathDynamicMeta(item) {\n      if (!item || window.location.pathname.includes('/products/')) return;`
    );

    // B. Navigation arrows: Allow natural page navigation without preventDefault() interception on standalone product pages
    pageHtml = pageHtml.replace(
      /(?:if\s*\(\s*prevBtn\s*\)\s*)?prevBtn\.addEventListener\('click',\s*\(\s*e\s*\)\s*=>\s*\{\s*e\.preventDefault\(\);\s*updateSlider\(currentIndex\s*-\s*1\);\s*\}\);/g,
      `if (prevBtn && !window.location.pathname.includes('/products/')) { prevBtn.addEventListener('click', (e) => { e.preventDefault(); updateSlider(currentIndex - 1); }); }`
    );
    pageHtml = pageHtml.replace(
      /(?:if\s*\(\s*nextBtn\s*\)\s*)?nextBtn\.addEventListener\('click',\s*\(\s*e\s*\)\s*=>\s*\{\s*e\.preventDefault\(\);\s*updateSlider\(currentIndex\s*\+\s*1\);\s*\}\);/g,
      `if (nextBtn && !window.location.pathname.includes('/products/')) { nextBtn.addEventListener('click', (e) => { e.preventDefault(); updateSlider(currentIndex + 1); }); }`
    );

    // C. Keyboard navigation: Natural navigation on standalone product pages
    pageHtml = pageHtml.replace(
      /window\.addEventListener\('keydown',\s*\(\s*e\s*\)\s*=>\s*\{\s*if\s*\(e\.key\s*===\s*'ArrowLeft'\)\s*updateSlider\(currentIndex\s*-\s*1\);\s*if\s*\(e\.key\s*===\s*'ArrowRight'\)\s*updateSlider\(currentIndex\s*\+\s*1\);\s*\}\);/g,
      `window.addEventListener('keydown', (e) => {
        if (window.location.pathname.includes('/products/')) {
          if (e.key === 'ArrowLeft' && prevBtn && prevBtn.href) { window.location.href = prevBtn.href; }
          if (e.key === 'ArrowRight' && nextBtn && nextBtn.href) { window.location.href = nextBtn.href; }
        } else {
          if (e.key === 'ArrowLeft') updateSlider(currentIndex - 1);
          if (e.key === 'ArrowRight') updateSlider(currentIndex + 1);
        }
      });`
    );

    // D. Touch swipe navigation: Natural navigation on standalone product pages
    pageHtml = pageHtml.replace(
      /if\s*\(\s*diff\s*<\s*0\s*\)\s*\{\s*updateSlider\(currentIndex\s*\+\s*1\);\s*\}\s*else\s*\{\s*updateSlider\(currentIndex\s*-\s*1\);\s*\}/g,
      `if (window.location.pathname.includes('/products/')) {
        if (diff < 0 && nextBtn && nextBtn.href) { window.location.href = nextBtn.href; }
        else if (diff > 0 && prevBtn && prevBtn.href) { window.location.href = prevBtn.href; }
      } else {
        if (diff < 0) { updateSlider(currentIndex + 1); }
        else { updateSlider(currentIndex - 1); }
      }`
    );
    pageHtml = pageHtml.replace(
      /if\s*\(\s*swipeDistance\s*>\s*45\s*\)\s*\{\s*updateSlider\(currentIndex\s*-\s*1\);[\s\S]*?updateSlider\(currentIndex\s*\+\s*1\);\s*\}\s*\}/g,
      `if (swipeDistance > 45) {
        if (window.location.pathname.includes('/products/') && prevBtn && prevBtn.href) { window.location.href = prevBtn.href; }
        else { updateSlider(currentIndex - 1); }
      } else if (swipeDistance < -45) {
        if (window.location.pathname.includes('/products/') && nextBtn && nextBtn.href) { window.location.href = nextBtn.href; }
        else { updateSlider(currentIndex + 1); }
      }`
    );

    if (item._cmsManaged && productId === 'lighting-item-1') {

    }

    // (b) Exactly one <h1> per product page: the product title. The inherited category
    // heading and the noscript fallback keep their markup but become <h2>.
    pageHtml = demoteExtraH1Headings(pageHtml);

    // Physical product pages inherit the language selected in the main navigation.
    // Arabic collection links carry ?lang=ar; English remains the canonical default.
    if (!isActionVideo) {
      const titleAssignment = 'titleEl.innerText = (currentItem.titleEn || currentItem.title);';
      const descAssignment = 'descEl.innerText = (currentItem.descEn || currentItem.descriptionEn || currentItem.desc || currentItem.description);';
      if (!pageHtml.includes(titleAssignment) || !pageHtml.includes(descAssignment)) {
        throw new Error('[generate-static] Could not attach inherited product language for ' + productId);
      }
      pageHtml = pageHtml.replace(titleAssignment,
        "titleEl.innerText = (window.__turathProductLanguage === 'ar') ? (currentItem.titleAr || currentItem.title) : (currentItem.titleEn || currentItem.title);\n        titleEl.setAttribute('lang', window.__turathProductLanguage === 'ar' ? 'ar' : 'en');\n        titleEl.setAttribute('dir', window.__turathProductLanguage === 'ar' ? 'rtl' : 'ltr');\n        if (window.location.pathname.includes('/products/')) document.title = titleEl.innerText + ' | TURATH';");
      pageHtml = pageHtml.replace(descAssignment,
        "descEl.innerText = (window.__turathProductLanguage === 'ar') ? (currentItem.descAr || currentItem.descriptionAr || currentItem.desc || currentItem.description) : (currentItem.descEn || currentItem.descriptionEn || currentItem.desc || currentItem.description);\n        descEl.setAttribute('lang', window.__turathProductLanguage === 'ar' ? 'ar' : 'en');\n        descEl.setAttribute('dir', window.__turathProductLanguage === 'ar' ? 'rtl' : 'ltr');");

      const languageContext = [
        '<script id="turath-product-language-context">',
        '(function () {',
        "  var language = (window.location.pathname.startsWith('/ar/products/') || new URLSearchParams(window.location.search).get('lang') === 'ar') ? 'ar' : 'en';",
        '  window.__turathProductLanguage = language;',
        '  document.documentElement.lang = language;',
        "  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';",
        "  document.documentElement.classList.toggle('is-rtl', language === 'ar');",
        '})();',
        '</script>'
      ].join('\n');
      pageHtml = pageHtml.replace('</head>', languageContext + '\n</head>');

      const languageNavigation = [
        '<script id="turath-product-language-navigation">',
        '(function () {',
        "  var language = window.__turathProductLanguage || 'en';",
        "  var backLink = document.querySelector('a.arrow-turath');",
        '  if (backLink) {',
        "    backLink.href = language === 'ar' ? '/" + cat.slug + "-ar' : '/" + cat.slug + "';",
        "    backLink.setAttribute('aria-label', language === 'ar' ? 'العودة إلى مجموعة " + escapeHtml(cat.titleAr) + "' : 'Back to " + escapeHtml(cat.title) + " Collection');",
        '  }',
        "  if (language === 'ar') {",
        "    ['prev-btn', 'next-btn'].forEach(function (id) {",
        "      var link = document.getElementById(id);",
        '      if (!link || !link.href) return;',
        '      var url = new URL(link.href, window.location.origin);',
        "      if (!url.pathname.startsWith('/ar/')) url.pathname = '/ar' + url.pathname;",
        "      url.searchParams.delete('lang');",
        '      link.href = url.pathname + url.search + url.hash;',
        '    });',
        '  }',
        "  var title = document.getElementById('slider-title');",
        "  if (title) document.title = title.textContent.trim() + ' | TURATH';",
        '})();',
        '</script>'
      ].join('\n');
      pageHtml = pageHtml.replace('</body>', languageNavigation + '\n</body>');
    }

    // Mobile, installed app only: keep the card strip clear of a long description.
    pageHtml = appendMobileBottomStack(pageHtml);

    // Publish explicit language alternates and an independently rendered Arabic page.
    let arabicPageHtml = '';
    if (!isActionVideo && !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf) {
      const alternateLinks = [
        `<link rel="alternate" hreflang="en" href="${canonicalTargetUrl}">`,
        `<link rel="alternate" hreflang="ar" href="${arabicCanonicalTargetUrl}">`,
        `<link rel="alternate" hreflang="x-default" href="${canonicalTargetUrl}">`
      ].join('\n  ');
      pageHtml = pageHtml.replace('</head>', `${alternateLinks}\n</head>`);

      const productTitleClass = pageHtml.match(/<h1\s+id="slider-title"[^>]*class="([^"]*)"/i)?.[1] || '';
      const productDescriptionClass = pageHtml.match(/<p\s+id="slider-desc"[^>]*class="([^"]*)"/i)?.[1] || '';
      arabicPageHtml = pageHtml
        .replace(/<html\b[^>]*>/i, '<html lang="ar" dir="rtl">')
        .replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${arabicCanonicalTargetUrl}"`)
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(arabicSeoTitle)}</title>`)
        .replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${escapeHtml(arabicSeoDescription)}"`)
        .replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${arabicCanonicalTargetUrl}"`)
        .replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${escapeHtml(arabicSeoTitle)}"`)
        .replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${escapeHtml(arabicSeoDescription)}"`)
        .replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${arabicCanonicalTargetUrl}"`)
        .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${escapeHtml(arabicSeoTitle)}"`)
        .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${escapeHtml(arabicSeoDescription)}"`)
        .replace(/<h1\s+id="slider-title"[^>]*>[\s\S]*?<\/h1>/i, `<h1 id="slider-title" class="${escapeHtml(productTitleClass)}" lang="ar" dir="rtl">${escapeHtml(String(item.titleAr || item.title).trim())}</h1>`)
        .replace(/<p\s+id="slider-desc"[^>]*>[\s\S]*?<\/p>/i, `<p id="slider-desc" class="${escapeHtml(productDescriptionClass)}" lang="ar" dir="rtl">${escapeHtml(String(item.descriptionAr || item.descAr || item.titleAr || item.title).trim())}</p>`);

      // Arabic navigation has its own clean URL path, never a ?lang=ar duplicate.
      arabicPageHtml = arabicPageHtml.replace(/href="\/products\/([^"/]+)\//g, 'href="/ar/products/$1/');

      const schemaMatch = arabicPageHtml.match(/<!-- WebPage & Product JSON-LD Schema for portfolio work -->\s*<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      if (!schemaMatch) throw new Error('[generate-static] Missing Product JSON-LD for Arabic page ' + productId);
      const localizedGraph = JSON.parse(schemaMatch[1]);
      const breadcrumb = localizedGraph['@graph']?.find(node => node['@type'] === 'BreadcrumbList');
      const localizedWebPage = localizedGraph['@graph']?.find(node => node['@type'] === 'WebPage');
      const localizedItem = localizedGraph['@graph']?.find(node => node['@type'] === 'CreativeWork');
      if (!breadcrumb || !localizedWebPage || !localizedItem) throw new Error('[generate-static] Incomplete CreativeWork graph for Arabic page ' + productId);
      if (breadcrumb.itemListElement?.[1]) {
        breadcrumb.itemListElement[1].name = cat.titleAr || cat.title;
        breadcrumb.itemListElement[1].item = `${BASE_URL}/${cat.slug}-ar`;
      }
      if (breadcrumb.itemListElement?.[2]) {
        breadcrumb.itemListElement[2].name = item.titleAr || item.title;
        breadcrumb.itemListElement[2].item = arabicCanonicalTargetUrl;
      }
      localizedWebPage['@id'] = `${arabicProductUrl}#webpage`;
      localizedWebPage.url = arabicCanonicalTargetUrl;
      localizedWebPage.name = arabicSeoTitle;
      localizedWebPage.description = item.descriptionAr || item.descAr || item.titleAr || item.title;
      localizedWebPage.inLanguage = 'ar';
      localizedWebPage.isPartOf = { '@type': 'CollectionPage', url: `${BASE_URL}/${cat.slug}-ar` };
      localizedWebPage.mainEntity = { '@id': `${arabicProductUrl}#item` };
      localizedItem['@id'] = `${arabicProductUrl}#item`;
      localizedItem.url = arabicCanonicalTargetUrl;
      localizedItem.mainEntityOfPage = { '@id': `${arabicProductUrl}#webpage` };
      if (item.titleAr) {
        localizedItem.name = item.titleAr;
        localizedItem.alternateName = item.title;
      }
      if (item.descriptionAr || item.descAr) {
        localizedItem.description = (item.descriptionAr || item.descAr).trim();
      }
      if (cat.titleAr) {
        localizedItem.about = { '@type': 'Thing', name: cat.titleAr };
      }
      const localizedJsonLd = `<!-- WebPage & Product JSON-LD Schema for portfolio work -->\n  <script type="application/ld+json">\n  ${JSON.stringify(localizedGraph, null, 2)}\n  </script>`;
      arabicPageHtml = arabicPageHtml.replace(schemaMatch[0], localizedJsonLd);
    }

    // Write the English product page and its legacy file.
    const itemDir = path.join(productsOutputDir, productId);
    fs.mkdirSync(itemDir, { recursive: true });
    fs.writeFileSync(path.join(itemDir, 'index.html'), pageHtml, 'utf8');
    fs.writeFileSync(path.join(productsOutputDir, `${productId}.html`), pageHtml, 'utf8');

    // Write a server-rendered Arabic page at /ar/products/<id>/.
    if (arabicPageHtml) {
      const arabicItemDir = path.join(publicDir, 'ar', 'products', productId);
      fs.mkdirSync(arabicItemDir, { recursive: true });
      fs.writeFileSync(path.join(arabicItemDir, 'index.html'), arabicPageHtml, 'utf8');
    }

    // Mirror both languages into dist for validation and deployment.
    if (fs.existsSync(distDir)) {
      const distItemDir = path.join(distProductsOutputDir, productId);
      fs.mkdirSync(distItemDir, { recursive: true });
      fs.writeFileSync(path.join(distItemDir, 'index.html'), pageHtml, 'utf8');
      fs.writeFileSync(path.join(distProductsOutputDir, `${productId}.html`), pageHtml, 'utf8');
      if (arabicPageHtml) {
        const distArabicItemDir = path.join(distDir, 'ar', 'products', productId);
        fs.mkdirSync(distArabicItemDir, { recursive: true });
        fs.writeFileSync(path.join(distArabicItemDir, 'index.html'), arabicPageHtml, 'utf8');
      }
    }

    totalGenerated++;
  }
}


// Update Slide 0 (lighting-item-1) in built dist/lighting.html and dist/lighting-ar.html without touching source templates
if (fs.existsSync(distDir)) {
  const lightingItems = (productsData.categories.lighting && productsData.categories.lighting.items) || [];
  const pocItem = lightingItems.find((it) => it && it._cmsManaged && it.id === 'lighting-item-1');
  const pocGal = productsData.galleriesById && productsData.galleriesById['lighting-item-1'];
  if (pocItem) {
    for (const [distFile, isAr] of [['lighting.html', false], ['lighting-ar.html', true]]) {
      const distPath = path.join(distDir, distFile);
      if (!fs.existsSync(distPath)) continue;
      let catHtml = fs.readFileSync(distPath, 'utf8');
      const leadSrc = pocItem.image || pocItem.src || '';
      const leadDesk = pocItem.desktopSrc || pocItem.desktopImage || leadSrc;
      const leadTitle = isAr ? (pocItem.titleAr || pocItem.title) : pocItem.title;
      const leadDesc = isAr ? (pocItem.descriptionAr || pocItem.descAr || pocItem.description || '') : (pocItem.description || pocItem.desc || '');
      catHtml = catHtml.replace(/(<h1\s+id="slider-title"[^>]*>)[\s\S]*?(<\/h1>)/i, `$1${escapeHtml(leadTitle)}$2`);
      catHtml = catHtml.replace(/(<p\s+id="slider-desc"[^>]*>)[\s\S]*?(<\/p>)/i, `$1${escapeHtml(leadDesc)}$2`);
      catHtml = catHtml.replace(/(<source\s+id="slider-source-desktop"[^>]*srcset=")[^"]*(")/i, `$1${leadDesk}$2`);
      catHtml = catHtml.replace(/(<img\s+id="slider-image"[^>]*src=")[^"]*(")/i, `$1${leadSrc}$2`);

      fs.writeFileSync(distPath, catHtml, 'utf8');
    }
  }
}

// Generate Master Products Catalog Index (/products/ and /products)
const catalogItemsList = [];
for (const cat of CATEGORIES) {
  const catItems = (productsData.categories[cat.slug] && productsData.categories[cat.slug].items) || [];
  for (const item of catItems) {
    catalogItemsList.push({
      id: item.id,
      title: item.title,
      titleAr: item.titleAr,
      categoryTitle: cat.title,
      categoryFile: cat.file,
      image: item.image || item.src || '',
      url: item.isShowcaseOf || (item.canonicalUrl ? (String(item.canonicalUrl).startsWith('http') ? item.canonicalUrl : BASE_URL + item.canonicalUrl) : BASE_URL + '/products/' + item.id + '/')
    });
  }
}

const masterCatalogHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <base href="/">
  <!-- Meta Pixel Code -->
  <script>
    !function(f,b,e,v,n,t,s)
    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t,s)}(window, document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', '148068092481360');
    fbq('track', 'PageView');
  </script>
  <!-- End Meta Pixel Code -->
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#0A0A0A">
  <title>TURATH Portfolio | Handcrafted Brass &amp; Copper from Egypt</title>
  <meta name="description" content="Explore TURATH’s handcrafted brass and red copper lighting, mirrors, furniture and architectural metalwork, made to order in Cairo, Egypt.">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${BASE_URL}/products/">

  <!-- Open Graph and social sharing -->
  <meta property="og:type" content="website">
  <meta property="og:url" content="${BASE_URL}/products/">
  <meta property="og:title" content="TURATH Portfolio | Handcrafted Brass &amp; Copper from Egypt">
  <meta property="og:description" content="Explore TURATH’s handcrafted brass and red copper lighting, mirrors, furniture and architectural metalwork, made to order in Cairo, Egypt.">
  <meta property="og:image" content="${BASE_URL}/assets/images/hero-turath-1.jpg">
  <meta property="og:image:alt" content="Handcrafted brass and copper work by TURATH Egypt">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:url" content="${BASE_URL}/products/">
  <meta name="twitter:title" content="TURATH Portfolio | Handcrafted Brass &amp; Copper from Egypt">
  <meta name="twitter:description" content="Explore TURATH’s handcrafted brass and red copper lighting, mirrors, furniture and architectural metalwork, made to order in Cairo, Egypt.">
  <meta name="twitter:image" content="${BASE_URL}/assets/images/hero-turath-1.jpg">

  <!-- Favicon & Icons -->
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.json">
  <script>
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(function() {});
      });
    }
  </script>

  <!-- Google Fonts & Stylesheet -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/${compiledCssFileName}">

  <!-- CollectionPage JSON-LD -->
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "TURATH Bespoke Brass & Copper Collections",
    "url": "${BASE_URL}/products/",
    "description": "Explore TURATH's handcrafted brass and red copper lighting, mirrors, furniture and architectural metalwork, made to order in Cairo, Egypt.",
    "inLanguage": "en",
    "publisher": { "@id": "${BASE_URL}/#organization" },
    "mainEntity": {
      "@type": "ItemList",
      "name": "TURATH Portfolio",
      "numberOfItems": ${catalogItemsList.length},
      "itemListElement": ${JSON.stringify(catalogItemsList.map((item, index) => ({
        "@type": "ListItem",
        "position": index + 1,
        "name": item.title,
        "item": item.url
      })))}
    }
  }
  </script>

  <style>
    body { background-color: #0A0A0A; color: #E5E5E5; font-family: 'Inter', system-ui, -apple-system, sans-serif; }
    h1, h2, h3, .brand-font { font-family: 'Cinzel', Georgia, serif; }
    .turath-portfolio-intro { min-height: 156px; }
    .turath-portfolio-intro p { min-height: 72px; }
    .turath-portfolio-cats { min-height: 220px; }
    @media (min-width: 768px) {
      .turath-portfolio-intro { min-height: 170px; }
      .turath-portfolio-intro p { min-height: 52px; }
      .turath-portfolio-cats { min-height: 150px; }
    }
  </style>
</head>
<body class="min-h-screen bg-[#0A0A0A] text-white/90 selection:bg-[#D7C797] selection:text-black">
  <header class="border-b border-white/10 px-6 py-6 flex items-center justify-between max-w-7xl mx-auto">
    <a href="/" class="brand-font text-xl md:text-2xl font-bold tracking-[0.25em] text-[#D7C797] hover:opacity-80 transition-opacity">
      TURATH
    </a>
    <a href="/" class="text-xs md:text-sm tracking-widest uppercase text-white/70 hover:text-[#D7C797] transition-colors border border-white/20 px-4 py-2 rounded-full">
      &larr; Return to Atelier
    </a>
  </header>

  <main class="max-w-7xl mx-auto px-6 py-12 md:py-16">
    <div class="turath-portfolio-intro text-center max-w-3xl mx-auto mb-16">
      <p class="text-xs md:text-sm font-semibold tracking-[0.3em] uppercase text-[#D7C797] mb-3">CAIRO WORKSHOP</p>
      <h1 class="text-3xl md:text-5xl font-bold tracking-wider uppercase text-white mb-6">TURATH Portfolio</h1>
      <p class="text-white/70 text-sm md:text-base leading-relaxed">
        Browse TURATH's bespoke brass and red copper lighting, mirrors, furniture, partitions and tableware, made to order in Cairo, Egypt.
      </p>
    </div>

    <!-- Category Direct Links -->
    <section class="turath-portfolio-cats mb-16">
      <h2 class="text-sm font-semibold tracking-[0.25em] uppercase text-white/50 mb-6 text-center">Bespoke Collections</h2>
      <div class="flex flex-wrap justify-center gap-3">
        ${CATEGORIES.map(c => `
          <a href="/${c.slug}" class="px-5 py-2.5 rounded-full border border-white/15 bg-white/[0.02] hover:border-[#D7C797] hover:text-[#D7C797] text-xs md:text-sm font-medium tracking-wider transition-all">
            ${escapeHtml(c.title)}
          </a>
        `).join('')}
      </div>
    </section>

    <!-- Complete Products Grid -->
    <section>
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        ${catalogItemsList.map(item => `
          <a href="${item.url}" class="group block border border-white/10 bg-white/[0.02] hover:border-[#D7C797]/60 rounded-lg overflow-hidden transition-all duration-300 hover:-translate-y-1">
            <div class="aspect-square w-full overflow-hidden bg-black/40">
              <img src="${item.image}" alt="${escapeHtml(item.title)}" loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500">
            </div>
            <div class="p-4">
              <span class="text-[10px] tracking-widest uppercase text-[#D7C797]/80 block mb-1">${escapeHtml(item.categoryTitle)}</span>
              <h3 class="text-xs md:text-sm font-semibold text-white tracking-wider uppercase line-clamp-2">${escapeHtml(item.title)}</h3>
              <p class="text-[11px] text-white/50 mt-1 line-clamp-1" dir="rtl">${escapeHtml(item.titleAr || '')}</p>
            </div>
          </a>
        `).join('')}
      </div>
    </section>
  </main>

  <footer class="border-t border-white/10 py-8 px-6 text-center text-xs text-white/40 tracking-wider">
    &copy; ${new Date().getFullYear()} TURATH EGYPT — Handcrafted Brass &amp; Copper Metalwork. All rights reserved.
  </footer>
</body>
</html>
`;

fs.writeFileSync(path.join(productsOutputDir, 'index.html'), masterCatalogHtml, 'utf8');
fs.writeFileSync(path.join(publicDir, 'products.html'), masterCatalogHtml, 'utf8');

if (fs.existsSync(distDir)) {
  fs.writeFileSync(path.join(distProductsOutputDir, 'index.html'), masterCatalogHtml, 'utf8');
  fs.writeFileSync(path.join(distDir, 'products.html'), masterCatalogHtml, 'utf8');
}

function sanitizeOutputTree(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      sanitizeOutputTree(target);
      continue;
    }
    if (!/\.(?:html|json|txt|xml)$/i.test(entry.name)) continue;
    const original = fs.readFileSync(target, 'utf8');
    const domainNormalized = original.replaceAll('https://turath-egypt.vercel.app', BASE_URL);
    const sanitized = sanitizeUnsupportedMaterialClaims(domainNormalized);
    if (sanitized !== original) fs.writeFileSync(target, sanitized, 'utf8');
  }
}

// Final output guard covers homepages, category templates, product pages, lazy data
// payloads and crawler-facing text files, including legacy embedded catalog strings.
sanitizeOutputTree(distDir);
sanitizeOutputTree(productsOutputDir);

// The output guard above rewrites unverified material claims across every generated
// file. Approved product descriptions are approved copy, so put them back exactly as
// authored wherever the guard changed them.
function restoreApprovedDescriptions(directories) {
  const pairs = [];
  for (const entry of approvedDescriptions.values()) {
    for (const text of [entry.en, entry.ar]) {
      if (!text) continue;
      const variants = new Set([
        text,
        escapeHtml(text),
        JSON.stringify(text).slice(1, -1)
      ]);
      for (const variant of variants) {
        const sanitized = sanitizeUnsupportedMaterialClaims(variant);
        if (sanitized !== variant) pairs.push([sanitized, variant]);
      }
    }
  }
  if (!pairs.length) return 0;
  let restored = 0;
  const walk = (directory) => {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) { walk(target); continue; }
      if (!/\.(?:html|json|txt|xml)$/i.test(entry.name)) continue;
      const original = fs.readFileSync(target, 'utf8');
      let updated = original;
      for (const [sanitized, approved] of pairs) {
        if (updated.includes(sanitized)) updated = updated.split(sanitized).join(approved);
      }
      if (updated !== original) { fs.writeFileSync(target, updated, 'utf8'); restored++; }
    }
  };
  for (const directory of directories) walk(directory);
  return restored;
}

const restoredApprovedFiles = restoreApprovedDescriptions([
  distDir,
  productsOutputDir,
  path.join(publicDir, 'data'),
  path.join(distDir, 'data')
]);
if (restoredApprovedFiles) {
  console.log(`[generate-static] Applied approved descriptions with safe material/location terminology in ${restoredApprovedFiles} output files.`);
}

console.log(`\n======================================================`);
console.log(`Successfully generated ${totalGenerated} full-screen product SSG pages!`);
console.log(`- Exact minimalist full-screen luxury UI preserved.`);
console.log(`- Self-referencing canonical tags, unique titles, and descriptions.`);
console.log(`- Semantic <a href> anchor arrows with descriptive aria-label.`);
console.log(`- Portfolio WebPage + Product and VideoObject JSON-LD schemas injected.`);
console.log(`- Semantic fallback text inside <noscript>.`);
console.log(`======================================================\n`);
