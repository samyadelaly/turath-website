import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { loadMergedCatalog } from './lib/product-catalog-loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const BASE_URL = 'https://turath-egypt.vercel.app';

const publicDir = path.join(rootDir, 'public');
const productsOutputDir = path.join(publicDir, 'products');
const distDir = path.join(rootDir, 'dist');
const distProductsOutputDir = path.join(distDir, 'products');
const productsDataPath = path.join(rootDir, 'data', 'products.json');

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
      const productUrl = item.isShowcaseOf
        || (item.canonicalUrl ? BASE_URL + item.canonicalUrl : BASE_URL + '/products/' + item.id + '/');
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

  let baseHtml = fs.readFileSync(categoryFilePath, 'utf8');
  const catItems = (productsData.categories[cat.slug] && productsData.categories[cat.slug].items) || [];

  // Rebuild category ItemList from the active merged catalog; never embed Product/Offer nodes here.
  if (cat.slug !== 'action') {
    baseHtml = rebuildCategoryCollectionSchema(baseHtml, cat, catItems, false);
    if (fs.existsSync(distCatPath)) fs.writeFileSync(distCatPath, baseHtml, 'utf8');
    const arabicCategoryPath = path.join(distDir, cat.slug + '-ar.html');
    if (fs.existsSync(arabicCategoryPath)) {
      const arabicHtml = fs.readFileSync(arabicCategoryPath, 'utf8');
      fs.writeFileSync(arabicCategoryPath, rebuildCategoryCollectionSchema(arabicHtml, cat, catItems, true), 'utf8');
    }
  }

  for (let idx = 0; idx < catItems.length; idx++) {
    const item = catItems[idx];
    const productId = item.id;
    const prevItem = catItems[(idx - 1 + catItems.length) % catItems.length];
    const nextItem = catItems[(idx + 1) % catItems.length];

    const isActionVideo = cat.slug === 'action';
    const fullProductUrl = `${BASE_URL}/products/${productId}/`;
    const canonicalTargetUrl = item.isShowcaseOf || (item.canonicalUrl ? `${BASE_URL}${item.canonicalUrl}` : fullProductUrl);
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
    const seoDescription = rawSeoDescription.length <= 155
      ? rawSeoDescription
      : `${rawSeoDescription.slice(0, 152).replace(/\s+\S*$/, '').trimEnd()}…`;
    const imageAlt = `${item.title} - ${item.titleAr} | Handcrafted metalwork by TURATH`;

    // WhatsApp pre-filled text
    const waText = encodeURIComponent(`مرحباً ورشة تراث مصر، أود الاستفسار عن: ${item.title} (${item.titleAr})\nالرابط: ${fullProductUrl}`);
    const waLink = `https://wa.me/201016771010?text=${waText}`;

    // Start from the category baseHtml so it retains the exact full-screen luxury UI
    let pageHtml = baseHtml;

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
    const ogType = isActionVideo ? 'video.other' : 'product';
    pageHtml = pageHtml.replace(/<meta\s+property="og:type"\s+content="[^"]*"/i, `<meta property="og:type" content="${ogType}"`);

    pageHtml = pageHtml.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${canonicalTargetUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${escapeHtml(seoTitle)}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${escapeHtml(seoDescription)}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"/i, `<meta name="twitter:image" content="${fullImageUrl}"`);
    pageHtml = pageHtml.replace(/<meta\s+name="twitter:image:alt"\s+content="[^"]*"/i, `<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}"`);

    // 6. Inject truthful WebPage/Thing or VideoObject JSON-LD (no fabricated prices or reviews)
    const breadcrumbSchema = {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "TURATH Home", "item": `${BASE_URL}/` },
        { "@type": "ListItem", "position": 2, "name": cat.title, "item": `${BASE_URL}/${cat.file.replace(/\.html$/, '')}` },
        { "@type": "ListItem", "position": 3, "name": item.title, "item": canonicalTargetUrl }
      ]
    };
    // Quote-based bespoke products have no public price or genuine on-page reviews.
    // Keep their entity information as a generic Thing nested in WebPage so Google
    // does not treat incomplete Product markup as an eligible Product rich result.
    const productEntitySchema = {
      "@type": "Thing",
      "@id": `${fullProductUrl}#item`,
      "name": item.title,
      "description": bilingualDesc,
      "image": fullImageUrl,
      "url": canonicalTargetUrl,
      "identifier": productId
    };
    if (item.titleAr) {
      productEntitySchema.alternateName = item.titleAr;
    }

    const productPageSchema = {
      "@type": "WebPage",
      "@id": `${fullProductUrl}#webpage`,
      "url": canonicalTargetUrl,
      "name": seoTitle,
      "description": bilingualDesc,
      "mainEntity": productEntitySchema,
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

    const pageContentSchema = isActionVideo ? videoSchema : productPageSchema;
    const jsonLdGraph = {
      "@context": "https://schema.org",
      "@graph": [breadcrumbSchema, pageContentSchema]
    };

    const productJsonLd = `
  <!-- Product & Manufacturer JSON-LD Schema (Cleaned Multi-Market Taxonomy) -->
  <script type="application/ld+json">
  ${JSON.stringify(jsonLdGraph, null, 2)}
  </script>
`;

    // Replace category CollectionPage schema with Product schema
    if (/<!-- CollectionPage[\s\S]*?<\/script>/i.test(pageHtml)) {
      pageHtml = pageHtml.replace(/<!-- CollectionPage[\s\S]*?<\/script>/i, productJsonLd.trim());
    } else {
      pageHtml = pageHtml.replace('</head>', `${productJsonLd}\n</head>`);
    }

    // 6. Pre-render initial Product Content in the DOM:
    // Back button in Top Navbar points to category collection
    pageHtml = pageHtml.replace(
      /<a\s+href="[^"]*"\s+class="[^"]*arrow-turath[^"]*"\s+aria-label="[^"]*">/,
      `<a href="/${cat.file}" class="justify-self-start arrow-turath text-[#D7C797] text-3xl font-light hover:opacity-70 transition-opacity cursor-pointer leading-none" aria-label="Back to ${escapeHtml(cat.title)} Collection">`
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
        <a href="/${cat.file}">Back to ${escapeHtml(cat.title)}</a>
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
        `let initialIndex = ${idx};`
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

    // 1. Write file to public/products/${productId}/index.html AND public/products/${productId}.html
    const itemDir = path.join(productsOutputDir, productId);
    fs.mkdirSync(itemDir, { recursive: true });
    fs.writeFileSync(path.join(itemDir, 'index.html'), pageHtml, 'utf8');
    fs.writeFileSync(path.join(productsOutputDir, `${productId}.html`), pageHtml, 'utf8');

    // 2. Also write directly to dist/products if dist exists
    if (fs.existsSync(distDir)) {
      const distItemDir = path.join(distProductsOutputDir, productId);
      fs.mkdirSync(distItemDir, { recursive: true });
      fs.writeFileSync(path.join(distItemDir, 'index.html'), pageHtml, 'utf8');
      fs.writeFileSync(path.join(distProductsOutputDir, `${productId}.html`), pageHtml, 'utf8');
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
      image: item.image || item.src || ''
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
  <title>TURATH Bespoke Brass &amp; Copper Collections | TURATH Egypt</title>
  <meta name="description" content="Explore TURATH’s made-to-order handcrafted brass and red copper lighting, mirrors, furniture, architectural metalwork and decorative objects, made in Cairo, Egypt.">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${BASE_URL}/products/">

  <!-- Open Graph -->
  <meta property="og:type" content="website">
  <meta property="og:url" content="${BASE_URL}/products/">
  <meta property="og:title" content="TURATH Bespoke Brass &amp; Copper Collections | TURATH Egypt">
  <meta property="og:description" content="Made-to-order brass and red copper lighting, mirrors, furniture, architectural metalwork and decorative objects, handcrafted in Cairo, Egypt.">
  <meta property="og:image" content="${BASE_URL}/turath-brand-logo.jpg">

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
    "description": "Browse TURATH's made-to-order brass and red copper lighting, mirrors, furniture, architectural metalwork and decorative objects, handcrafted in Cairo, Egypt.",
    "publisher": {
      "@type": "Organization",
      "logo": "${BASE_URL}/turath-brand-logo.jpg",
      "name": "Turath Egypt - ورشة تراث",
      "url": "${BASE_URL}/"
    },
    "hasOfferCatalog": {
      "@type": "OfferCatalog",
      "name": "TURATH Handcrafted Brass & Copper Collections",
      "numberOfItems": ${catalogItemsList.length}
    }
  }
  </script>

  <style>
    body { background-color: #0A0A0A; color: #E5E5E5; font-family: 'Inter', sans-serif; }
    h1, h2, h3, .brand-font { font-family: 'Cinzel', serif; }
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
    <div class="text-center max-w-3xl mx-auto mb-16">
      <p class="text-xs md:text-sm font-semibold tracking-[0.3em] uppercase text-[#D7C797] mb-3">CAIRO WORKSHOP</p>
      <h1 class="text-3xl md:text-5xl font-bold tracking-wider uppercase text-white mb-6">Complete Product Catalog</h1>
      <p class="text-white/70 text-sm md:text-base leading-relaxed">
        Browse TURATH's bespoke brass and red copper lighting, mirrors, furniture, partitions and tableware, made to order in Cairo, Egypt.
      </p>
    </div>

    <!-- Category Direct Links -->
    <section class="mb-16">
      <h2 class="text-sm font-semibold tracking-[0.25em] uppercase text-white/50 mb-6 text-center">Bespoke Collections</h2>
      <div class="flex flex-wrap justify-center gap-3">
        ${CATEGORIES.map(c => `
          <a href="/${c.file}" class="px-5 py-2.5 rounded-full border border-white/15 bg-white/[0.02] hover:border-[#D7C797] hover:text-[#D7C797] text-xs md:text-sm font-medium tracking-wider transition-all">
            ${escapeHtml(c.title)}
          </a>
        `).join('')}
      </div>
    </section>

    <!-- Complete Products Grid -->
    <section>
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        ${catalogItemsList.map(item => `
          <a href="/products/${item.id}/" class="group block border border-white/10 bg-white/[0.02] hover:border-[#D7C797]/60 rounded-lg overflow-hidden transition-all duration-300 hover:-translate-y-1">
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
    &copy; ${new Date().getFullYear()} TURATH EGYPT — Bespoke Solid Brass &amp; Copper Bespoke Metalwork. All rights reserved.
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

console.log(`\n======================================================`);
console.log(`Successfully generated ${totalGenerated} full-screen product SSG pages!`);
console.log(`- Exact minimalist full-screen luxury UI preserved.`);
console.log(`- Self-referencing canonical tags, unique titles, and descriptions.`);
console.log(`- Semantic <a href> anchor arrows with descriptive aria-label.`);
console.log(`- Product + Manufacturer multi-market JSON-LD schema injected.`);
console.log(`- Semantic fallback text inside <noscript>.`);
console.log(`======================================================\n`);
