import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { loadMergedCatalog } from './lib/product-catalog-loader.js';

const ROOT = process.cwd();

const TEMPLATE_SPECS = [
  { slug: 'lighting', en: 'lighting.html', ar: 'lighting-ar.html', varName: 'sliderData' },
  { slug: 'mirrors', en: 'mirrors.html', ar: 'mirrors-ar.html', varName: 'sliderData' },
  { slug: 'tables', en: 'tables.html', ar: 'tables-ar.html', varName: 'sliderData' },
  { slug: 'handles', en: 'handles.html', ar: 'handles-ar.html', varName: 'sliderData' },
  { slug: 'handrails', en: 'handrails.html', ar: 'handrails-ar.html', varName: 'sliderData' },
  { slug: 'decor', en: 'decor.html', ar: 'decor-ar.html', varName: 'sliderData' },
  { slug: 'wall-art', en: 'wall-art.html', ar: 'wall-art-ar.html', varName: 'sliderData' },
  { slug: 'partitions', en: 'partitions.html', ar: 'partitions-ar.html', varName: 'sliderData' },
  { slug: 'tableware', en: 'tableware.html', ar: 'tableware-ar.html', varName: 'sliderData' },
  { slug: 'masterpieces', en: 'masterpieces.html', ar: 'masterpieces-ar.html', varName: 'masterpiecesData' }
];

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px) and (min-height: 601px) and (orientation: landscape)';

const GALLERY_CSS_BLOCK = `  <style id="turath-product-gallery-css">
    main {
      height: 100dvh !important;
      min-height: 100dvh !important;
      max-height: 100dvh !important;
      overflow: hidden !important;
      background-color: #050505 !important;
    }
    main > div {
      position: relative !important;
      width: 100% !important;
      max-width: none !important;
      height: 100dvh !important;
      aspect-ratio: auto !important;
      margin: 0 !important;
      border-radius: 0 !important;
      background-color: #050505 !important;
      overflow: hidden !important;
    }
    #slider-picture,
    main > div > picture {
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      padding: 0 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      box-sizing: border-box !important;
      background-color: #050505;
      pointer-events: none;
    }
    #slider-picture #slider-image,
    main > div > picture #slider-image,
    #slider-image {
      position: relative !important;
      top: auto !important;
      right: auto !important;
      bottom: auto !important;
      left: auto !important;
      width: 100% !important;
      height: 100% !important;
      max-width: 100% !important;
      max-height: 100% !important;
      object-fit: contain !important;
      object-position: center center !important;
      display: block !important;
      pointer-events: auto;
    }
    main > div > div[class*="top-1/2"] {
      z-index: 52 !important;
      pointer-events: none !important;
    }
    main > div > div.bottom-0 {
      pointer-events: none !important;
    }
    main > div > div.bottom-0 * {
      pointer-events: auto;
    }
    #product-gallery-thumbs {
      position: absolute;
      top: 50%;
      bottom: auto;
      left: 84px;
      right: auto;
      transform: translateY(-50%);
      z-index: 55;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 7px;
      max-height: calc(100dvh - 240px);
      overflow: visible;
      scrollbar-width: none;
      -ms-overflow-style: none;
      border-radius: 12px;
      background: rgba(8, 8, 8, 0.56);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border: 1px solid rgba(255, 255, 255, 0.12);
      pointer-events: auto;
    }
    #product-gallery-thumbs::-webkit-scrollbar {
      display: none;
    }
    #product-gallery-thumbs.is-visible {
      display: flex;
    }
    html[dir="rtl"] #product-gallery-thumbs {
      left: auto;
      right: 84px;
    }
    .turath-gallery-thumb {
      position: relative;
      width: clamp(32px, calc((100dvh - 260px) / 10.5), 54px);
      height: clamp(32px, calc((100dvh - 260px) / 10.5), 54px);
      padding: 2px;
      margin: 0;
      border-radius: 7px;
      overflow: hidden;
      border: 1.5px solid rgba(255, 255, 255, 0.24);
      background: #0b0b0b;
      cursor: pointer;
      opacity: 0.72;
      transition: border-color 0.25s ease, opacity 0.25s ease, box-shadow 0.25s ease, transform 0.25s ease;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .turath-gallery-thumb:hover {
      opacity: 1;
      border-color: rgba(215, 199, 151, 0.65);
    }
    .turath-gallery-thumb:focus-visible {
      outline: 2px solid #D7C797;
      outline-offset: 2px;
    }
    .turath-gallery-thumb.is-active {
      opacity: 1;
      border-color: #D7C797;
      box-shadow: 0 0 0 1px rgba(215, 199, 151, 0.45), 0 6px 16px rgba(0, 0, 0, 0.65);
    }
    .turath-gallery-thumb img {
      position: static !important;
      width: 100% !important;
      height: 100% !important;
      object-fit: contain !important;
      object-position: center center !important;
      background-color: transparent !important;
      display: block !important;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }

    /* Portrait Tablet & Portrait Screens (768x1024, 1024x1366): full-height/full-width main image + slim floating bottom thumb strip */
    @media (orientation: portrait) {
      #slider-picture,
      main > div > picture {
        padding: 0 !important;
      }
      main > div > div[class*="top-[15%]"],
      main > div > div[class*="top-[20%]"] {
        top: 10% !important;
        padding-inline: 24px !important;
      }
      main > div > div.bottom-0 {
        padding: 10px 24px 18px 24px !important;
        gap: 8px !important;
      }
      main > div #slider-desc {
        min-height: 0 !important;
      }
      #product-gallery-thumbs,
      html[dir="rtl"] #product-gallery-thumbs {
        top: auto;
        bottom: 108px;
        left: 50%;
        right: auto;
        transform: translateX(-50%);
        flex-direction: row;
        flex-wrap: nowrap;
        width: max-content;
        max-width: calc(100vw - 24px);
        max-height: none;
        gap: 6px;
        padding: 5px 7px;
        border-radius: 10px;
      }
      html[dir="rtl"] #product-gallery-thumbs.is-visible {
        direction: rtl;
      }
      .turath-gallery-thumb {
        width: clamp(32px, calc((100vw - 120px) / 9), 44px);
        height: clamp(32px, calc((100vw - 120px) / 9), 44px);
        border-radius: 6px;
      }
    }

    /* Mobile Portrait & Small Mobile (<= 767px portrait): full-width large image + compact bottom strip above desc */
    @media (max-width: 767px) and (orientation: portrait) {
      #slider-picture,
      main > div > picture {
        padding: 0 !important;
      }
      main > div > div[class*="top-[15%]"],
      main > div > div[class*="top-[20%]"] {
        top: 56px !important;
        padding-inline: 16px !important;
      }
      main > div #slider-title {
        font-size: clamp(0.86rem, 3.6vw, 1.08rem) !important;
        line-height: 1.3 !important;
        letter-spacing: 0.14em !important;
      }
      main > div > div[class*="top-1/2"] {
        padding-inline: 10px !important;
      }
      main > div > div.bottom-0 {
        padding: 8px 14px 14px 14px !important;
        gap: 6px !important;
      }
      main > div #slider-desc {
        font-size: 12.5px !important;
        line-height: 1.38 !important;
        min-height: 0 !important;
      }
      #product-gallery-thumbs,
      html[dir="rtl"] #product-gallery-thumbs {
        bottom: 92px;
        gap: 4px;
        padding: 4px 5px;
        border-radius: 9px;
      }
      .turath-gallery-thumb {
        width: clamp(28px, calc((100vw - 74px) / 9), 36px);
        height: clamp(28px, calc((100vw - 74px) / 9), 36px);
        border-radius: 5px;
      }
    }

    /* Mobile Landscape (844x390 etc.): full-height large image + edge-docked non-overflowing thumb strip */
    @media (max-height: 600px) and (orientation: landscape) {
      #slider-picture,
      main > div > picture {
        padding: 0 !important;
      }
      main > div > div[class*="grid-cols-3"] {
        padding: 8px 20px !important;
      }
      main > div > div[class*="top-[15%]"],
      main > div > div[class*="top-[20%]"] {
        top: 38px !important;
        padding-inline: 72px !important;
      }
      main > div #slider-title {
        font-size: 13px !important;
        line-height: 1.25 !important;
        letter-spacing: 0.14em !important;
      }
      main > div > div[class*="top-1/2"] {
        padding-inline: 14px !important;
      }
      main > div > div.bottom-0 {
        padding: 4px 72px 8px 72px !important;
        gap: 3px !important;
      }
      main > div #slider-desc {
        font-size: 11.5px !important;
        line-height: 1.28 !important;
        min-height: 0 !important;
        max-width: 640px !important;
      }
      #product-gallery-thumbs {
        top: 50%;
        bottom: auto;
        left: 48px;
        right: auto;
        transform: translateY(-50%);
        max-height: none;
        max-width: none;
        gap: 4px;
        padding: 4px;
        border-radius: 9px;
      }
      #product-gallery-thumbs.is-visible {
        display: grid;
        grid-auto-flow: column;
        grid-template-rows: repeat(5, auto);
        align-items: center;
        justify-items: center;
      }
      html[dir="rtl"] #product-gallery-thumbs {
        left: auto;
        right: 48px;
      }
      .turath-gallery-thumb {
        width: 32px;
        height: 32px;
        border-radius: 5px;
      }
    }
  </style>`;

function buildGalleryRuntimeJs(isArabic) {
  const thumbLabel = isArabic ? 'عرض صورة' : 'View image';
  const thumbOf = isArabic ? 'من' : 'of';
  const titleFieldExpr = isArabic ? '(currentItem.titleAr || currentItem.title)' : '(currentItem.titleEn || currentItem.title)';
  const descFieldExpr = isArabic
    ? '(currentItem.descAr || currentItem.descriptionAr || currentItem.desc || currentItem.description)'
    : '(currentItem.descEn || currentItem.descriptionEn || currentItem.desc || currentItem.description)';

  return `    // TURATH Product Multi-Image Gallery Runtime
    const galleryThumbsEl = document.getElementById('product-gallery-thumbs');
    let activeGalleryIndex = 0;
    let activeOrigGalleryIndex = 0;
    let galleryFadeTimer = null;
    let galleryFadeToken = 0;
    let galleryAutoTimer = null;
    let galleryAutoPaused = false;

    function scheduleGalleryAutoPlay() {
      clearTimeout(galleryAutoTimer);
      if (galleryAutoPaused) return;
      var data = (typeof sliderData !== 'undefined') ? sliderData : ((typeof masterpiecesData !== 'undefined') ? masterpiecesData : []);
      var item = data[currentIndex];
      var gallery = getProductGalleryItems(item);
      if (gallery.length < 2) return;
      galleryAutoTimer = setTimeout(function () {
        if (galleryAutoPaused) return;
        var nextIndex = (activeGalleryIndex + 1) % gallery.length;
        selectGalleryImage(nextIndex, true);
      }, 5000);
    }

    if (galleryThumbsEl) {
      galleryThumbsEl.addEventListener('pointerenter', function () { galleryAutoPaused = true; clearTimeout(galleryAutoTimer); });
      galleryThumbsEl.addEventListener('pointerleave', function () { galleryAutoPaused = false; scheduleGalleryAutoPlay(); });
      galleryThumbsEl.addEventListener('focusin', function () { galleryAutoPaused = true; clearTimeout(galleryAutoTimer); });
      galleryThumbsEl.addEventListener('focusout', function () {
        setTimeout(function () {
          if (!galleryThumbsEl.contains(document.activeElement)) {
            galleryAutoPaused = false;
            scheduleGalleryAutoPlay();
          }
        }, 0);
      });
      ['touchstart', 'touchend', 'mousedown'].forEach((evtName) => {
        galleryThumbsEl.addEventListener(evtName, (e) => { e.stopPropagation(); }, { passive: true });
      });
    }

    const DESKTOP_MQ = '${DESKTOP_MEDIA_QUERY}';
    function isDesktopViewport() {
      return window.matchMedia(DESKTOP_MQ).matches;
    }

    function getEffectiveSlides(item, isDesk) {
      if (!item) return [];
      var hasGal = Array.isArray(item.gallery) && item.gallery.length > 0;
      var raw = hasGal ? item.gallery : [item];
      var annotated = raw.map(function (m, idx) {
        return Object.assign({}, m, { __origIdx: idx, __fromGallery: hasGal });
      });
      var picked;
      if (isDesk) {
        var deskList = annotated.filter(function (m) {
          var ds = m.__fromGallery ? m.desktopSrc : (m.desktopSrc || item.desktopSrc);
          if (!ds) return false;
          var dw = m.desktopWidth || (ds === m.src ? m.width : 0) || (!m.__fromGallery ? item.desktopWidth : 0);
          var dh = m.desktopHeight || (ds === m.src ? m.height : 0) || (!m.__fromGallery ? item.desktopHeight : 0);
          if (dw && dh) return dw >= dh;
          return true;
        });
        picked = deskList.length > 0 ? deskList : annotated;
      } else {
        var mobList = annotated.filter(function (m) {
          var ms = m.src || m.video;
          if (!ms) return false;
          if (m.width && m.height) return m.height > m.width;
          return !/_desktop|-desktop/i.test(ms);
        });
        picked = mobList.length > 0 ? mobList : annotated;
      }
      var seen = Object.create(null);
      return picked.filter(function (m) {
        var key = isDesk
          ? (m.__fromGallery ? (m.desktopSrc || m.src) : (m.desktopSrc || item.desktopSrc || m.src))
          : (m.src || m.video);
        if (!key || seen[key]) return false;
        seen[key] = true;
        return true;
      });
    }

    function getProductGalleryItems(item) {
      var slides = getEffectiveSlides(item, isDesktopViewport());
      return slides.length > 1 ? slides : [];
    }

    function updateImageContainClass(targetImg, activeMedia, isDesktop) {
      if (!targetImg) return;
      targetImg.classList.remove('gallery-portrait-contain', 'gallery-landscape-contain');
      var w = isDesktop && activeMedia.desktopWidth ? activeMedia.desktopWidth : activeMedia.width;
      var h = isDesktop && activeMedia.desktopHeight ? activeMedia.desktopHeight : activeMedia.height;
      if (!w || !h) {
        w = targetImg.naturalWidth;
        h = targetImg.naturalHeight;
      }
      if (w && h) {
        if (h > w) {
          targetImg.classList.add('gallery-portrait-contain');
        } else if (w > h) {
          targetImg.classList.add('gallery-landscape-contain');
        }
      }
    }

    function applyMainImageMedia(item, media, galleryIdx) {
      var isDesktop = isDesktopViewport();
      var activeMedia = media || item;
      var fromGal = Boolean(activeMedia && activeMedia.__fromGallery);
      var mobileSrc = activeMedia.src || activeMedia.video || item.src || '';
      var slideDesktop = fromGal ? activeMedia.desktopSrc : (activeMedia.desktopSrc || item.desktopSrc || '');
      var hasSeparateDesktop = Boolean(slideDesktop && slideDesktop !== mobileSrc);
      var desktopSrc = slideDesktop || mobileSrc;
      if (sourceDesktopEl) {
        sourceDesktopEl.media = DESKTOP_MQ;
        if (desktopSrc) {
          sourceDesktopEl.srcset = desktopSrc;
        } else {
          sourceDesktopEl.removeAttribute('srcset');
        }
      }
      if (imgEl) {
        if (!mobileSrc && !desktopSrc) {
          imgEl.classList.remove('gallery-portrait-contain', 'gallery-landscape-contain');
          imgEl.removeAttribute('src');
          imgEl.style.opacity = '0';
          imgEl.alt = ${titleFieldExpr.replace(/currentItem/g, 'item')};
          return;
        }
        imgEl.style.opacity = '1';
        updateImageContainClass(imgEl, activeMedia, isDesktop && hasSeparateDesktop);
        if (!activeMedia.width && !activeMedia.desktopWidth) {
          imgEl.addEventListener('load', function onGalLoad() {
            updateImageContainClass(imgEl, activeMedia, isDesktopViewport() && hasSeparateDesktop);
          }, { once: true });
        }
        imgEl.src = mobileSrc || desktopSrc;
        imgEl.alt = ${titleFieldExpr.replace(/currentItem/g, 'item')} + (galleryIdx > 0 ? ' - View ' + (galleryIdx + 1) : '');
      }
    }

    var desktopMqList = window.matchMedia(DESKTOP_MQ);
    if (desktopMqList && typeof desktopMqList.addEventListener === 'function') {
      desktopMqList.addEventListener('change', function () {
        var data = (typeof sliderData !== 'undefined') ? sliderData : ((typeof masterpiecesData !== 'undefined') ? masterpiecesData : []);
        var cur = data[currentIndex];
        if (!cur) return;
        var newSlides = getEffectiveSlides(cur, isDesktopViewport());
        var targetIdx = 0;
        if (typeof activeOrigGalleryIndex === 'number') {
          var found = newSlides.findIndex(function (s) { return s.__origIdx === activeOrigGalleryIndex; });
          if (found >= 0) targetIdx = found;
        }
        activeGalleryIndex = targetIdx;
        var act = newSlides[activeGalleryIndex] || cur;
        activeOrigGalleryIndex = (typeof act.__origIdx === 'number') ? act.__origIdx : 0;
        applyMainImageMedia(cur, act, activeGalleryIndex);
        renderProductGallery(cur);
      });
    }

    function updateActiveGalleryThumbUI() {
      if (!galleryThumbsEl) return;
      const buttons = galleryThumbsEl.querySelectorAll('.turath-gallery-thumb');
      buttons.forEach((btn, i) => {
        const active = i === activeGalleryIndex;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    function selectGalleryImage(thumbIdx, fromAutoPlay) {
      var data = (typeof sliderData !== 'undefined') ? sliderData : ((typeof masterpiecesData !== 'undefined') ? masterpiecesData : []);
      var currentItem = data[currentIndex];
      var gallery = getProductGalleryItems(currentItem);
      if (!gallery.length || thumbIdx < 0 || thumbIdx >= gallery.length || thumbIdx === activeGalleryIndex) return;

      activeGalleryIndex = thumbIdx;
      activeOrigGalleryIndex = (gallery[activeGalleryIndex] && typeof gallery[activeGalleryIndex].__origIdx === 'number') ? gallery[activeGalleryIndex].__origIdx : thumbIdx;
      updateActiveGalleryThumbUI();
      scheduleGalleryAutoPlay();

      if (!imgEl) return;
      clearTimeout(galleryFadeTimer);
      var myToken = ++galleryFadeToken;
      imgEl.style.opacity = '0.2';
      galleryFadeTimer = setTimeout(() => {
        if (myToken !== galleryFadeToken) return;
        var targetMedia = gallery[activeGalleryIndex];
        var restored = false;
        var finalizeFade = () => {
          if (restored || myToken !== galleryFadeToken) return;
          restored = true;
          var fromGal = Boolean(targetMedia && targetMedia.__fromGallery);
          var hasDesk = fromGal ? Boolean(targetMedia.desktopSrc) : Boolean(targetMedia.desktopSrc || currentItem.desktopSrc);
          updateImageContainClass(imgEl, targetMedia, isDesktopViewport() && hasDesk);
          requestAnimationFrame(() => {
            if (myToken === galleryFadeToken) imgEl.style.opacity = '1';
          });
        };
        imgEl.onload = finalizeFade;
        imgEl.onerror = finalizeFade;
        applyMainImageMedia(currentItem, targetMedia, activeGalleryIndex);
        if (imgEl.complete && imgEl.naturalWidth > 0) {
          finalizeFade();
        } else {
          setTimeout(finalizeFade, 4000);
        }
      }, 130);
    }

    function renderProductGallery(item) {
      if (!galleryThumbsEl) return;
      var isDesktop = isDesktopViewport();
      var gallery = getProductGalleryItems(item);
      galleryThumbsEl.innerHTML = '';
      if (!gallery.length) {
        galleryThumbsEl.classList.remove('is-visible');
        galleryThumbsEl.setAttribute('aria-hidden', 'true');
        return;
      }
      gallery.forEach((media, gIdx) => {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'turath-gallery-thumb' + (gIdx === activeGalleryIndex ? ' is-active' : '');
        btn.setAttribute('aria-label', '${thumbLabel} ' + (gIdx + 1) + ' ${thumbOf} ' + gallery.length);
        btn.setAttribute('aria-pressed', gIdx === activeGalleryIndex ? 'true' : 'false');

        var fromGal = Boolean(media && media.__fromGallery);
        var deskThumb = fromGal ? media.desktopSrc : (media.desktopSrc || item.desktopSrc);
        var thumbSrc = (isDesktop && deskThumb) ? deskThumb : (media.thumb || media.src);

        var thumbImg = document.createElement('img');
        thumbImg.src = thumbSrc;
        thumbImg.alt = ${titleFieldExpr.replace(/currentItem/g, 'item')} + ' thumbnail ' + (gIdx + 1);
        thumbImg.loading = 'eager';
        thumbImg.decoding = 'sync';
        thumbImg.draggable = false;

        btn.appendChild(thumbImg);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          selectGalleryImage(gIdx);
        });
        galleryThumbsEl.appendChild(btn);
      });
      gallery.forEach((media, gIdx) => {
        var fromGal = Boolean(media && media.__fromGallery);
        var mediaDesk = fromGal ? media.desktopSrc : (media.desktopSrc || item.desktopSrc);
        var preSrc = (isDesktop && mediaDesk) ? mediaDesk : media.src;
        if (preSrc) {
          var preImg = new Image();
          preImg.decoding = 'async';
          preImg.src = preSrc;
        }
      });
      galleryThumbsEl.classList.add('is-visible');
      galleryThumbsEl.setAttribute('aria-hidden', 'false');
      scheduleGalleryAutoPlay();
    }

    function syncSlide(idx) {
      var data = (typeof sliderData !== 'undefined') ? sliderData : ((typeof filmsData !== 'undefined') ? filmsData : ((typeof masterpiecesData !== 'undefined') ? masterpiecesData : []));
      if (!data || !data[idx]) return;
      var currentItem = data[idx];
      clearTimeout(galleryFadeTimer);
      clearTimeout(galleryAutoTimer);
      galleryFadeToken++;
      activeGalleryIndex = 0;
      var slides = getEffectiveSlides(currentItem, isDesktopViewport());
      var activeMedia = slides[0] || currentItem;
      activeOrigGalleryIndex = (activeMedia && typeof activeMedia.__origIdx === 'number') ? activeMedia.__origIdx : 0;
      applyMainImageMedia(currentItem, activeMedia, 0);
      renderProductGallery(currentItem);
      if (titleEl) {
        titleEl.innerText = ${titleFieldExpr};
      }
      if (descEl) {
        descEl.innerText = ${descFieldExpr};
      }
    }
    // END TURATH Product Multi-Image Gallery Runtime`;
}

function escapeAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function applyTemplate(filePath, spec, isArabic, mergedCatalog) {
  let html = fs.readFileSync(filePath, 'utf8');
  const catData = mergedCatalog.categories[spec.slug];
  if (!catData) return;

  const catalogItems = catData.items || [];
  const galleriesById = mergedCatalog.galleriesById || {};

  // 1. Update or insert #turath-product-gallery-css right before </head>
  html = html.replace(/\s*<style id="turath-product-gallery-css">[\s\S]*?<\/style>/i, '');
  html = html.replace(/<\/head>/i, `\n${GALLERY_CSS_BLOCK}\n</head>`);

  // 2. Ensure <source id="slider-source-desktop"> uses strict desktop landscape media rule & <div id="product-gallery-thumbs"> sits right after </picture>
  html = html.replace(
    /(<source\s+id="slider-source-desktop"[^>]*media=")[^"]*(")/i,
    `$1${DESKTOP_MEDIA_QUERY}$2`
  );
  html = html.replace(/\s*<div id="product-gallery-thumbs"[^>]*><\/div>/gi, '');
  const thumbsAria = isArabic ? 'معرض صور المنتج' : 'Product image gallery';
  html = html.replace(
    /(<img\s+id="slider-image"[\s\S]*?<\/picture>)/i,
    `$1\n      <div id="product-gallery-thumbs" role="group" aria-label="${thumbsAria}" aria-hidden="true"></div>`
  );

  // 3. Parse existing data array in template so existing items preserve exact text/order, then attach id/gallery + append auto-generated items
  const varName = spec.varName;
  const arrRe = new RegExp(`(const\\s+${varName}\\s*=\\s*)(\\[[\\s\\S]*?\\])(\\s*;)`);
  const arrMatch = html.match(arrRe);
  if (!arrMatch) {
    console.warn(`[apply-gallery] Could not find const ${varName} in ${spec[isArabic ? 'ar' : 'en']}`);
    return;
  }

  let existingArr;
  try {
    existingArr = vm.runInNewContext(arrMatch[2]);
  } catch (e) {
    console.error(`[apply-gallery] Failed parsing ${varName} in ${filePath}: ${e.message}`);
    return;
  }

  // Build explicit ID lookup map (NEVER match by positional index!)
  const existingById = new Map();
  for (const slide of existingArr) {
    if (slide && slide.id && !existingById.has(slide.id)) {
      existingById.set(slide.id, slide);
    }
  }

  // Keep existing slides' exact visible copy/src by explicit id match, attaching multi-image gallery (>1)
  const mergedSlides = [];
  const seenSlideIds = new Set();

  for (let i = 0; i < catalogItems.length; i++) {
    const catItem = catalogItems[i];
    const pid = catItem.id;
    if (seenSlideIds.has(pid)) continue;
    seenSlideIds.add(pid);

    const galEntry = galleriesById[pid] || (catItem.sheetProductId ? galleriesById[catItem.sheetProductId] : null);
    const multiGallery = (galEntry && Array.isArray(galEntry.gallery) && galEntry.gallery.length > 1)
      ? galEntry.gallery
      : undefined;

    const existingSlide = existingById.get(pid);

    if (!catItem.isAutoGenerated && existingSlide) {
      // Preserve existing slide fields 100% by explicit ID match, enrich only with id / gallery / sheetProductId / natural aspect if 1-image
      const baseSlide = { ...existingSlide, id: pid };
      if (galEntry && galEntry.sheetProductId) baseSlide.sheetProductId = galEntry.sheetProductId;
      if (catItem._cmsManaged) {
        baseSlide.src = catItem.image || baseSlide.src;
        if (catItem.desktopSrc) {
          baseSlide.desktopSrc = catItem.desktopSrc;
        } else {
          delete baseSlide.desktopSrc;
        }
        baseSlide.title = isArabic ? (catItem.titleAr || catItem.title) : catItem.title;
        baseSlide.desc = isArabic ? (catItem.descriptionAr || catItem.description) : catItem.description;
        baseSlide.titleEn = catItem.title;
        baseSlide.titleAr = catItem.titleAr;
        baseSlide.descEn = catItem.description;
        baseSlide.descAr = catItem.descriptionAr;
      }
      if (multiGallery) {
        baseSlide.gallery = multiGallery;
      } else {
        delete baseSlide.gallery;
        if (galEntry && galEntry.gallery && galEntry.gallery[0]) {
          baseSlide.width = galEntry.gallery[0].width;
          baseSlide.height = galEntry.gallery[0].height;
          if (galEntry.gallery[0].desktopWidth) baseSlide.desktopWidth = galEntry.gallery[0].desktopWidth;
          if (galEntry.gallery[0].desktopHeight) baseSlide.desktopHeight = galEntry.gallery[0].desktopHeight;
        }
      }
      mergedSlides.push(baseSlide);
    } else {
      // New catalog item or auto-generated item: build cleanly from catalog source data
      const firstSlide = (galEntry && galEntry.gallery && galEntry.gallery[0]) || {};
      const slideObj = {
        id: pid,
        src: catItem.image,
        desktopSrc: catItem.desktopSrc || catItem.desktopImage || catItem.image,
        title: isArabic ? (catItem.titleAr || catItem.title) : catItem.title,
        desc: isArabic ? (catItem.descriptionAr || catItem.description) : catItem.description,
        titleEn: catItem.title,
        titleAr: catItem.titleAr,
        descEn: catItem.description,
        descAr: catItem.descriptionAr
      };
      if (catItem.sheetProductId || (galEntry && galEntry.sheetProductId)) {
        slideObj.sheetProductId = catItem.sheetProductId || galEntry.sheetProductId;
      }
      if (firstSlide.width) slideObj.width = firstSlide.width;
      if (firstSlide.height) slideObj.height = firstSlide.height;
      if (firstSlide.desktopWidth) slideObj.desktopWidth = firstSlide.desktopWidth;
      if (firstSlide.desktopHeight) slideObj.desktopHeight = firstSlide.desktopHeight;
      if (multiGallery) slideObj.gallery = multiGallery;
      mergedSlides.push(slideObj);
    }
  }

  const serializedSlides = JSON.stringify(mergedSlides, null, 6)
    .split('\n')
    .map((line, idx) => (idx === 0 ? line : '    ' + line))
    .join('\n');

  html = html.replace(arrRe, `$1${serializedSlides}$3`);

  // 4. Update sr-only product index <nav> with newly added auto-generated products
  html = html.replace(/\s*<!-- AUTO_GENERATED_PRODUCTS_NAV_START -->[\s\S]*?<!-- AUTO_GENERATED_PRODUCTS_NAV_END -->/g, '');
  const autoItems = catalogItems.filter(it => it.isAutoGenerated);
  if (autoItems.length > 0) {
    const newLis = autoItems
      .map(it => `      <li><a href="/products/${escapeAttr(it.id)}/">${escapeAttr(it.title)} — ${escapeAttr(it.titleAr)}</a></li>`)
      .join('\n');
    const autoBlock = `\n      <!-- AUTO_GENERATED_PRODUCTS_NAV_START -->\n${newLis}\n      <!-- AUTO_GENERATED_PRODUCTS_NAV_END -->`;
    html = html.replace(
      /(<nav[^>]*class="sr-only"[^>]*>[\s\S]*?<ul>[\s\S]*?)(<\/ul>)/i,
      `$1${autoBlock}\n    $2`
    );
  }

  // 5. Upgrade ?product=... param resolution to match exact id or sheetProductId as well as -item-<N>
  const urlParamOldRe = /if\s*\(\s*productParam\s*\)\s*\{[\s\S]*?const\s+match\s*=\s*productParam\.match\([^;]+;\s*const\s+parsedIdx\s*=[^;]+;\s*if\s*\(\s*!isNaN\(parsedIdx\)[\s\S]*?\}\s*\}/m;
  if (urlParamOldRe.test(html)) {
    html = html.replace(
      urlParamOldRe,
      `if (productParam) {
      let parsedIdx = -1;
      if (typeof ${varName === 'masterpiecesData' ? 'sliderData' : 'sliderData'} !== 'undefined') {
        parsedIdx = sliderData.findIndex(it => it && ((it.id && it.id.toLowerCase() === productParam.toLowerCase()) || (it.sheetProductId && it.sheetProductId.toLowerCase() === productParam.toLowerCase())));
      }
      if (parsedIdx < 0) {
        const match = productParam.match(/-item-(\\d+)$/i);
        parsedIdx = match ? (parseInt(match[1], 10) - 1) : (parseInt(productParam, 10) - 1);
      }
      if (!isNaN(parsedIdx) && parsedIdx >= 0 && parsedIdx < sliderData.length) {
        initialIndex = parsedIdx;
      }
    }`
    );
  }

  // 6. Clean out any previous gallery runtime / syncSlide in template so all 20 pages share one uniform runtime
  html = html.replace(/\s*\/\/\s*TURATH Product Multi-Image Gallery Runtime[\s\S]*?\/\/\s*END TURATH Product Multi-Image Gallery Runtime\s*/m, '\n');
  html = html.replace(/\s*(?:const\s+galleryThumbsEl\s*=[\s\S]*?)function\s+renderProductGallery\s*\(\s*item\s*\)\s*\{[\s\S]*?\n    \}\s*\n/m, '\n');
  html = html.replace(/\s*function\s+syncSlide\s*\(\s*idx\s*\)\s*\{[\s\S]*?\n    \}\s*\n/m, '\n');

  const runtimeJs = buildGalleryRuntimeJs(isArabic);

  // Inject gallery runtime + syncSlide right before "// Build Dash indicators dynamically" (or after const nextBtn)
  if (/\/\/\s*Build Dash indicators dynamically/i.test(html)) {
    html = html.replace(
      /(\/\/\s*Build Dash indicators dynamically)/i,
      `${runtimeJs}\n\n    $1`
    );
  } else {
    html = html.replace(
      /(const\s+nextBtn\s*=\s*document\.getElementById\('next-btn'\);)/i,
      `$1\n\n${runtimeJs}`
    );
  }

  // Ensure no legacy inline init block overwrites syncSlide(currentIndex)
  html = html.replace(
    /\s*if\s*\(\s*currentIndex\s*!==\s*0\s*&&\s*sliderData\[currentIndex\]\s*\)\s*\{[\s\S]*?descEl\.innerText\s*=\s*sliderData\[currentIndex\]\.desc\s*;\s*\}/m,
    '\n'
  );

  // Strip old syncSlide(currentIndex) calls and place deterministically:
  // 1) Right before `function updateSlider(index)` (runs initial slide & renders gallery)
  // 2) Inside `updateSlider`'s `setTimeout(() => { ... })`
  html = html.replace(/\s*if\s*\(\s*currentIndex\s*>=\s*0\s*&&\s*sliderData\[currentIndex\]\s*\)\s*\{\s*syncSlide\(currentIndex\);\s*\}/g, '');
  html = html.replace(/^[ \t]*syncSlide\(currentIndex\);\s*\r?\n/gm, '');

  html = html.replace(
    /([ \t]*)(function\s+updateSlider\s*\(\s*index\s*\)\s*\{)/,
    `$1syncSlide(currentIndex);\n\n$1$2`
  );

  // Replace inline image/text updates inside updateSlider OR inject syncSlide(currentIndex) cleanly after setTimeout(() => {
  const inlineUpdateRe = /(function\s+updateSlider[\s\S]*?setTimeout\(\(\)\s*=>\s*\{\s*)(?:const\s+isDesktop\s*=\s*window\.matchMedia[\s\S]*?descEl\.innerText\s*=\s*(?:sliderData\[currentIndex\]|currentItem)\.desc\s*;)?/m;
  if (inlineUpdateRe.test(html)) {
    html = html.replace(inlineUpdateRe, `$1syncSlide(currentIndex);\n\n        `);
  }

  // Assert invariants cleanly on every template
  const thumbsCount = (html.match(/id="product-gallery-thumbs"/g) || []).length;
  const cssCount = (html.match(/id="turath-product-gallery-css"/g) || []).length;
  const syncDefCount = (html.match(/function syncSlide/g) || []).length;
  const syncCallCount = (html.match(/syncSlide\(currentIndex\)/g) || []).length;
  const straySetSrc = (html.match(/imgEl\.src\s*=\s*\(isDesktop/g) || []).length + (html.match(/const targetSrc\s*=/g) || []).length;
  if (thumbsCount !== 1 || cssCount !== 1 || syncDefCount !== 1 || syncCallCount !== 2 || straySetSrc !== 0) {
    throw new Error(`Template invariants failed in ${path.basename(filePath)}: thumbs=${thumbsCount}, css=${cssCount}, syncDef=${syncDefCount}, syncCall=${syncCallCount}, stray=${straySetSrc}`);
  }

  // Assert all inline <script> blocks in this template are syntactically valid JS
  const scriptMatches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  for (const m of scriptMatches) {
    if (m[0].includes('application/ld+json') || m[0].includes('speculationrules') || /\ssrc=/i.test(m[0])) continue;
    const body = m[1].trim();
    if (!body) continue;
    try {
      new vm.Script(body);
    } catch (syntaxErr) {
      throw new Error(`JS SyntaxError in ${path.basename(filePath)}: ${syntaxErr.message}`);
    }
  }

  // Assert SSG regex hooks preserved cleanly for generate-static.js
  if (!/let\s+initialIndex\s*=\s*0;/.test(html)) {
    throw new Error(`Missing initialIndex hook in ${path.basename(filePath)}`);
  }
  if (!/(?:if\s*\(\s*prevBtn\s*\)\s*)?prevBtn\.addEventListener\('click'/.test(html)) {
    throw new Error(`Missing prevBtn hook in ${path.basename(filePath)}`);
  }
  if (!/if\s*\(\s*diff\s*<\s*0\s*\)\s*\{\s*updateSlider/.test(html)) {
    throw new Error(`Missing touch swipe hook in ${path.basename(filePath)}`);
  }

  fs.writeFileSync(filePath, html, 'utf8');
  console.log(`[apply-gallery] Updated ${path.basename(filePath)} (${mergedSlides.length} items, multi=${mergedSlides.filter(x => x.gallery).length})`);
}

function main() {
  const mergedCatalog = loadMergedCatalog(ROOT);
  for (const spec of TEMPLATE_SPECS) {
    const enPath = path.join(ROOT, spec.en);
    const arPath = path.join(ROOT, spec.ar);
    if (fs.existsSync(enPath)) applyTemplate(enPath, spec, false, mergedCatalog);
    if (fs.existsSync(arPath)) applyTemplate(arPath, spec, true, mergedCatalog);
  }
}

main();
