import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMergedCatalog } from './lib/product-catalog-loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, 'dist');
const baseUrl = 'https://www.turath-egypt.com';

let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`SEO validation failed: ${message}`);
    failures++;
    process.exitCode = 1;
  }
}

function readDist(relativePath) {
  const filePath = path.join(distDir, relativePath);
  assert(fs.existsSync(filePath), `Missing build output: ${relativePath}`);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}

function getVisibleSlideData(html) {
  const match = html.match(/(?:const|var|let)\s+(?:sliderData|masterpiecesData)\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  try { return JSON.parse(match[1]); } catch (error) { return []; }
}

function getSchemas(html, fileLabel) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  return blocks.map((match, index) => {
    try {
      return JSON.parse(match[1].trim());
    } catch (error) {
      assert(false, `Invalid JSON-LD in ${fileLabel}, block ${index + 1}: ${error.message}`);
      return null;
    }
  }).filter(Boolean);
}

const englishHtml = readDist('index.html');
const arabicHtml = readDist('ar.html');
const sitemapXml = readDist('sitemap.xml');
const robotsTxt = readDist('robots.txt');
const llmsTxt = readDist('llms.txt');
const llmsFullTxt = readDist('llms-full.txt');
const portfolioIndexHtml = readDist('products/index.html');

// 1. Homepages canonical, hreflang, and Organization/LocalBusiness
assert(englishHtml.includes(`<link rel="canonical" href="${baseUrl}/">`), 'English homepage uses the root canonical URL');
assert(arabicHtml.includes(`<link rel="canonical" href="${baseUrl}/ar">`), 'Arabic homepage uses the clean /ar canonical URL');
assert(englishHtml.includes(`hreflang="ar" href="${baseUrl}/ar"`) && !englishHtml.includes(`${baseUrl}/ar.html`), 'English homepage hreflang points to clean /ar URL');
assert(arabicHtml.includes(`hreflang="ar" href="${baseUrl}/ar"`) && !arabicHtml.includes(`${baseUrl}/ar.html`), 'Arabic homepage hreflang points to clean /ar URL');

for (const [label, html] of [['English homepage', englishHtml], ['Arabic homepage', arabicHtml]]) {
  assert(/<title>[^<]+<\/title>/i.test(html), `${label} has a title`);
  assert(/<meta\s+name="description"\s+content="[^"]+"/i.test(html), `${label} has a meta description`);
  const titleText = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const descriptionText = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
  assert(titleText.length <= 60, `${label} title is 60 characters or fewer`);
  assert(descriptionText.length <= 160, `${label} description is 160 characters or fewer`);
  assert(!/<meta\s+name=["']keywords["']/i.test(html), `${label} does not use obsolete meta keywords`);
  assert(!/<meta\s+name=["']geo\.|<meta\s+name=["']ICBM["']/i.test(html), `${label} does not publish unverified geographic coordinate tags`);
  assert(/id=["']gallery["']/i.test(html), `${label} exposes the collections gallery anchor`);
  const schemas = getSchemas(html, label);
  const businesses = schemas.filter(schema =>
    schema['@id'] === `${baseUrl}/#organization` &&
    (Array.isArray(schema['@type']) ? schema['@type'].includes('LocalBusiness') : schema['@type'] === 'LocalBusiness')
  );
  assert(businesses.length === 1, `${label} has exactly one canonical LocalBusiness identity`);
  const organizationIdentities = schemas.filter(schema =>
    schema['@id'] === `${baseUrl}/#organization` &&
    (Array.isArray(schema['@type']) ? schema['@type'].some(type => ['Organization', 'LocalBusiness', 'Manufacturer'].includes(type)) : ['Organization', 'LocalBusiness', 'Manufacturer'].includes(schema['@type']))
  );
  assert(organizationIdentities.length === 1, `${label} has one unified organization identity with no duplicate node`);
  const business = businesses[0];
  if (business) {
    assert(business.foundingDate === '2012', `${label} preserves TURATH founding year 2012`);
    assert(business.name === 'تراث | TURATH', `${label} uses official brand name "تراث | TURATH"`);
    assert(Array.isArray(business['@type']) && business['@type'].includes('LocalBusiness') && business['@type'].includes('Manufacturer'), `${label} declares unified LocalBusiness + Manufacturer types`);
    assert(business.slogan === 'Devoted to creativity.', `${label} preserves official slogan`);
    assert(business.email === 'Turath@turath-egypt.com', `${label} uses official contact email`);
    assert(business.telephone === '+201016771010', `${label} uses official phone number`);
    assert(Array.isArray(business.sameAs) && business.sameAs.includes('https://wa.me/201016771010'), `${label} includes WhatsApp in sameAs`);
    assert(business.areaServed === 'Worldwide', `${label} states Worldwide service area`);
    for (const term of ['نحاس أصفر', 'نحاس أحمر', 'نحاس معتق', 'نحاس مطروق']) {
      assert(Array.isArray(business.knowsAbout) && business.knowsAbout.includes(term), `${label} knowsAbout includes "${term}"`);
    }
    const expectedStreetAddress = label === 'Arabic homepage'
      ? 'وكالة كحلا، باب النصر، حي الجمالية'
      : 'Wekalet Kahla, Bab El-Nasr';
    assert(business.address?.streetAddress === expectedStreetAddress, `${label} has the correct localized Kahla Building street address`);
    assert((business.sameAs || []).some(u => u.includes('facebook.com')), `${label} links the official Facebook profile`);
    assert((business.sameAs || []).some(u => u.includes('instagram.com/turath_egypt')), `${label} links the official Instagram profile`);
    assert(!business.priceRange && !business.currenciesAccepted && !business.paymentAccepted && !business.openingHoursSpecification, `${label} does not publish unverified pricing, payment, currency or opening hours`);
    assert(!JSON.stringify(business.sameAs || []).includes('wikidata.org'), `${label} has no unrelated Wikidata links`);
    assert(!(business.contactPoint || []).some(point => point.contactOption === 'TollFree'), `${label} does not label a mobile number toll-free`);
  }
  assert(!html.includes('Turath Egypt - ورشة تراث'), `${label} contains no stale "Turath Egypt - ورشة تراث" Organization node`);
  const jsonLdBlocks = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const rawSloganCount = jsonLdBlocks.reduce((acc, m) => acc + (m[1].match(/"slogan"\s*:/g) || []).length, 0);
  assert(rawSloganCount === 1, `${label} has exactly 1 "slogan" property in JSON-LD (found ${rawSloganCount})`);
}

// 2. Category pages cleanUrls + mirrors wording
const categoryFiles = [
  'lighting.html', 'lighting-ar.html',
  'mirrors.html', 'mirrors-ar.html',
  'tables.html', 'tables-ar.html',
  'handles.html', 'handles-ar.html',
  'handrails.html', 'handrails-ar.html',
  'decor.html', 'decor-ar.html',
  'wall-art.html', 'wall-art-ar.html',
  'partitions.html', 'partitions-ar.html',
  'tableware.html', 'tableware-ar.html',
  'masterpieces.html', 'masterpieces-ar.html',
  'action.html', 'action-ar.html'
];

const catalog = loadMergedCatalog(rootDir);

for (const file of categoryFiles) {
  const html = readDist(file);
  const slug = file.replace(/\.html$/i, '');
  const expectedCanonical = `${baseUrl}/${slug}`;
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  assert(canonical === expectedCanonical, `Category ${file} uses clean canonical URL (${expectedCanonical})`);
  const isArabicPage = slug.endsWith('-ar');
  const baseSlug = isArabicPage ? slug.slice(0, -3) : slug;
  const expectedEnglish = `${baseUrl}/${baseSlug}`;
  const expectedArabic = `${baseUrl}/${baseSlug}-ar`;
  assert(new RegExp(`<html[^>]*lang=["']${isArabicPage ? 'ar' : 'en'}["']`, 'i').test(html), `Category ${file} declares the correct document language`);
  assert(html.includes(`hreflang="en" href="${expectedEnglish}"`), `Category ${file} links its English language counterpart`);
  assert(html.includes(`hreflang="ar" href="${expectedArabic}"`), `Category ${file} links its Arabic language counterpart`);
  assert(html.includes(`hreflang="x-default" href="${expectedEnglish}"`), `Category ${file} has the English x-default URL`);
  const returnHandler = html.match(/<script>\s*window\.addEventListener\('pageshow', function \(event\) \{[\s\S]*?<\/script>/i)?.[0] || '';
  assert(returnHandler.includes('event.persisted') && returnHandler.includes('performance.navigation.type === 2'), `Category ${file} preserves the original browser back/forward handler`);
  assert(returnHandler.includes('display: none !important'), `Category ${file} preserves the original instant preloader hide on history return`);
  assert(returnHandler.includes('}, 500);'), `Category ${file} preserves the original 500ms return fade`);
  const originalDismissal = html.match(/<script id="turath-preloader-dismissal">[\s\S]*?<\/script>/i)?.[0] || '';
  assert(originalDismissal.includes('setTimeout(dismissPreloader, 250)') && originalDismissal.includes('setTimeout(dismissPreloader, 400)'), `Category ${file} preserves the original preloader dismissal timing`);
  if (isArabicPage && !slug.startsWith('action')) {
    assert(html.includes("prevBtn.href = '/products/' + __prevItem.id + '/?lang=ar';"), `Arabic category ${file} opens product details in Arabic`);
    assert(html.includes("nextBtn.href = '/products/' + __nextItem.id + '/?lang=ar';"), `Arabic category ${file} preserves Arabic on next product navigation`);
  }
  const dynamicMetaStart = html.indexOf('function updateTurathDynamicMeta');
  if (dynamicMetaStart >= 0) {
    const slideUrlUpdate = html.indexOf("selectedUrl.searchParams.set('product', item.id)", dynamicMetaStart);
    const metadataReturn = html.indexOf('return;', slideUrlUpdate);
    const metadataMutation = html.indexOf('document.title = title;', dynamicMetaStart);
    assert(slideUrlUpdate > dynamicMetaStart && metadataReturn > slideUrlUpdate && metadataMutation > metadataReturn, `Category ${file} keeps its canonical and category metadata stable while preserving slide selection`);
  }
  assert(!html.includes(`${baseUrl}/${file}`), `Category ${file} does not advertise redirected .html URL`);
  assert(!/Solid Brass Mirrors|مرايا نحاس أصفر/.test(html), `Category ${file} uses updated "Brass & Copper Mirrors" label`);
  assert(!/<meta\s+name=["']keywords["']/i.test(html), `Category ${file} does not use obsolete meta keywords`);
  assert(!/<meta\s+name=["']geo\.|<meta\s+name=["']ICBM["']/i.test(html), `Category ${file} does not publish unverified geographic coordinate tags`);
  const nodes = getSchemas(html, file).flatMap(schema => schema['@graph'] || [schema]);
  const collectionPage = nodes.find(node => node && node['@type'] === 'CollectionPage');
  assert(Boolean(collectionPage), `Category ${file} has a CollectionPage schema`);

  if (!slug.startsWith('action')) {
    const categorySlug = slug.replace(/-ar$/i, '');
    const isArabic = slug.endsWith('-ar');
    const expectedItems = catalog.categories[categorySlug]?.items || [];
    const visibleSlides = getVisibleSlideData(html);
    const visibleById = new Map(visibleSlides.filter(item => item && item.id).map(item => [item.id, item]));
    for (const item of expectedItems) {
      const slide = visibleById.get(item.id);
      assert(Boolean(slide), `Category ${file} exposes visible slide data for ${item.id}`);
      if (slide) {
        const visibleEnglish = String(slide.desc || slide.description || slide.descEn || '').trim();
        const visibleArabic = String(slide.descAr || slide.descriptionAr || '').trim();
        assert(slide.title === item.title, `Category ${file} visible title for ${item.id} matches the approved catalog`);
        assert(slide.titleAr === item.titleAr, `Category ${file} visible Arabic title for ${item.id} matches the approved catalog`);
        assert(visibleEnglish.split(/\s+/).filter(Boolean).length >= 25, `Category ${file} visible English description for ${item.id} has at least 25 words`);
        assert(!/defined by|design details of|design centres on|brings together the design details|created as a distinctive lighting piece|this mirror centres on|this door pull is distinguished/i.test(visibleEnglish), `Category ${file} visible English description for ${item.id} is not generic placeholder copy`);
        assert(visibleArabic.length >= 40 && /[\u0600-\u06FF]/.test(visibleArabic), `Category ${file} visible Arabic description for ${item.id} is present`);
      }
    }
    const itemList = collectionPage?.mainEntity;
    assert(itemList?.['@type'] === 'ItemList', `Category ${file} uses ItemList as its mainEntity`);
    assert(itemList?.numberOfItems === expectedItems.length, `Category ${file} ItemList count matches the active catalog`);
    assert(Array.isArray(itemList?.itemListElement) && itemList.itemListElement.length === expectedItems.length, `Category ${file} ItemList entries match the active catalog`);
    assert(!nodes.some(node => node && node['@type'] === 'Product'), `Category ${file} does not expose Product rich-result nodes`);
    for (let index = 0; index < expectedItems.length; index++) {
      const item = expectedItems[index];
      const entry = itemList?.itemListElement?.[index];
      const canonicalEnUrl = item.isShowcaseOf || (item.canonicalUrl ? `${baseUrl}${item.canonicalUrl}` : `${baseUrl}/products/${item.id}/`);
      const expectedUrl = isArabic
        ? (item._catSlug === 'action' ? `${baseUrl}/products/${item.id}/?lang=ar` : canonicalEnUrl.replace(`${baseUrl}/products/`, `${baseUrl}/ar/products/`))
        : canonicalEnUrl;
      assert(entry?.['@type'] === 'ListItem', `Category ${file} entry ${index + 1} is a ListItem`);
      assert(entry?.name === (isArabic ? (item.titleAr || item.title) : item.title), `Category ${file} entry ${index + 1} name matches the catalog`);
      assert(entry?.item === expectedUrl, `Category ${file} entry ${index + 1} URL matches the canonical product target`);
      assert(typeof entry?.item === 'string', `Category ${file} entry ${index + 1} does not nest a Product object`);
    }
  }
}

// 3. Dynamic Catalog SSG pages (counts are derived from the active merged catalog)
const allItems = Object.entries(catalog.categories || {}).flatMap(([catSlug, catObj]) =>
  (catObj.items || []).map(item => ({ ...item, _catSlug: catSlug }))
);
const physicalProducts = allItems.filter(item => item._catSlug !== 'action');
const actionVideos = allItems.filter(item => item._catSlug === 'action');
const canonicalProducts = allItems.filter(item => !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf);
const canonicalPhysicalProducts = physicalProducts.filter(item => !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf);

const explicitlyRemovedProductIds = [
  'lighting-item-16', 'lighting-item-31', 'mirrors-item-1',
  'mirrors-item-14', 'handles-item-9', 'decor-item-9', 'tableware-item-4'
];
const activeProductIds = new Set(allItems.map(item => item.id));
const activeSheetProductIds = new Set(allItems.map(item => item.sheetProductId).filter(Boolean));
const unsupportedPublicCopyPattern = /\b(?:pure|solid)\s+(?:brass|red\s+copper|copper)\b|\bhigh[-\s]?purity\b|نحاس\s+أصفر\s+عالي\s+النقاء|نحاس\s+أحمر\s+عالي\s+النقاء|نحاس خالص|نحاس أحمر نقي|Historic Cairo|القاهرة التاريخية|القاهرة المعز/i;
// Retired products must not remain linked from either homepage's crawlable directory.
for (const homepagePath of ['index.html', 'ar.html']) {
  const homepageHtml = readDist(homepagePath);
  for (const removedId of explicitlyRemovedProductIds) {
    assert(!homepageHtml.includes(`/products/${removedId}/`), `${homepagePath} does not link to retired product ${removedId}`);
  }
}

for (const removedId of explicitlyRemovedProductIds) {
  assert(!activeProductIds.has(removedId), `Removed product ${removedId} is absent from the active catalog`);
  assert(!fs.existsSync(path.join(distDir, 'products', removedId, 'index.html')), `Removed product ${removedId} has no clean-URL product page`);
  assert(!fs.existsSync(path.join(distDir, 'products', `${removedId}.html`)), `Removed product ${removedId} has no legacy HTML product page`);
}

// Retired catalogue metadata must not survive in any category template.
for (const slug of Object.keys(catalog.categories || {})) {
  if (slug === 'action') continue;
  for (const categoryPath of [`${slug}.html`, `${slug}-ar.html`]) {
    const categoryHtml = readDist(categoryPath);
    assert(!unsupportedPublicCopyPattern.test(categoryHtml), `${categoryPath} contains no unverified purity or outdated-location claims`);
    const catalogMatch = categoryHtml.match(/var\s+__turathCatalog\s*=\s*(\[[\s\S]*?\]);/);
    if (!catalogMatch) continue;
    let catalogEntries = [];
    try { catalogEntries = JSON.parse(catalogMatch[1]); }
    catch (error) {
      assert(false, `${categoryPath} has parseable __turathCatalog JSON: ${error.message}`);
      continue;
    }
    assert(Array.isArray(catalogEntries), `${categoryPath} __turathCatalog is an array`);
    for (const entry of catalogEntries) {
      const active = entry && (
        activeProductIds.has(entry.id) ||
        activeSheetProductIds.has(entry.id) ||
        (entry.sheetProductId && activeSheetProductIds.has(entry.sheetProductId))
      );
      assert(Boolean(active), `${categoryPath} __turathCatalog contains only active catalog records (found ${entry?.id || 'unknown'})`);
    }
  }
}

let productPageSchemaCount = 0;
let videoSchemaCount = 0;

for (const item of allItems) {
  const html = readDist(path.join('products', item.id, 'index.html'));
  assert(!html.includes('<!-- Semantic Crawlable Catalog Index'), `Product page products/${item.id}/index.html does not inherit category catalog`);
  // Product-page preloader behavior is unchanged by the category-only restoration.
  // Do not enforce category pageshow/dismissal behavior on product templates.
  const pageTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const pageDescription = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
  assert(pageTitle.length > 0 && pageTitle.length <= 60, `Product page ${item.id} has a concise title (60 characters or fewer)`);
  const pageCanonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1] || '';
  const pageOgUrl = html.match(/<meta\s+property="og:url"\s+content="([^"]+)"/i)?.[1] || '';
  const pageTwitterUrl = html.match(/<meta\s+name="twitter:url"\s+content="([^"]+)"/i)?.[1] || '';
  const pageOgType = html.match(/<meta\s+property="og:type"\s+content="([^"]+)"/i)?.[1] || '';
  const expectedPageCanonical = item.isShowcaseOf || (item.canonicalUrl ? `${baseUrl}${item.canonicalUrl}` : `${baseUrl}/products/${item.id}/`);
  // Independent Arabic pages are generated only for canonical physical products;
  // showcase aliases keep their canonical target and must not be required to duplicate it.
  if (item._catSlug !== 'action' && !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf) {
    const arabicHtml = readDist(path.join('ar', 'products', item.id, 'index.html'));
    const expectedArabicCanonical = expectedPageCanonical.replace(baseUrl + '/products/', baseUrl + '/ar/products/');
    const arabicCanonical = arabicHtml.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1] || '';
    const arabicOgUrl = arabicHtml.match(/<meta\s+property="og:url"\s+content="([^"]+)"/i)?.[1] || '';
    const arabicTwitterUrl = arabicHtml.match(/<meta\s+name="twitter:url"\s+content="([^"]+)"/i)?.[1] || '';
    assert(/<html[^>]*lang="ar"[^>]*dir="rtl"/i.test(arabicHtml), 'Arabic product page ' + item.id + ' is server-rendered with lang=ar and dir=rtl');
    assert(arabicCanonical === expectedArabicCanonical, 'Arabic product page ' + item.id + ' has its independent clean canonical URL');
    assert(arabicOgUrl === expectedArabicCanonical && arabicTwitterUrl === expectedArabicCanonical, 'Arabic product page ' + item.id + ' social URLs match its canonical');
    assert(arabicHtml.includes('hreflang="en" href="' + expectedPageCanonical + '"') && arabicHtml.includes('hreflang="ar" href="' + expectedArabicCanonical + '"') && arabicHtml.includes('hreflang="x-default" href="' + expectedPageCanonical + '"'), 'Arabic product page ' + item.id + ' has reciprocal language alternates');
    const arabicTitle = arabicHtml.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
    const arabicDescription = arabicHtml.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
    const arabicH1 = arabicHtml.match(/<h1\s+id="slider-title"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '';
    assert(arabicTitle.length > 0 && arabicTitle.length <= 80, 'Arabic product page ' + item.id + ' has a localized title');
    assert(arabicDescription.length > 0 && arabicDescription.length <= 170, 'Arabic product page ' + item.id + ' has a localized meta description');
    assert(arabicH1.trim().includes(String(item.titleAr || item.title).trim()), 'Arabic product page ' + item.id + ' pre-renders the Arabic product title');
    assert(/[\u0600-\u06FF]/.test(arabicHtml) && arabicHtml.includes('مدة التصنيع من ١٠ إلى ٢٥ يوم'), 'Arabic product page ' + item.id + ' contains Arabic copy and the approved manufacturing-time statement');
    const arabicNodes = getSchemas(arabicHtml, 'ar/products/' + item.id + '/index.html').flatMap(schema => schema['@graph'] || [schema]);
    const arabicWebPage = arabicNodes.find(node => node && node['@type'] === 'WebPage');
    const arabicItem = arabicNodes.find(node => node && node['@type'] === 'CreativeWork');
    const arabicOrg = arabicNodes.find(node => node && node['@type'] === 'Organization' && node['@id'] === `${baseUrl}/#organization`);
    assert(Boolean(arabicOrg?.name) && Boolean(arabicOrg?.url) && Boolean(arabicOrg?.logo), 'Arabic page ' + item.id + ' defines a complete inline Organization node');
    assert(arabicNodes.filter(node => node && node['@type'] === 'Product').length === 0, 'Arabic page ' + item.id + ' emits no Product entity');
    assert(arabicWebPage?.inLanguage === 'ar' && arabicWebPage?.url === expectedArabicCanonical, 'Arabic product page ' + item.id + ' has localized WebPage schema');
    assert(arabicWebPage?.mainEntity?.['@id'] === baseUrl + '/ar/products/' + item.id + '/#item', 'Arabic WebPage ' + item.id + ' points to its localized CreativeWork entity');
    assert(Boolean(arabicItem) && arabicItem?.['@id'] === baseUrl + '/ar/products/' + item.id + '/#item', 'Arabic page ' + item.id + ' publishes its localized CreativeWork entity');
    assert(arabicItem?.url === expectedArabicCanonical && arabicItem?.mainEntityOfPage?.['@id'] === baseUrl + '/ar/products/' + item.id + '/#webpage', 'Arabic CreativeWork ' + item.id + ' uses its actual Arabic URL and mainEntityOfPage');
    assert(!arabicItem?.offers && !arabicItem?.price && !arabicItem?.availability && !arabicItem?.aggregateRating && !arabicItem?.review && !arabicItem?.brand && !arabicItem?.category && !arabicItem?.publisher, 'Arabic CreativeWork ' + item.id + ' contains no Product-only, publisher, or invented commercial properties');
    assert(arabicItem?.creator?.['@id'] === `${baseUrl}/#organization`, 'Arabic CreativeWork ' + item.id + ' keeps creator linked to TURATH Organization');
    assert(arabicWebPage?.publisher?.['@id'] === `${baseUrl}/#organization`, 'Arabic WebPage ' + item.id + ' keeps publisher linked to TURATH Organization');
  }
  assert(pageCanonical === expectedPageCanonical, `Page ${item.id} canonical matches its primary portfolio URL`);
  assert(pageOgUrl === expectedPageCanonical, `Page ${item.id} Open Graph URL matches canonical`);
  assert(pageTwitterUrl === expectedPageCanonical, `Page ${item.id} Twitter URL matches canonical`);
  assert(pageOgType === (item._catSlug === 'action' ? 'video.other' : 'website'), `Page ${item.id} uses a non-commerce Open Graph type`);
  assert(/<meta\s+name="robots"\s+content="index, follow/i.test(html), `Page ${item.id} is indexable`);
  assert(pageDescription.length > 0 && pageDescription.length <= 170, `Product page ${item.id} has a concise meta description (170 characters or fewer)`);
  assert(/[.!?]$/.test(pageDescription), `Product page ${item.id} meta description is a complete sentence`);
  const visibleDescription = html.match(/<p\s+id="slider-desc"[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
  const visibleDescriptionText = visibleDescription.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
  const visibleWordCount = visibleDescriptionText.split(/\s+/).filter(Boolean).length;
  if (item._catSlug !== 'action') {
    assert(visibleDescriptionText.includes('Manufacturing time is 10 to 25 days.'), `Portfolio page ${item.id} preserves the approved 10-to-25-day manufacturing time`);
    assert(visibleDescriptionText.includes('Delivery is quoted by destination; we ship worldwide.'), `Portfolio page ${item.id} keeps delivery destination-dependent and confirms worldwide shipping`);
    assert(html.includes('مدة التصنيع من ١٠ إلى ٢٥ يوم.'), `Portfolio page ${item.id} embeds the approved Arabic manufacturing time`);
    assert(html.includes('التوصيل بيتحدد حسب المكان، وبنشحن لكل أنحاء العالم.'), `Portfolio page ${item.id} embeds destination-dependent Arabic delivery and worldwide shipping`);
    assert(visibleWordCount >= 25, `Portfolio page ${item.id} has useful visible descriptive copy (at least 25 words; found ${visibleWordCount})`);
    assert(!/design defined by|design centres on|design details of|this lighting piece brings together/i.test(visibleDescriptionText), `Portfolio page ${item.id} does not use generic description placeholders`);
    assert(!html.includes('turath-product-language-toggle') && !html.includes('data-turath-language'), `Portfolio page ${item.id} has no redundant in-page language switch`);
    assert(html.includes('id="turath-product-language-context"'), `Portfolio page ${item.id} inherits language from the main navigation`);
    assert(html.includes("window.location.pathname.startsWith('/ar/products/')") && html.includes("new URLSearchParams(window.location.search).get('lang') === 'ar'"), `Portfolio page ${item.id} supports both clean Arabic routes and legacy ?lang=ar state`);
    assert(html.includes("window.__turathProductLanguage === 'ar'"), `Portfolio page ${item.id} renders its title and description in the inherited language`);
    assert(html.includes("backLink.href = language === 'ar' ? '/" + item._catSlug + "-ar' : '/" + item._catSlug + "';"), `Portfolio page ${item.id} returns to the matching language collection`);
    assert(html.includes("if (!url.pathname.startsWith('/ar/')) url.pathname = '/ar' + url.pathname;") && html.includes("url.searchParams.delete('lang')"), `Portfolio page ${item.id} navigates Arabic products through clean /ar/products/ URLs`);
    assert(html.includes('id="turath-product-language-navigation"'), `Portfolio page ${item.id} includes language-aware product navigation`);
    assert(/"descriptionAr"\s*:\s*"[^"]*[\u0600-\u06FF]/.test(html), `Portfolio page ${item.id} embeds an Arabic product description`);
  }
  const nodes = getSchemas(html, `products/${item.id}/index.html`).flatMap(s => s['@graph'] || [s]);
  if (item._catSlug === 'action') {
    const video = nodes.find(n => n && n['@type'] === 'VideoObject');
    const videoOrg = nodes.find(n => n && n['@type'] === 'Organization' && n['@id'] === `${baseUrl}/#organization`);
    assert(Boolean(videoOrg?.name) && Boolean(videoOrg?.url) && Boolean(videoOrg?.logo), `Action page ${item.id} defines a complete inline Organization node`);
    assert(Boolean(video), `Action page products/${item.id}/index.html has VideoObject schema`);
    assert(Boolean(video?.contentUrl), `Video page ${item.id} has a non-empty content URL`);
    assert(Boolean(video?.thumbnailUrl?.length), `Video page ${item.id} has a thumbnail URL`);
    assert(video?.creator?.['@id'] === `${baseUrl}/#organization` && video?.publisher?.['@id'] === `${baseUrl}/#organization`, `Video page ${item.id} links creator and publisher to inline Organization`);
    assert(!('uploadDate' in (video || {})), `Video page ${item.id} omits unverified uploadDate`);
    if (video) videoSchemaCount++;
    assert(html.includes('id="turath-product-language-context"'), `Action page ${item.id} supports ?lang=ar`);
    assert(html.includes("window.__TURATH_PRODUCT_LANGUAGE === 'ar'"), `Action page ${item.id} switches its title and description to Arabic`);
    assert(html.includes('id="turath-action-language-navigation"'), `Action page ${item.id} preserves Arabic in navigation and sharing`);
    assert(html.includes('Noto+Sans+Arabic'), `Action page ${item.id} loads an Arabic font`);
    const filmsMatch = html.match(/const\s+filmsData\s*=\s*(\[[\s\S]*?\]);/);
    let films = [];
    try { films = filmsMatch ? JSON.parse(filmsMatch[1]) : []; } catch (_) {}
    const film = films.find(entry => entry && entry.id === item.id);
    assert(Boolean(film), `Action page ${item.id} embeds its matching video record`);
    assert(film?.titleAr && /[\u0600-\u06FF]/.test(film.titleAr), `Action page ${item.id} embeds an Arabic title`);
    assert(film?.descAr && /[\u0600-\u06FF]/.test(film.descAr), `Action page ${item.id} embeds an Arabic description`);
  } else {
    const expectedUrl = item.isShowcaseOf || (item.canonicalUrl ? `${baseUrl}${item.canonicalUrl}` : `${baseUrl}/products/${item.id}/`);
    const page = nodes.find(n => n && n['@type'] === 'WebPage');
    const itemEntity = nodes.find(n => n && n['@type'] === 'CreativeWork');
    const pageOrg = nodes.find(n => n && n['@type'] === 'Organization' && n['@id'] === `${baseUrl}/#organization`);
    assert(!unsupportedPublicCopyPattern.test(html), `Portfolio page ${item.id} contains no unverified purity or outdated-location claims`);
    assert(Boolean(pageOrg?.name) && Boolean(pageOrg?.url) && Boolean(pageOrg?.logo), `Portfolio page ${item.id} defines a complete inline Organization node`);
    assert(Boolean(page), `Portfolio page products/${item.id}/index.html has a WebPage node`);
    assert(Boolean(itemEntity), `Portfolio page products/${item.id}/index.html publishes CreativeWork structured data`);
    assert(nodes.filter(n => n && n['@type'] === 'Product').length === 0, `Portfolio page ${item.id} emits no Product node`);
    assert(page?.mainEntity?.['@id'] === `${baseUrl}/products/${item.id}/#item`, `Portfolio page ${item.id} WebPage mainEntity points at its CreativeWork`);
    assert(nodes.filter(n => n && n['@type'] === 'CreativeWork').length === 1, `Portfolio page ${item.id} publishes exactly one CreativeWork node`);
    if (itemEntity) {
      productPageSchemaCount++;
      assert(itemEntity['@id'] === `${baseUrl}/products/${item.id}/#item`, `Portfolio page ${item.id} CreativeWork @id is stable`);
      assert(itemEntity.name === item.title, `Portfolio page ${item.id} CreativeWork name matches catalog`);
      assert(itemEntity.url === expectedUrl, `Portfolio page ${item.id} CreativeWork URL matches canonical portfolio target`);
      assert(Boolean(itemEntity.description), `Portfolio page ${item.id} CreativeWork has a description`);
      assert(Array.isArray(itemEntity.image) ? itemEntity.image.length > 0 : Boolean(itemEntity.image), `Portfolio page ${item.id} CreativeWork has an image`);
      assert(itemEntity.creator?.['@id'] === `${baseUrl}/#organization`, `Portfolio page ${item.id} CreativeWork keeps creator linked to TURATH Organization`);
      assert(!('publisher' in itemEntity), `Portfolio page ${item.id} CreativeWork omits publisher`);
      assert(Boolean(itemEntity.about?.name), `Portfolio page ${item.id} CreativeWork includes its catalog topic via about`);
      if (item.material) assert(itemEntity.material === item.material, `Portfolio page ${item.id} CreativeWork preserves its verified catalog material`);
      assert(itemEntity.mainEntityOfPage?.['@id'] === `${baseUrl}/products/${item.id}/#webpage`, `Portfolio CreativeWork ${item.id} points to its WebPage`);
      assert(page?.inLanguage === 'en', `Portfolio WebPage ${item.id} declares its language`);
      assert(Boolean(page?.isPartOf?.url), `Portfolio WebPage ${item.id} links to its collection page`);
      assert(!('offers' in itemEntity) && !('aggregateRating' in itemEntity) && !('review' in itemEntity) && !('brand' in itemEntity) && !('category' in itemEntity), `Portfolio CreativeWork page ${item.id} publishes no Product-only or invented commercial properties`);
      assert(page?.publisher?.['@id'] === `${baseUrl}/#organization`, `Portfolio WebPage ${item.id} is associated with TURATH publisher`);
    }

    const h1Blocks = [...html.matchAll(/<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/gi)];
    assert(h1Blocks.length === 1, `Product page ${item.id} has exactly one <h1> (found ${h1Blocks.length})`);
    if (h1Blocks.length === 1) {
      assert(/id=["']slider-title["']/i.test(h1Blocks[0][0]), `Product page ${item.id} keeps the product title as its <h1>`);
      const normalize = (value) => String(value)
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
      assert(normalize(h1Blocks[0][1]) === normalize(item.title), `Product page ${item.id} <h1> is exactly the product title`);
    }
  }
}

assert(productPageSchemaCount === physicalProducts.length, `CreativeWork schemas (${productPageSchemaCount}) match physical portfolio works (${physicalProducts.length})`);

// 4. Sitemap & Feed
const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
const expectedSitemapCount = 2 + 1 + categoryFiles.length + canonicalProducts.length + canonicalPhysicalProducts.length;
assert(sitemapUrls.length === expectedSitemapCount, `Sitemap URL count (${sitemapUrls.length}) matches expected (${expectedSitemapCount})`);
assert(new Set(sitemapUrls).size === sitemapUrls.length, 'Sitemap URLs are all unique');
assert(!sitemapUrls.some(url => /\.html(?:$|[?#])/i.test(url)), 'Sitemap contains only clean URLs (no .html)');
assert(!/<lastmod>|<changefreq>|<priority>/i.test(sitemapXml), 'Sitemap does not publish synthetic modification dates or ignored priority hints');
assert(sitemapUrls.every(url => url.startsWith(baseUrl + '/')), 'Sitemap contains only absolute canonical URLs on the official www production host');
for (const item of canonicalPhysicalProducts) {
  assert(sitemapUrls.includes(baseUrl + '/ar/products/' + item.id + '/'), 'Sitemap includes Arabic product URL for ' + item.id);
}
assert(robotsTxt.includes(`Sitemap: ${baseUrl}/sitemap.xml`), 'robots.txt references the official www sitemap URL');
assert(!robotsTxt.includes('https://turath-egypt.com') && !robotsTxt.includes('turath-egypt.vercel.app'), 'robots.txt contains no non-canonical host references');

// Regression tests: prevent broken Arabic product/action/alias links and enforce Arabic CollectionPage URLs & official brand name
const brokenArLinkRe = /href=["']\/ar\/products\/(?:action-item-\d+|masterpieces-item-(?:3|4|6))\/?["']/i;
for (const arCheckFile of ['ar.html', 'action-ar.html', 'masterpieces-ar.html']) {
  const arCheckPath = path.join(distDir, arCheckFile);
  if (fs.existsSync(arCheckPath)) {
    const arContent = fs.readFileSync(arCheckPath, 'utf8');
    assert(!brokenArLinkRe.test(arContent), `${arCheckFile} contains no broken /ar/products/ action or masterpiece alias links`);
  }
}
for (const catFile of categoryFiles) {
  if (!catFile.endsWith('-ar.html') || catFile === 'action-ar.html') continue;
  const catHtml = readDist(catFile);
  const catSchemas = getSchemas(catHtml, catFile).flatMap(s => s['@graph'] || [s]);
  const coll = catSchemas.find(n => n && n['@type'] === 'CollectionPage');
  const entries = coll?.mainEntity?.itemListElement || [];
  for (const el of entries) {
    const u = String(el?.item || '');
    if (u.includes('/products/action-item-')) {
      assert(u.includes('?lang=ar'), `Arabic CollectionPage ${catFile} action link preserves ?lang=ar: ${u}`);
    } else if (u.includes('/products/')) {
      assert(u.includes('/ar/products/'), `Arabic CollectionPage ${catFile} uses Arabic canonical URL: ${u}`);
    }
  }
}
const sampleProductSchemas = getSchemas(readDist('products/lighting-item-8/index.html'), 'products/lighting-item-8/index.html').flatMap(s => s['@graph'] || [s]);
const sampleOrg = sampleProductSchemas.find(n => n && n['@type'] === 'Organization' && n['@id'] === `${baseUrl}/#organization`);
assert(sampleOrg?.name === 'تراث | TURATH', 'Product-page inline Organization uses official Arabic/English name "تراث | TURATH"');

assert(!fs.existsSync(path.join(distDir, 'feed.xml')), 'No misleading Merchant feed is generated for quotation-based products');
assert(!englishHtml.includes('/video/commute.webm'), 'Homepage does not reference the missing commute.webm asset');
assert(llmsTxt.includes('Manufacturing time: 10 to 25 days'), 'llms.txt states the approved 10–25 day manufacturing time');
assert(llmsTxt.includes('Shipping: Available worldwide'), 'llms.txt states worldwide shipping availability');
assert(llmsFullTxt.includes('Manufacturing time is 10 to 25 days'), 'llms-full.txt states the approved manufacturing time');
assert(llmsFullTxt.includes('Shipping is available worldwide'), 'llms-full.txt states worldwide shipping availability');
assert(!llmsFullTxt.includes('International shipping arrangements are discussed'), 'llms-full.txt has no contradictory limited-shipping wording');

// Guard every generated HTML/data/text output against unsupported purity or solid-metal claims.
function collectOutputFiles(directory, files = []) {
  if (!fs.existsSync(directory)) return files;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) collectOutputFiles(target, files);
    else if (/\.(?:html|json|txt|xml)$/i.test(entry.name)) files.push(target);
  }
  return files;
}
const generatedCopyFiles = collectOutputFiles(distDir);
const unsupportedMaterialClaim = /\b(?:pure|solid)\s+(?:red\s+)?(?:brass|copper)\b|\bhigh[-\s]?purity\s+brass\b|\b99\.9%\s*(?:pure\s*)?(?:red\s*)?copper\b|\bCuZn40\b|نحاس خالص|أعلى درجات النقاء|القاهرة التاريخية|القاهرة المعز/i;
// Owner-approved product descriptions are authoritative and are exempt from this guard:
// a phrase like "reads as a solid brass drum" describes an appearance, not a purity claim.
const approvedCopyVariants = new Set();
for (const item of allItems) {
  for (const text of [item.description, item.descriptionAr]) {
    const value = String(text || '').trim();
    if (!value) continue;
    approvedCopyVariants.add(value);
    approvedCopyVariants.add(value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  }
}
for (const filePath of generatedCopyFiles) {
  let content = fs.readFileSync(filePath, 'utf8');
  assert(!content.includes('turath-egypt.vercel.app'), `Generated output ${path.relative(distDir, filePath)} does not reference the retired Vercel host`);
  assert(!content.includes('https://turath-egypt.com'), `Generated output ${path.relative(distDir, filePath)} uses the official www domain, not the apex variant`);
  for (const approved of approvedCopyVariants) {
    if (content.includes(approved)) content = content.split(approved).join(' ');
  }
  assert(!unsupportedMaterialClaim.test(content), `Generated output ${path.relative(distDir, filePath)} contains no unsupported material or location claims`);
}

// 5. Portfolio index: descriptive page semantics, not a retail offer catalog
assert(/<title>TURATH Portfolio/i.test(portfolioIndexHtml), 'Portfolio index has a portfolio-focused title');
assert(portfolioIndexHtml.includes(`<link rel="canonical" href="${baseUrl}/products/">`), 'Portfolio index has a clean canonical URL');
assert(!/OfferCatalog|<meta[^>]+name="product:price/i.test(portfolioIndexHtml), 'Portfolio index does not imply retail offers or prices');
assert(!/Bespoke Solid Brass|solid brass/i.test(portfolioIndexHtml), 'Portfolio index avoids unsupported solid-brass claims');
const portfolioSchemas = getSchemas(portfolioIndexHtml, 'products/index.html').flatMap(s => s['@graph'] || [s]);
const portfolioCollection = portfolioSchemas.find(s => s && s['@type'] === 'CollectionPage');
assert(Boolean(portfolioCollection), 'Portfolio index has CollectionPage schema');
assert(portfolioCollection?.mainEntity?.['@type'] === 'ItemList', 'Portfolio index describes work with ItemList rather than OfferCatalog');
assert(portfolioCollection?.mainEntity?.numberOfItems > 0, 'Portfolio index ItemList contains portfolio entries');
for (const item of actionVideos) {
  const card = portfolioIndexHtml.match(new RegExp('<a\\b[^>]*href="[^"]*\\/products\\/' + item.id + '\\/[^"]*"[^>]*>[\\s\\S]*?<img\\b[^>]*src="([^"]+)"', 'i'));
  assert(card?.[1] === item.videoPoster, `Portfolio card for ${item.id} uses its product page poster`);
}

// 6. llms.txt & llms-full.txt
assert(llmsFullTxt.includes('https://www.turath-egypt.com/sitemap.xml'), 'llms-full.txt references the live XML sitemap as the catalog index');
assert(!/Total physical portfolio designs:\s*\d+/i.test(llmsFullTxt), 'llms-full.txt avoids stale fixed physical catalog totals');
assert(!/Total workshop action videos:\s*\d+/i.test(llmsFullTxt), 'llms-full.txt avoids stale fixed workshop video totals');
assert(!/Total standalone SSG pages:\s*\d+/i.test(llmsFullTxt), 'llms-full.txt avoids stale fixed standalone page totals');
for (const [name, content] of [['llms.txt', llmsTxt], ['llms-full.txt', llmsFullTxt]]) {
  assert(content.includes('Wekalet Kahla, Bab El-Nasr'), `${name} includes Wekalet Kahla, Bab El-Nasr`);
  assert(content.includes('Devoted to creativity.'), `${name} includes slogan "Devoted to creativity."`);
  assert(content.includes('Brass & Copper Mirrors'), `${name} uses "Brass & Copper Mirrors"`);
  assert(!/https:\/\/turath-egypt\.vercel\.app\/[a-z0-9-]+\.html/i.test(content), `${name} uses clean URLs without .html`);
}

if (failures === 0) {
  console.log(
    `SEO output validation PASSED: 2 homepages, ${categoryFiles.length} categories, ` +
    `${productPageSchemaCount} CreativeWork entities with no retail offers or prices, ` +
    `${videoSchemaCount} VideoObject schemas, ${sitemapUrls.length} sitemap URLs; no misleading Merchant feed.`
  );
} else {
  console.error(`SEO output validation FAILED with ${failures} error(s).`);
}
