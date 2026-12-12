import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');
const baseUrl = 'https://turath-egypt.vercel.app';

function assert(condition, message) {
  if (!condition) {
    console.error(`SEO validation failed: ${message}`);
    process.exitCode = 1;
  }
}

function readDist(relativePath) {
  const filePath = path.join(distDir, relativePath);
  assert(fs.existsSync(filePath), `Missing build output: ${relativePath}`);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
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
const productsJson = fs.readFileSync(path.resolve(__dirname, '..', 'data', 'products.json'), 'utf8');

assert(englishHtml.includes(`<link rel="canonical" href="${baseUrl}/">`), 'English homepage uses the root canonical URL');
assert(arabicHtml.includes(`<link rel="canonical" href="${baseUrl}/ar">`), 'Arabic homepage uses the clean /ar canonical URL');
assert(indexHtmlUsesArabicCleanHreflang(englishHtml, baseUrl), 'English homepage hreflang points to the clean Arabic URL');

function indexHtmlUsesArabicCleanHreflang(html, origin) {
  return html.includes(`hreflang="ar" href="${origin}/ar"`) && !html.includes(`${origin}/ar.html`);
}

function hasValidHeadingOrder(html) {
  const levels = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map(match => Number(match[1]));
  return levels.every((level, index) => index === 0 || level <= levels[index - 1] + 1);
}

for (const [label, html] of [['English homepage', englishHtml], ['Arabic homepage', arabicHtml]]) {
  assert(/<title>[^<]+<\/title>/i.test(html), `${label} has a title`);
  assert(/<meta name="description" content="[^"]+"/i.test(html), `${label} has a meta description`);
  assert(hasValidHeadingOrder(html), `${label} heading levels do not skip a level`);
  assert(!/<meta\s+name=["']geo\./i.test(html) && !/<meta\s+name=["']ICBM["']/i.test(html) && !/"geo"\s*:\s*\{/i.test(html), `${label} does not publish unverified geographic coordinates`);
  assert(!/Historic Cairo|القاهرة التاريخية/i.test(html), `${label} avoids Historic Cairo positioning in brand copy`);
  const titleText = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const descriptionText = html.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
  assert(titleText.length <= 60, `${label} title is 60 characters or fewer`);
  assert(descriptionText.length <= 160, `${label} description is 160 characters or fewer`);
  assert(!html.includes('Unable to submit inquiry at this time') && !html.includes('تعذر إرسال الطلب حالياً'), `${label} does not expose a static form failure message`);
  assert(!/<meta\s+name=["']keywords["']/i.test(html), `${label} does not use obsolete meta keywords`);
  assert(!/most sought-after|best-selling|أكثر أعمالنا طلباً ومبيعاً/i.test(html), `${label} avoids unsupported bestseller claims`);
  const schemas = getSchemas(html, label);
  const businesses = schemas.filter(schema =>
    schema['@id'] === `${baseUrl}/#organization` &&
    (Array.isArray(schema['@type']) ? schema['@type'].includes('LocalBusiness') : schema['@type'] === 'LocalBusiness')
  );
  assert(businesses.length === 1, `${label} has exactly one canonical LocalBusiness identity`);
  const business = businesses[0];
  if (business) {
    assert(business.foundingDate === '2012', `${label} preserves TURATH founding year 2012`);
    assert((business.sameAs || []).includes('https://turath.myportfolio.com'), `${label} links the official portfolio`);
    assert(!business.currenciesAccepted && !business.paymentAccepted && !business.openingHoursSpecification, `${label} does not publish unverified payment, currency or opening-hour details`);
    assert(!JSON.stringify(business.hasOfferCatalog || {}).match(/sink|bathtub|faucet|range hood|shower/i), `${label} offer catalog stays within the published nine collections`);
    assert(!business.priceRange, `${label} does not invent a public price range`);
    assert(!JSON.stringify(business.sameAs || []).includes('wikidata.org'), `${label} has no unrelated Wikidata sameAs links`);
    assert((business.sameAs || []).includes('https://www.facebook.com/Egyptian.Turath'), `${label} links the official Facebook profile`);
    assert((business.sameAs || []).includes('https://www.instagram.com/turath_egypt/'), `${label} links the official Instagram profile`);
    assert(!(business.contactPoint || []).some(point => point.contactOption === 'TollFree'), `${label} does not label a mobile number toll-free`);
  }
}

let products;
try {
  products = JSON.parse(productsJson);
} catch (error) {
  assert(false, `Product source JSON is valid: ${error.message}`);
  products = { categories: {} };
}

const allProducts = Object.values(products.categories || {}).flatMap(category => category.items || []);
const canonicalProducts = allProducts.filter(item =>
  item.id && !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf
);

const publicDir = path.resolve(__dirname, '..', 'public');
for (const file of ['llms.txt', 'llms-full.txt']) {
  const filePath = path.join(publicDir, file);
  assert(fs.existsSync(filePath), `AI reference file exists: public/${file}`);
  if (fs.existsSync(filePath)) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert(!content.includes('.html'),
      `AI reference file public/${file} uses clean collection URLs`);
    assert(!content.includes('turath-egypt.com'), `AI reference file public/${file} does not advertise an unconnected custom domain`);
    assert(!/C26000|C36000|1,050°C|10mm|99\.9%|Incoterms|electrophoretic|oven-baked/i.test(content),
      `AI reference file public/${file} contains no unverified technical specifications or export terms`);
  }
}
const productIds = new Set();
const canonicalIds = new Set(canonicalProducts.map(item => item.id));

assert(Array.isArray(allProducts), 'Product catalog resolves to a product list');
for (const item of allProducts) {
  assert(Boolean(item.id), 'Every product has an ID');
  if (item.id) {
    assert(!productIds.has(item.id), `Product ID ${item.id} is unique`);
    productIds.add(item.id);
  }

  for (const field of ['title', 'titleAr', 'description', 'descriptionAr', 'image']) {
    assert(typeof item[field] === 'string' && item[field].trim().length > 0,
      `Product ${item.id || '(missing ID)'} has a non-empty ${field}`);
  }

  if (typeof item.image === 'string' && item.image.startsWith('/assets/')) {
    const imagePath = path.resolve(publicDir, item.image.replace(/^\//, ''));
    const isInsidePublic = imagePath.startsWith(publicDir + path.sep);
    assert(isInsidePublic && fs.existsSync(imagePath),
      `Product ${item.id} references an existing local image: ${item.image}`);
  }

  if (item.categorySlug === 'action') {
    assert(typeof item.videoUrl === 'string' && item.videoUrl.startsWith('/video/'), `Action video ${item.id} has a local video URL`);
    assert(typeof item.videoPoster === 'string' && item.videoPoster.startsWith('/assets/'), `Action video ${item.id} has a local poster`);
    if (item.videoUrl) {
      const videoPath = path.resolve(publicDir, item.videoUrl.replace(/^\//, ''));
      assert(videoPath.startsWith(publicDir + path.sep) && fs.existsSync(videoPath), `Action video ${item.id} references an existing local video`);
    }
    if (item.videoPoster) {
      const posterPath = path.resolve(publicDir, item.videoPoster.replace(/^\//, ''));
      assert(posterPath.startsWith(publicDir + path.sep) && fs.existsSync(posterPath), `Action video ${item.id} references an existing local poster`);
    }
  } else {
    assert(typeof item.material === 'string' && item.material.trim().length > 0, `Physical product ${item.id} has a confirmed material`);
    assert(!/\bsolid\s+(?:brass|copper)|\bpure\s+(?:brass|copper)|high-purity/i.test(`${item.title} ${item.description}`), `Product ${item.id} avoids unverified solid/pure material claims`);
  }

  if (item.canonicalId) {
    assert(canonicalIds.has(item.canonicalId),
      `Showcase product ${item.id} points to an existing canonical product: ${item.canonicalId}`);
  }
}

const physicalProducts = canonicalProducts.filter(item => item.categorySlug !== 'action');
const canonicalActionVideos = canonicalProducts.filter(item => item.categorySlug === 'action');
const allActionVideos = allProducts.filter(item => item.categorySlug === 'action');
assert(allActionVideos.length === 9, 'Catalog contains the nine confirmed workshop videos');

let productSchemaCount = 0;
let videoSchemaCount = 0;
const productSeoTitles = new Set();
for (const item of canonicalProducts) {
  const html = readDist(`products/${item.id}/index.html`);
  const seoTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const seoDescription = html.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
  assert(seoTitle.length > 0 && seoTitle.length <= 60, `Page ${item.id} has a concise title (60 characters or fewer)`);
  assert(seoDescription.length > 0 && seoDescription.length <= 160, `Page ${item.id} has a concise meta description (160 characters or fewer)`);
  assert(!productSeoTitles.has(seoTitle), `Page ${item.id} has a unique SEO title`);
  productSeoTitles.add(seoTitle);
  const nodes = getSchemas(html, `products/${item.id}/index.html`).flatMap(schema => schema['@graph'] || [schema]);

  if (item.categorySlug === 'action') {
    const videoNodes = nodes.filter(node => node && node['@type'] === 'VideoObject');
    const productNodes = nodes.filter(node => node && node['@type'] === 'Product');
    assert(videoNodes.length === 1, `Action video ${item.id} has exactly one VideoObject node`);
    assert(productNodes.length === 0, `Action video ${item.id} is not mislabeled as a Product`);
    if (videoNodes[0]) {
      videoSchemaCount++;
      assert(videoNodes[0].contentUrl === `${baseUrl}${encodeURI(item.videoUrl)}`, `Action video ${item.id} has its correct content URL`);
      assert((videoNodes[0].thumbnailUrl || []).includes(`${baseUrl}${item.videoPoster}`), `Action video ${item.id} uses its confirmed poster`);
      assert(videoNodes[0].publisher?.['@id'] === `${baseUrl}/#organization`, `Action video ${item.id} points to the canonical TURATH entity`);
    }
  } else {
    const productNodes = nodes.filter(node => node && node['@type'] === 'Product');
    assert(productNodes.length === 1, `Canonical product ${item.id} has exactly one Product node`);
    if (productNodes[0]) {
      productSchemaCount++;
      assert(productNodes[0]['@id'] === `${baseUrl}/products/${item.id}/#product`, `Product ${item.id} has its canonical @id`);
      assert(productNodes[0].manufacturer?.['@id'] === `${baseUrl}/#organization`, `Product ${item.id} points to the canonical TURATH entity`);
      assert(productNodes[0].countryOfOrigin?.name === 'Egypt', `Product ${item.id} has Egypt as country of origin`);
      assert(productNodes[0].material === item.material, `Product ${item.id} exposes its confirmed material`);
      assert(productNodes[0].keywords === item.keywords, `Product ${item.id} exposes its product-specific keywords`);
      assert(!productNodes[0].offers && !productNodes[0].aggregateRating && !productNodes[0].review, `Product ${item.id} has no fabricated prices or reviews`);
    }
  }
}
assert(productSchemaCount === physicalProducts.length, 'Every canonical physical product has one Product schema');
assert(videoSchemaCount === canonicalActionVideos.length, 'Every canonical workshop video has one VideoObject schema');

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
for (const file of categoryFiles) {
  const html = readDist(file);
  const slug = file.replace(/\.html$/i, '');
  const expectedCanonical = `${baseUrl}/${slug}`;
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  assert(canonical === expectedCanonical, `Category ${file} uses its clean canonical URL`);
  assert(!html.includes(`${baseUrl}/${file}`), `Category ${file} does not advertise its redirected .html URL`);
  assert(!html.includes("var canonical = item.id ?"), `Category ${file} does not replace its canonical with a product URL`);
  const categoryTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const categoryDescription = html.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
  assert(categoryTitle.length > 0 && categoryTitle.length <= 60, `Category ${file} title is 60 characters or fewer`);
  assert(categoryDescription.length > 0 && categoryDescription.length <= 160, `Category ${file} description is 160 characters or fewer`);
  assert(!/<meta\s+name=["']geo\./i.test(html) && !/<meta\s+name=["']ICBM["']/i.test(html) && !/"geo"\s*:\s*\{/i.test(html), `Category ${file} does not publish unverified geographic coordinates`);
  assert(!/Historic Cairo|القاهرة التاريخية/i.test(html), `Category ${file} avoids Historic Cairo positioning`);
  const nodes = getSchemas(html, file).flatMap(schema => schema['@graph'] || [schema]);
  const collectionPage = nodes.find(node => node && node['@type'] === 'CollectionPage');
  assert(Boolean(collectionPage), `Category ${file} has a CollectionPage schema`);
  if (collectionPage) {
    assert(collectionPage.url === expectedCanonical, `CollectionPage schema for ${file} uses its clean URL`);
    assert(typeof collectionPage.description === 'string' && collectionPage.description.length > 0, `CollectionPage schema for ${file} has an accurate description`);
    assert(typeof collectionPage.keywords === 'string' && collectionPage.keywords.length > 0, `CollectionPage schema for ${file} has category-specific keywords`);
    assert(!collectionPage.publisher?.areaServed, `CollectionPage schema for ${file} does not claim unverified service regions`);
    assert(!/solid brass|pure copper|high-purity|United States|United Kingdom/i.test(`${collectionPage.description} ${collectionPage.keywords}`), `CollectionPage schema for ${file} avoids unverified material and service-area claims`);
  }
}
const catalogHtml = readDist('products/index.html');
const catalogTitle = catalogHtml.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
const catalogDescription = catalogHtml.match(/<meta name="description" content="([^"]+)"/i)?.[1] || '';
assert(catalogTitle.length <= 60, 'Catalog title is 60 characters or fewer');
assert(catalogDescription.length <= 160, 'Catalog description is 160 characters or fewer');

const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
assert(sitemapUrls.length === 2 + 1 + categoryFiles.length + canonicalProducts.length, 'Sitemap contains both homepages, the catalog hub, all category pages, and all canonical products');
const uniqueSitemapUrls = new Set(sitemapUrls);
const sitemapProductUrls = sitemapUrls.filter(url => url.startsWith(`${baseUrl}/products/`) && url !== `${baseUrl}/products/`);
const expectedProductUrls = canonicalProducts.map(item => `${baseUrl}/products/${item.id}/`);
assert(sitemapUrls.length === uniqueSitemapUrls.size, 'Sitemap URLs are unique');
assert(sitemapProductUrls.length === canonicalProducts.length, 'Sitemap includes every canonical product exactly once');
for (const url of expectedProductUrls) assert(uniqueSitemapUrls.has(url), `Sitemap includes ${url}`);
assert(!sitemapUrls.some(url => /\.html(?:$|[?#])/i.test(url)), 'Sitemap contains only canonical clean URLs, not redirected .html URLs');
assert(!/<lastmod>/i.test(sitemapXml), 'Sitemap omits unverified lastmod timestamps');

if (process.exitCode) {
  console.error('SEO output validation failed.');
} else {
  console.log(`SEO output validation passed: 2 homepages, 1 canonical brand entity per homepage, ${productSchemaCount} Product schemas, ${videoSchemaCount} VideoObject schemas, and ${sitemapUrls.length} unique sitemap URLs.`);
}
