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
const sourceSitemapXml = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'sitemap.xml'), 'utf8');
const sitemapUpdater = fs.readFileSync(path.resolve(__dirname, 'update_sitemap.cjs'), 'utf8');
const sitemapGenerator = fs.readFileSync(path.resolve(__dirname, 'generate-sitemap.js'), 'utf8');
const builtLlmsText = readDist('llms.txt');
const builtLlmsFullText = readDist('llms-full.txt');
const catalogHubSourceHtml = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'products', 'index.html'), 'utf8');
const catalogHubBuiltHtml = readDist('products/index.html');
const catalogHubTitle = catalogHubSourceHtml.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
const catalogHubDescription = catalogHubSourceHtml.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
const catalogHubSchemas = getSchemas(catalogHubSourceHtml, 'public/products/index.html');
const catalogHubBuiltSchemas = getSchemas(catalogHubBuiltHtml, 'products/index.html build');
const catalogHubCollection = catalogHubSchemas.flatMap(schema => schema['@graph'] || [schema]).find(node => node && node['@type'] === 'CollectionPage');
const catalogHubBuiltCollection = catalogHubBuiltSchemas.flatMap(schema => schema['@graph'] || [schema]).find(node => node && node['@type'] === 'CollectionPage');
assert(catalogHubTitle.length > 0 && catalogHubTitle.length <= 70, 'Product catalog hub has a concise title');
assert(catalogHubDescription.length > 0 && catalogHubDescription.length <= 160, 'Product catalog hub has a concise description');
assert(catalogHubSourceHtml.includes('<link rel="canonical" href="https://turath-egypt.vercel.app/products/"'), 'Product catalog hub has its self-referencing canonical');
assert(catalogHubSourceHtml.includes('<meta property="og:title" content="' + catalogHubTitle + '"'), 'Product catalog hub Open Graph title matches its search title');
const catalogHubOgDescription = catalogHubSourceHtml.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1] || '';
assert(catalogHubOgDescription.length > 0 && catalogHubOgDescription.length <= 160, 'Product catalog hub has a concise social description');
assert(!/(?:\bsolid\s+(?:brass|copper)|\bpure\s+(?:brass|copper)|museum-grade|Historic Cairo|bespoke cladding)/i.test(catalogHubOgDescription), 'Product catalog hub social description avoids unverified claims');
assert(!/(?:\bsolid\s+(?:brass|copper)|\bpure\s+(?:brass|copper)|museum-grade|Historic Cairo|bespoke cladding|مصمت(?:ة)?|خالص)/i.test(catalogHubSourceHtml), 'Product catalog hub avoids unverified material, process, and location claims');
assert(Boolean(catalogHubCollection) && Boolean(catalogHubBuiltCollection), 'Product catalog hub has CollectionPage schema in source and build');
assert(catalogHubCollection?.url === 'https://turath-egypt.vercel.app/products/' && catalogHubBuiltCollection?.url === catalogHubCollection.url, 'Product catalog hub schema URL matches its canonical in source and build');
assert(catalogHubCollection?.hasOfferCatalog?.numberOfItems === 118, 'Product catalog hub declares the 118 catalog entries accurately');
assert(catalogHubBuiltHtml.includes(catalogHubTitle) && catalogHubBuiltHtml.includes(catalogHubDescription), 'Product catalog hub build preserves its source title and description');
const builtRobotsTxt = readDist('robots.txt');
const sourceRobotsTxt = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'robots.txt'), 'utf8');
const productsJson = fs.readFileSync(path.resolve(__dirname, '..', 'data', 'products.json'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
const packageLock = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package-lock.json'), 'utf8'));
assert(packageJson.dependencies?.nodemailer === '^10.6.5', 'Nodemailer uses the patched 10.6.5 release line');
assert(packageJson.devDependencies?.vite === '^6.4.6', 'Vite remains on patched 6.4.6 release line');
assert(packageLock.packages?.['node_modules/vite']?.version === '6.4.6', 'Vite lockfile resolves patched 6.4.6 release');
assert(packageLock.packages?.['node_modules/esbuild']?.version === '0.25.12', 'Vite resolves compatible esbuild 0.25.12');
assert(Object.entries(packageLock.packages || {}).filter(([name]) => name.startsWith('node_modules/@esbuild/')).length === 26 && Object.entries(packageLock.packages || {}).filter(([name]) => name.startsWith('node_modules/@esbuild/')).every(([,entry]) => entry.version === '0.25.12'), 'All esbuild platform binaries stay on 0.25.12');
assert(packageLock.packages?.['']?.devDependencies?.vite === packageJson.devDependencies.vite, 'Vite package and lockfile ranges stay synchronized');
assert(!Object.values(packageLock.packages || {}).some(entry => entry.version === '0.28.2'), 'No unnecessary esbuild 0.28.2 override remains');
assert(!['node_modules/localtunnel', 'node_modules/axios', 'node_modules/follow-redirects'].some(name => packageLock.packages?.[name]), 'Unused tunnel and redirect dependencies are removed');
assert(packageLock.packages?.['node_modules/nodemailer']?.version === '10.6.5', 'Nodemailer lockfile resolves the patched 10.6.5 release');
assert(packageLock.packages?.['']?.dependencies?.nodemailer === packageJson.dependencies.nodemailer, 'Nodemailer package and lockfile ranges stay synchronized');
const staticGenerator = fs.readFileSync(path.resolve(__dirname, 'generate-static.js'), 'utf8');
assert(!/solid brass|pure copper|Historic Cairo|museum-grade|cladding/i.test(staticGenerator), 'Generated product pages avoid unsupported material and process claims');
const llmsText = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'llms.txt'), 'utf8');
const llmsFullText = fs.readFileSync(path.resolve(__dirname, '..', 'public', 'llms-full.txt'), 'utf8');

for (const [label, html] of [['English homepage', englishHtml], ['Arabic homepage', arabicHtml]]) {
  assert(/<title>[^<]+<\/title>/i.test(html), `${label} has a title`);
  assert(/<meta name="description" content="[^"]+"/i.test(html), `${label} has a meta description`);
  const homeLanguage = label === 'English homepage' ? 'en' : 'ar';
  const alternateLanguage = homeLanguage === 'en' ? 'ar' : 'en';
  const expectedAlternateHomeUrl = alternateLanguage === 'en' ? `${baseUrl}/` : `${baseUrl}/ar.html`;
  const expectedHomeUrl = homeLanguage === 'en' ? `${baseUrl}/` : `${baseUrl}/ar.html`;
  assert(new RegExp(`<html[^>]*lang=["']${homeLanguage}["']`, 'i').test(html), `${label} declares its correct language`);
  assert(html.includes(`<link rel="canonical" href="${expectedHomeUrl}"`), `${label} has the correct self-referencing canonical`);
  assert(html.includes(`hreflang="${homeLanguage}" href="${expectedHomeUrl}"`), `${label} declares its own language alternate`);
  assert(html.includes(`hreflang="${alternateLanguage}" href="${expectedAlternateHomeUrl}"`), `${label} links to the paired homepage language`);
  assert(html.includes(`hreflang="x-default" href="${baseUrl}/`), `${label} points x-default to the English homepage`);
  const schemas = getSchemas(html, label);
  const homepageNodes = schemas.flatMap(schema => schema['@graph'] || [schema]).filter(Boolean);
  assert(!homepageNodes.some(node => node['@type'] === 'FAQPage'), `${label} does not publish FAQPage markup without visible FAQ content`);
  assert(html.includes('Partitions & Bookcases / قواطع وفواصل ومكتبات نحاسية'), `${label} identifies the approved partitions and bookcases category bilingually`);
  const businesses = schemas.filter(schema =>
    schema['@id'] === `${baseUrl}/#organization` &&
    (Array.isArray(schema['@type']) ? schema['@type'].includes('LocalBusiness') : schema['@type'] === 'LocalBusiness')
  );
  assert(businesses.length === 1, `${label} has exactly one canonical LocalBusiness identity`);
  const business = businesses[0];
  if (business) {
    assert(business.foundingDate === '2012', `${label} preserves TURATH founding year 2012`);
    assert(business.slogan === 'Devoted to creativity.', `${label} preserves TURATH's approved slogan`);
    assert(Array.isArray(business.knowsAbout) && ['Yellow Brass (Brass) craftsmanship', 'Red Copper (Copper) craftsmanship', 'النحاس الأصفر (Yellow Brass / Brass)', 'النحاس الأحمر (Red Copper / Copper)'].every(term => business.knowsAbout.includes(term)), `${label} defines TURATH's verified bilingual metalwork expertise`);
    assert(!business.priceRange, `${label} does not invent a public price range`);
    assert(!business.geo, `${label} does not publish unverified workshop coordinates`);
    assert(!/(?:solid\s+(?:brass|copper)|pure\s+(?:brass|copper)|100\s*%\s*(?:brass|copper)|Historic Cairo|Lead Engineer|Engineer Samy Adel|المهندس سامي عادل|نحاس(?:ية|ي)?\s+مصمت(?:ة)?|النحاس\s+المصمت|نحاس أصفر خالص|نحاس خالص|تغليف خشبي)/i.test(html), `${label} omits unverified material, location, leadership, and packaging claims`);
    assert(!business.currenciesAccepted && !business.paymentAccepted, `${label} does not invent payment or currency policies`);
    const businessSchemaText = JSON.stringify(schemas);
    assert(!/(?:solid\s+(?:brass|copper)|cookware|chafing dishes|wall cladding|laser-cut|range hoods|bathtubs|faucets|track lighting|mosque metalwork|trophies|signage)/i.test(businessSchemaText), `${label} avoids unconfirmed products and manufacturing claims`);
    assert(!business.founder?.honorificPrefix && !business.founder?.jobTitle, `${label} does not publish an unconfirmed founder title`);
    assert(!html.includes('name="keywords"'), `${label} omits ineffective keyword-stuffing metadata`);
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
assert(allProducts.length === 118, 'All 118 source products are included in the bilingual data audit');
for (const item of allProducts) {
  assert(/[\u0600-\u06FF]/.test(item.titleAr || ''), `Product ${item.id} has an Arabic title`);
  assert(/[\u0600-\u06FF]/.test(item.descriptionAr || ''), `Product ${item.id} has an Arabic description`);
  const productCopy = Object.entries(item).filter(([key, value]) => typeof value === 'string' && !['image', 'videoUrl', 'videoPoster', 'categoryFile'].includes(key)).map(([, value]) => value).join(' ');
  assert(!/(?:\bsolid\b|\bpure\b|100\s*%|مصمت(?:ة)?|خالص)/i.test(productCopy), `Product ${item.id} avoids unverified solid or purity claims`);
  assert((item.keywords || '').toLowerCase().includes((item.title || '').toLowerCase()), `Product ${item.id} keywords include its exact current product title`);
  assert(!/TURATH works with both yellow brass and red copper|تعمل تراث بخامتي النحاس الأصفر والنحاس الأحمر/i.test(productCopy), `Product ${item.id} keeps workshop material capability out of individual product copy`);
  if (/\bcopper\b/i.test(item.title || '')) {
    assert(/\bcopper\b/i.test(item.description || ''), `Product ${item.id} title and English description agree on copper material`);
    assert(/النحاس الأحمر/.test([item.titleAr, item.descriptionAr].filter(Boolean).join(' ')), `Product ${item.id} identifies copper as red copper in Arabic`);
  }
  assert(!/\b(?:cast\s+)?bronze\s+(?:platter|serving dish)\b/i.test(item.title || ''), `Product ${item.id} does not label a brass item as bronze material`);
  if (item.categorySlug === 'action') {
    assert(!item.material, `Action video ${item.id} is not assigned a product material`);
  } else {
    assert(typeof item.material === 'string' && item.material.includes('('), `Product ${item.id} has an explicit bilingual material field`);
    if (item.material.includes('Yellow Brass')) assert(/\bbrass\b/i.test(item.description || ''), `Product ${item.id} Yellow Brass material is supported by its description`);
    if (item.material.includes('Red Copper')) assert(/\bcopper\b/i.test(item.description || ''), `Product ${item.id} Red Copper material is supported by its description`);
    if (item.material.includes('silvered bronze')) assert(/silvered bronze/i.test(item.description || ''), `Product ${item.id} keeps bronze distinct from Brass and Copper`);
  }
  if (item.categorySlug === 'lighting') {
    const lightingTitle = (item.title || '').toUpperCase();
    const lightingKeywords = (item.keywords || '').toLowerCase();
    if (lightingTitle.includes('CHANDELIER')) assert(lightingKeywords.includes('brass chandeliers') && lightingKeywords.includes('ثريا نحاس'), `Lighting product ${item.id} includes relevant chandelier terms`);
    if (lightingTitle.includes('PENDANT')) assert(lightingKeywords.includes('brass pendant lights') && lightingKeywords.includes('دلاية نحاس') && !lightingKeywords.includes('brass chandeliers'), `Lighting product ${item.id} targets pendant lighting, not chandeliers`);
    if (lightingTitle.includes('SCONCE') || lightingTitle.includes('APPLIQUE') || /أبليك|أباليك/.test(item.titleAr || '')) assert(lightingKeywords.includes('brass wall sconces') && lightingKeywords.includes('أباليك نحاس') && !lightingKeywords.includes('brass chandeliers'), `Lighting product ${item.id} targets wall lighting, not chandeliers`);
    if (lightingTitle.includes('LANTERN')) assert(lightingKeywords.includes('brass lanterns') && lightingKeywords.includes('فوانيس نحاس') && !lightingKeywords.includes('brass chandeliers'), `Lighting product ${item.id} targets lanterns, not chandeliers`);
    if (lightingTitle.includes('FLOOR LAMP')) assert(lightingKeywords.includes('brass floor lamps') && !lightingKeywords.includes('brass chandeliers'), `Lighting product ${item.id} targets floor lamps, not chandeliers`);
  }

  if (item.categorySlug === 'tableware') {
    const t = (item.title || '').toUpperCase();
    const k = (item.keywords || '').toLowerCase();
    assert(!k.includes('brass serving trays'), `Tableware product ${item.id} does not inherit an irrelevant brass-tray phrase`);
    if (t.includes('COPPER CUP')) assert(k.includes('red copper cup') && !k.includes('brass tea set'), `Tableware product ${item.id} targets its copper cup type`);
  }
  if (item.categorySlug === 'masterpieces') {
    const t = (item.title || '').toUpperCase();
    const k = (item.keywords || '').toLowerCase();
    if (!t.includes('CONSOLE')) assert(!k.includes('كونسول نحاس') && !k.includes('brass console'), `Masterpiece ${item.id} does not inherit console terms`);
    if (!t.includes('MIRROR')) assert(!k.includes('مرايا نحاس') && !k.includes('brass mirrors'), `Masterpiece ${item.id} does not inherit mirror terms`);
  }
  if (item.categorySlug === 'partitions') {
    const t = (item.title || '').toUpperCase();
    const k = (item.keywords || '').toLowerCase();
    if (t.includes('BOOKCASE')) assert(k.includes('brass bookcases') && !k.includes('brass room dividers'), `Partition-category bookcase ${item.id} targets bookcases, not room dividers`);
    if (t.includes('SHELF') || t.includes('ÉTAGÈRE')) assert(k.includes('brass shelving') && !k.includes('brass bookcases'), `Partition-category shelf ${item.id} targets shelving, not bookcases`);
  }
  const materialSearchTerms = ['Yellow Brass', 'Red Copper', 'النحاس الأصفر', 'النحاس الأحمر'];
  assert(materialSearchTerms.every(term => (item.keywords || '').toLowerCase().includes(term.toLowerCase())), `Product ${item.id} includes separate Brass and Copper search terms in English and Arabic`);
  assert(!/historic cairo|khan el-khalili|solid brass|pure copper|pure red copper|antiques|luxury villas|sand casting|laser cutting/i.test(item.keywords || ''), `Product ${item.id} uses relevant, supportable search terms`);
}
assert(llmsText.includes('Established: 2012') && llmsFullText.includes('Established: 2012'), 'LLM reference files preserve the verified founding year');
assert(builtLlmsText.includes('Established: 2012') && builtLlmsFullText.includes('Established: 2012'), 'Build output includes both LLM reference files');
assert(builtLlmsText.trim() === llmsText.trim() && builtLlmsFullText.trim() === llmsFullText.trim(), 'Build output preserves the current AI reference files exactly');
assert(builtRobotsTxt.trim() === sourceRobotsTxt.trim(), 'Build output preserves the current robots.txt crawler policy');
for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'Google-Extended', 'ClaudeBot', 'PerplexityBot']) {
  assert(new RegExp('User-agent: ' + bot + '\\s+Allow: /').test(sourceRobotsTxt), 'robots.txt permits ' + bot + ' to crawl the public website');
}
assert(llmsText.includes('yellow brass') && llmsText.includes('red copper'), 'LLM summary identifies the verified primary materials');
assert(llmsFullText.includes('brass manufacturer Egypt') && llmsFullText.includes('ورشة نحاس في مصر'), 'LLM reference includes relevant English and Arabic search vocabulary');
assert(llmsFullText.includes('## Frequently asked questions') && llmsFullText.includes('ما الفرق بين النحاس الأصفر والنحاس الأحمر؟'), 'LLM reference retains verified bilingual FAQs outside invisible structured data');
assert(llmsText.includes('نحاسيات') && llmsText.includes('brassware') && llmsText.includes('copperware'), 'LLM summary includes the approved broad Arabic and English workshop vocabulary');
assert(llmsFullText.includes('- نحاسيات') && llmsFullText.includes('- نحاسيات حسب الطلب') && llmsFullText.includes('- brassware') && llmsFullText.includes('- copperware'), 'Extended LLM reference includes workshop-level brassware and copperware search vocabulary');
assert(products.categories?.partitions?.title === 'Partitions & Bookcases' && products.categories.partitions.items.every(item => item.categoryTitle === 'Partitions & Bookcases'), 'Partitions category source and all product records use the approved Partitions & Bookcases label');
assert(llmsText.includes('- Partitions and bookcases: https://turath-egypt.vercel.app/partitions.html'), 'LLM summary uses the approved Partitions and Bookcases category name');
assert(/^### Partitions and bookcases$/m.test(llmsFullText) && /^### Partitions & Bookcases \/ قواطع وفواصل ومكتبات نحاسية$/m.test(llmsFullText), 'Extended LLM reference uses the approved bilingual partitions category name');
assert(staticGenerator.includes("titleAr: 'قواطع وفواصل ومكتبات نحاسية'"), 'Static generator uses the approved Arabic partitions category name');
assert(staticGenerator.includes("title: 'Partitions & Bookcases'") && !staticGenerator.includes("title: 'Partitions & Screens'"), 'Generated product breadcrumbs use the approved Partitions and Bookcases category name');
assert(!/Lead Engineer|turath-egypt\.com/.test(llmsText + llmsFullText), 'LLM reference omits unconfirmed founder titles and alternate domains');
const canonicalProducts = allProducts.filter(item =>
  item.id && !item.canonicalId && !item.canonicalUrl && !item.isShowcaseOf
);
const showcaseRecords = allProducts.filter(item => item.canonicalId || item.canonicalUrl || item.isShowcaseOf);
assert(showcaseRecords.length === 3, 'Exactly three showcase records are intentionally non-canonical');
for (const item of showcaseRecords) {
  const target = canonicalProducts.find(product => product.id === item.canonicalId);
  const expectedPath = `/products/${item.canonicalId}/`;
  const expectedUrl = `${baseUrl}${expectedPath}`;
  assert(Boolean(target), `Showcase ${item.id} points to an existing canonical product record`);
  assert(item.canonicalUrl === expectedPath, `Showcase ${item.id} canonical path matches its canonicalId`);
  assert(item.isShowcaseOf === expectedUrl, `Showcase ${item.id} canonical URL matches its canonicalId`);
}
for (const item of showcaseRecords) {
  const html = readDist('products/' + item.id + '/index.html');
  const flatHtml = readDist('products/' + item.id + '.html');
  assert(flatHtml.trim() === html.trim(), 'Product page flat alias matches its canonical nested page output');
  const expectedCanonical = item.isShowcaseOf || `${baseUrl}${item.canonicalUrl}`;
  const pageCanonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  const pageOgUrl = html.match(/<meta\s+property="og:url"\s+content="([^"]+)"/i)?.[1];
  const schemas = getSchemas(html, 'products/' + item.id + '/index.html');
  const schemaNodes = schemas.flatMap(schema => schema['@graph'] || [schema]).filter(Boolean);
  assert(pageCanonical === expectedCanonical, 'Showcase ' + item.id + ' canonical points to its canonical product page');
  assert(pageOgUrl === expectedCanonical, 'Showcase ' + item.id + ' Open Graph URL matches its canonical product page');
  assert(schemaNodes.filter(node => node['@type'] === 'BreadcrumbList').length === 1, 'Showcase ' + item.id + ' has exactly one BreadcrumbList');
  assert(!schemaNodes.some(node => ['Product', 'VideoObject', 'CollectionPage', 'FAQPage'].includes(node['@type'])), 'Showcase ' + item.id + ' does not publish duplicate or inherited page schema');
}

const canonicalPhysicalProducts = canonicalProducts.filter(item => item.categorySlug !== 'action');
const canonicalWorkshopVideos = canonicalProducts.filter(item => item.categorySlug === 'action');
assert(canonicalPhysicalProducts.length === 106, 'Canonical physical product page count is 106, excluding three non-canonical showcase records');
assert(canonicalWorkshopVideos.length === 9, 'Canonical workshop video page count is 9');
assert(canonicalProducts.length === 115, 'Canonical product and workshop video page count is 115');
assert(canonicalProducts.every(item => llmsFullText.includes(`https://turath-egypt.vercel.app/products/${item.id}/`)), 'LLM full reference lists every canonical product and workshop video page');
const llmsProductUrls = [...llmsFullText.matchAll(/https:\/\/turath-egypt\.vercel\.app\/products\/([a-z0-9-]+)\//g)].map(match => match[1]);
assert(llmsProductUrls.length === canonicalProducts.length && new Set(llmsProductUrls).size === canonicalProducts.length, 'LLM full reference lists each canonical product and video URL exactly once');
assert(llmsText.includes('https://turath-egypt.vercel.app/llms-full.txt'), 'LLM summary links to the extended AI reference');
assert(canonicalProducts.every(item => llmsFullText.includes(item.title) && llmsFullText.includes(item.titleAr) && (item.categorySlug === 'action' || llmsFullText.includes(item.material || ''))), 'LLM full reference preserves bilingual product names and documented materials');

let productSchemaCount = 0;
let videoSchemaCount = 0;
for (const item of canonicalProducts) {
  const html = readDist('products/' + item.id + '/index.html');
  const flatHtml = readDist('products/' + item.id + '.html');
  assert(flatHtml.trim() === html.trim(), 'Product page flat alias matches its canonical nested page output');
  const schemas = getSchemas(html, 'products/' + item.id + '/index.html');
  const schemaNodes = schemas.flatMap(schema => schema['@graph'] || [schema]).filter(Boolean);
  const productNodes = schemaNodes.filter(node => node['@type'] === 'Product');
  const videoNodes = schemaNodes.filter(node => node['@type'] === 'VideoObject');
  const isActionVideo = item.categorySlug === 'action';
  const expectedCanonical = item.isShowcaseOf || (item.canonicalUrl ? baseUrl + item.canonicalUrl : baseUrl + '/products/' + item.id + '/');
  const pageCanonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  const pageOgUrl = html.match(/<meta\s+property="og:url"\s+content="([^"]+)"/i)?.[1];
  const pageTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const pageDescription = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
  const ogTitle = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1] || '';
  const ogDescription = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1] || '';
  const twitterTitle = html.match(/<meta\s+name="twitter:title"\s+content="([^"]+)"/i)?.[1] || '';
  const twitterDescription = html.match(/<meta\s+name="twitter:description"\s+content="([^"]+)"/i)?.[1] || '';
  assert(pageTitle.length > 0 && pageTitle.length <= 70, 'Page ' + item.id + ' has a concise search title');
  assert(pageDescription.length > 0 && pageDescription.length <= 160, 'Page ' + item.id + ' has a concise bilingual search description');
  assert(ogTitle === pageTitle, 'Page ' + item.id + ' Open Graph title matches its search title');
  assert(ogDescription === pageDescription, 'Page ' + item.id + ' Open Graph description matches its search description');
  assert(/[؀-ۿ]/.test(pageDescription) && pageDescription.includes(' — '), 'Page ' + item.id + ' search description retains English and Arabic context');
  assert(twitterTitle === pageTitle, 'Page ' + item.id + ' Twitter title matches its search title');
  assert(twitterDescription === pageDescription, 'Page ' + item.id + ' Twitter description matches its search description');
  assert(pageCanonical === expectedCanonical, 'Page ' + item.id + ' has the correct canonical URL');
  assert(pageOgUrl === expectedCanonical, 'Page ' + item.id + ' Open Graph URL matches its canonical');
  assert(schemaNodes.filter(node => node['@type'] === 'BreadcrumbList').length === 1, 'Page ' + item.id + ' has exactly one BreadcrumbList');
  assert(!schemaNodes.some(node => node['@type'] === 'CollectionPage' || node['@type'] === 'FAQPage'), 'Page ' + item.id + ' does not inherit category schema');
  const pageImages = [...html.matchAll(/<img\b[^>]*>/gi)].map(match => match[0]);
  assert(pageImages.every(tag => /\balt\s*=/i.test(tag)), 'Page ' + item.id + ' images have alt attributes');
  assert(productNodes.length === (isActionVideo ? 0 : 1), 'Page ' + item.id + ' has the correct Product schema count');
  assert(videoNodes.length === (isActionVideo ? 1 : 0), 'Page ' + item.id + ' has the correct VideoObject schema count');
  const contentNode = isActionVideo ? videoNodes[0] : productNodes[0];
  if (contentNode) {
    const schemaDescription = contentNode.description || '';
    assert(schemaDescription.includes(item.description || '') && schemaDescription.includes(item.descriptionAr || ''), 'Page ' + item.id + ' schema preserves the full English and Arabic source description');
    assert(!/TURATH works with both yellow brass and red copper|تعمل تراث بخامتي النحاس الأصفر والنحاس الأحمر/i.test(schemaDescription), 'Page ' + item.id + ' schema describes the item, not generic workshop material capability');
    assert(!/(?:\bsolid\b|\bpure\b|100\s*%|مصمت(?:ة)?|خالص)/i.test(schemaDescription), 'Page ' + item.id + ' schema avoids unsupported solid or purity claims');
    if (isActionVideo) {
      assert(contentNode.name === item.title, `Video ${item.id} schema name matches the catalog title`);
      assert(contentNode.url === `${baseUrl}/products/${item.id}/`, `Video ${item.id} schema URL matches its canonical page`);
      const expectedVideoUrl = new URL(item.videoUrl, baseUrl).href;
      const expectedPosterUrl = new URL(item.videoPoster, baseUrl).href;
      const pageOgType = html.match(/<meta\s+property="og:type"\s+content="([^"]+)"/i)?.[1];
      const pageOgImage = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1];
      assert(item.videoUrl && item.videoPoster && item.image === item.videoPoster, 'Action item ' + item.id + ' has a verified video and poster mapping');
      assert(fs.existsSync(path.join(distDir, item.videoUrl.replace(/^\//, ''))), 'Action item ' + item.id + ' video file exists in the build output');
      assert(fs.existsSync(path.join(distDir, item.videoPoster.replace(/^\//, ''))), 'Action item ' + item.id + ' poster file exists in the build output');
      assert(contentNode.contentUrl === expectedVideoUrl, 'Action item ' + item.id + ' VideoObject points to its source video');
      assert(!contentNode.inLanguage, 'Action item ' + item.id + ' does not assume an unverified spoken language');
      assert(!contentNode.embedUrl, 'Action item ' + item.id + ' does not misuse the page URL as an embedded video player');
      assert(contentNode['@id'] === baseUrl + '/products/' + item.id + '/#video', 'Action item ' + item.id + ' has its canonical VideoObject @id');
      assert(contentNode.alternateName === item.titleAr, 'Action item ' + item.id + ' includes its Arabic video title');
      assert(Array.isArray(contentNode.thumbnailUrl) && contentNode.thumbnailUrl.includes(expectedPosterUrl), 'Action item ' + item.id + ' VideoObject uses its matching poster');
      assert(contentNode.publisher?.['@id'] === baseUrl + '/#organization', 'Action item ' + item.id + ' VideoObject identifies TURATH as publisher');
      assert(html.includes('aria-label="Previous video: ') && html.includes('aria-label="Next video: '), 'Action item ' + item.id + ' uses video-specific navigation labels');
      assert(html.includes('<nav aria-label="Video Navigation">'), 'Action item ' + item.id + ' uses video-specific fallback navigation');
      assert(pageOgType === 'video.other', 'Action item ' + item.id + ' uses the correct Open Graph video type');
      assert(pageOgImage === expectedPosterUrl, 'Action item ' + item.id + ' social image matches its video poster');
      assert(html.includes('<meta property="og:video" content="' + expectedVideoUrl + '">'), 'Action item ' + item.id + ' exposes its shareable video URL');
      videoSchemaCount++;
    } else {
      assert(contentNode.name === item.title, 'Product ' + item.id + ' schema name matches its catalog title');
      assert(contentNode.url === baseUrl + '/products/' + item.id + '/', 'Product ' + item.id + ' schema URL matches its canonical page');
      assert(Array.isArray(contentNode.image) && contentNode.image.includes(new URL(item.image, baseUrl).href), 'Product ' + item.id + ' schema image matches its catalog image');
      assert(contentNode.brand?.name === 'TURATH', 'Product ' + item.id + ' schema identifies the TURATH brand');
      assert(contentNode['@id'] === baseUrl + '/products/' + item.id + '/#product', 'Product ' + item.id + ' has its canonical @id');
      assert(contentNode.alternateName === item.titleAr, 'Product ' + item.id + ' preserves its Arabic alternate name in structured data');
      assert(contentNode.manufacturer?.['@id'] === baseUrl + '/#organization', 'Product ' + item.id + ' points to the canonical TURATH entity');
      assert(contentNode.material === item.material, 'Product ' + item.id + ' schema material matches its verified catalog material');
      assert(contentNode.keywords === item.keywords, 'Product ' + item.id + ' schema exposes its bilingual search keywords');
      assert(contentNode.countryOfOrigin?.['@type'] === 'Country' && contentNode.countryOfOrigin.name === 'Egypt', 'Product ' + item.id + ' schema identifies Egypt as its country of origin');
      assert(!contentNode.offers && !contentNode.aggregateRating && !contentNode.review, 'Product ' + item.id + ' has no fabricated prices or reviews');
      productSchemaCount++;
    }
  }
}
assert(productSchemaCount === canonicalProducts.filter(item => item.categorySlug !== 'action').length, 'Every canonical physical product has exactly one Product schema');
assert(videoSchemaCount === canonicalProducts.filter(item => item.categorySlug === 'action').length, 'Every canonical action video has exactly one VideoObject schema');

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

const categoryPairs = [
  ['lighting.html', 'lighting-ar.html'],
  ['mirrors.html', 'mirrors-ar.html'],
  ['tables.html', 'tables-ar.html'],
  ['handles.html', 'handles-ar.html'],
  ['handrails.html', 'handrails-ar.html'],
  ['decor.html', 'decor-ar.html'],
  ['wall-art.html', 'wall-art-ar.html'],
  ['partitions.html', 'partitions-ar.html'],
  ['tableware.html', 'tableware-ar.html'],
  ['masterpieces.html', 'masterpieces-ar.html'],
  ['action.html', 'action-ar.html']
];

for (const [englishFile, arabicFile] of categoryPairs) {
  for (const [file, alternateFile, language, alternateLanguage] of [
    [englishFile, arabicFile, 'en', 'ar'],
    [arabicFile, englishFile, 'ar', 'en']
  ]) {
    const html = readDist(file);
    const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    const expectedCanonical = `${baseUrl}/${file}`;
    assert(canonical === expectedCanonical, `${file} has the correct self-referencing canonical`);
    const pageTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
    const pageDescription = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
    const ogTitle = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1] || '';
    const ogDescription = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i)?.[1] || '';
    const twitterTitle = html.match(/<meta\s+name="twitter:title"\s+content="([^"]+)"/i)?.[1] || '';
    const twitterDescription = html.match(/<meta\s+name="twitter:description"\s+content="([^"]+)"/i)?.[1] || '';
    assert(pageTitle.length > 0 && pageTitle.length <= 70, `${file} has a concise page title`);
    assert(pageDescription.length > 0 && pageDescription.length <= 160, `${file} has a concise page description`);
    assert(ogTitle === pageTitle && twitterTitle === pageTitle, `${file} social titles match the search title`);
    assert(ogDescription === pageDescription && twitterDescription === pageDescription, `${file} social descriptions match the search description`);
    assert(new RegExp(`<html[^>]*lang=["']${language}["']`, 'i').test(html), `${file} declares its page language`);
    assert(html.includes(`hreflang="${alternateLanguage}" href="${baseUrl}/${alternateFile}"`), `${file} links to its paired language page`);
    const schemas = getSchemas(html, file);
    const categoryNodes = schemas.flatMap(schema => schema['@graph'] || [schema]).filter(Boolean);
    assert(!categoryNodes.some(node => node['@type'] === 'FAQPage'), `${file} does not publish FAQPage markup without visible FAQ content`);
    const collection = schemas.flatMap(schema => schema['@graph'] || [schema]).find(node => node && node['@type'] === 'CollectionPage');
    assert(Boolean(collection), `${file} has a CollectionPage schema`);
    if (collection) {
      if (file === 'partitions.html') assert(collection.name === 'Partitions & Bookcases', 'English partitions collection uses the approved category name');
      if (file === 'partitions-ar.html') assert(collection.name === 'قواطع وفواصل ومكتبات نحاسية', 'Arabic partitions collection uses the approved category name');
      assert(collection.url === expectedCanonical, `${file} CollectionPage URL matches its canonical`);
      assert(collection.description === pageDescription, `${file} CollectionPage description matches its concise meta description`);
      assert(!collection.publisher?.areaServed, `${file} avoids unsupported collection-level service-area claims`);
      assert(collection.mainEntity?.name === collection.name, `${file} uses a language-matched collection list name`);
      assert(!(collection.keywords || '').includes('US, UK'), `${file} avoids unsupported US/UK service targeting`);
    }
    const imageTags = [...html.matchAll(/<img\b[^>]*>/gi)].map(match => match[0]);
    assert(imageTags.every(tag => /\balt\s*=/i.test(tag)), `${file} gives every image an alt attribute`);
    assert(!/(?:wall cladding|cookware|chafing dishes|laser-cut|range hoods|bathtubs|faucets|track lighting|mosque metalwork|trophies|signage)/i.test(JSON.stringify(schemas)), `${file} schema avoids unconfirmed product and process claims`);
  }
}
for (const file of ['index.html', 'ar.html']) {
  const html = readDist(file);
  const description = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1] || '';
  assert(description.length > 0 && description.length <= 160, `${file} has a concise homepage description`);
}

for (const file of categoryFiles) {
  const builtHtml = readDist(file);
  const sourceHtml = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const catalogMatch = sourceHtml.match(/(?:var|const)\s+__turathCatalog\s*=\s*(\[[\s\S]*?\]);/);
  assert(!/(?:solid\s+(?:brass|copper)|pure\s+(?:brass|copper)|100\s*%\s*(?:brass|copper)|Historic Cairo|Lead Engineer|Engineer Samy Adel|المهندس سامي عادل|مصمت(?:ة)?|خالص|museum-grade|تغليف خشبي)/i.test(sourceHtml), `${file} omits unsupported material, location, founder, and packaging claims`);
  assert(!/geo[.]region|geo[.]placename|geo[.]position|name=[\"']ICBM[\"']/i.test(sourceHtml), `${file} omits unverified geographic coordinates`);
  assert(!/<meta\s+name=["\']keywords["\']/i.test(sourceHtml), `${file} omits ineffective keyword-stuffing metadata`);
  if (catalogMatch) {
    try {
      const catalog = JSON.parse(catalogMatch[1]);
      const sourceCategorySchemas = getSchemas(sourceHtml, file);
      const builtCategorySchemas = getSchemas(builtHtml, file + ' build');
      const sourceCollection = sourceCategorySchemas.flatMap(schema => schema['@graph'] || [schema]).find(node => node && node['@type'] === 'CollectionPage');
      const builtCollection = builtCategorySchemas.flatMap(schema => schema['@graph'] || [schema]).find(node => node && node['@type'] === 'CollectionPage');
      assert(Boolean(sourceCollection), `${file} source has a CollectionPage schema`);
      assert(Boolean(builtCollection), `${file} build has a CollectionPage schema`);
      for (const [label, collection] of [['source', sourceCollection], ['build', builtCollection]]) {
        const entries = collection?.mainEntity?.itemListElement || [];
        assert(collection?.mainEntity?.numberOfItems === catalog.length, `${file} ${label} CollectionPage count matches its catalog`);
        assert(entries.length === catalog.length, `${file} ${label} ItemList contains every catalog item`);
        for (let index = 0; index < catalog.length; index++) {
          const item = catalog[index];
          const entry = entries[index] || {};
          const expectedName = file.endsWith('-ar.html') ? item.titleAr : item.title;
          const expectedImage = item.videoPoster || item.image;
          assert(entry['@type'] === 'ListItem' && entry.position === index + 1, `${file} ${label}: ${item.id} has the correct ItemList position`);
          assert(entry.name === expectedName, `${file} ${label}: ${item.id} ItemList name matches the visible-language catalog title`);
          const sourceRecord = allProducts.find(product => product.id === item.id);
          const expectedItemUrl = sourceRecord?.isShowcaseOf || (sourceRecord?.canonicalUrl ? `${baseUrl}${sourceRecord.canonicalUrl}` : `${baseUrl}/products/${item.id}/`);
          assert(entry.url === expectedItemUrl, `${file} ${label}: ${item.id} ItemList URL matches its canonical product or video page`);
          assert(entry.image === `${baseUrl}${expectedImage}`, `${file} ${label}: ${item.id} ItemList image matches its catalog image or video poster`);
        }
      }
      for (const item of catalog) {
        assert(/[\u0600-\u06FF]/.test(item.titleAr || ''), `${file}: ${item.id} has an Arabic catalog title`);
        assert(/[\u0600-\u06FF]/.test(item.descriptionAr || ''), `${file}: ${item.id} has an Arabic catalog description`);
        const sourceItem = allProducts.find(product => product.id === item.id);
        if (sourceItem && sourceItem.categorySlug !== 'action') assert(item.material === sourceItem.material, `${file}: ${item.id} catalog material matches product data`);
        const catalogCopy = Object.entries(item).filter(([key, value]) => typeof value === 'string' && !['image', 'videoUrl', 'videoPoster', 'categoryFile'].includes(key)).map(([, value]) => value).join(' ');
        assert(!/TURATH works with both yellow brass and red copper|تعمل تراث بخامتي النحاس الأصفر والنحاس الأحمر/i.test(catalogCopy), `${file}: ${item.id} keeps workshop material capability out of product copy`);
        assert(!/(?:\bsolid\b|\bpure\b|100\s*%|مصمت(?:ة)?|خالص|sand.?casting|laser.?cut|wall.?cladding|cookware|chafing dishes|museum.?grade|historic cairo|khan el.?khalili|export.?grade|wooden.?crat|heavy.?gauge)/i.test(catalogCopy), `${file}: ${item.id} avoids unsupported material and process claims`);
        if (file === 'action.html' || file === 'action-ar.html') {
          assert(item.videoUrl && item.videoPoster && item.image === item.videoPoster, `${file}: ${item.id} has matching video and poster data`);
        }
      }
      if (file === 'action.html' || file === 'action-ar.html') {
        const actionNodes = getSchemas(sourceHtml, file).flatMap(schema => schema['@graph'] || [schema]).filter(Boolean);
        const actionList = actionNodes.find(node => node.mainEntity?.['@type'] === 'ItemList')?.mainEntity?.itemListElement || [];
        assert(actionList.length === catalog.length, `${file} ItemList matches all action videos`);
        for (let index = 0; index < catalog.length; index++) {
          const item = catalog[index];
          const entry = actionList[index] || {};
          const expectedName = file === 'action-ar.html' ? item.titleAr : item.title;
          assert(entry.name === expectedName, `${file}: ${item.id} ItemList title matches the video`);
          assert(entry.image === `${baseUrl}${item.videoPoster}`, `${file}: ${item.id} ItemList poster matches the video`);
          assert(entry.url === `${baseUrl}/products/${item.id}/`, `${file}: ${item.id} ItemList URL matches its video page`);
        }

        const filmsMatch = sourceHtml.match(/const\s+filmsData\s*=\s*(\[[\s\S]*?\]);/);
        const builtFilmsMatch = builtHtml.match(/const\s+filmsData\s*=\s*(\[[\s\S]*?\]);/);
        assert(Boolean(filmsMatch), `${file} has a readable video-player data array`);
        assert(Boolean(builtFilmsMatch), `${file} build retains the video-player data array`);
        if (filmsMatch && builtFilmsMatch) {
          const films = JSON.parse(filmsMatch[1]);
          const builtFilms = JSON.parse(builtFilmsMatch[1]);
          assert(films.length === catalog.length, `${file} video-player data matches the catalog count`);
          assert(JSON.stringify(builtFilms) === JSON.stringify(films), `${file} build preserves its source video-player data`);
          for (let index = 0; index < catalog.length; index++) {
            const item = catalog[index];
            const film = films[index] || {};
            const expectedTitle = file === 'action-ar.html' ? item.titleAr : item.title;
            const expectedDescription = file === 'action-ar.html' ? item.descriptionAr : item.description;
            assert(film.id === item.id && film.src === item.videoUrl && film.poster === item.videoPoster, `${file}: ${item.id} player media matches the catalog`);
            assert(film.title === expectedTitle && film.desc === expectedDescription, `${file}: ${item.id} player copy matches the bilingual catalog`);
          }
          const firstItem = catalog[0];
          const initialTitle = sourceHtml.match(/<h1\s+id="slider-title"[^>]*>([\s\S]*?)<\/h1>/i)?.[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
          const initialDescription = sourceHtml.match(/<p\s+id="slider-desc"[^>]*>([\s\S]*?)<\/p>/i)?.[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
          const initialVideo = sourceHtml.match(/<video\s+id="slider-video"[^>]*>/i)?.[0] || '';
          assert(initialTitle === (file === 'action-ar.html' ? firstItem.titleAr : firstItem.title), `${file} initial video heading matches its first video`);
          assert(initialDescription === (file === 'action-ar.html' ? firstItem.descriptionAr : firstItem.description), `${file} initial video description matches its first video`);
          assert(initialVideo.includes(`src="${firstItem.videoUrl}"`) && initialVideo.includes(`poster="${firstItem.videoPoster}"`), `${file} initial player media matches its first video`);
          const previousLabel = sourceHtml.match(/<a\s+id="prev-btn"[^>]*aria-label="([^"]+)"/i)?.[1] || '';
          const nextLabel = sourceHtml.match(/<a\s+id="next-btn"[^>]*aria-label="([^"]+)"/i)?.[1] || '';
          if (file === 'action-ar.html') {
            assert(previousLabel === 'الفيديو السابق' && nextLabel === 'الفيديو التالي', `${file} uses Arabic video-specific navigation labels`);
          } else {
            assert(previousLabel.startsWith('Previous video: ') && nextLabel.startsWith('Next video: '), `${file} uses English video-specific navigation labels`);
          }
        }
      }
    } catch (error) {
      assert(false, `${file} has valid bilingual catalog JSON: ${error.message}`);
    }
  }
}
readDist('products/index.html');

const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
assert(sitemapUrls.length === 2 + 1 + categoryFiles.length + canonicalProducts.length, 'Sitemap contains both homepages, the catalog hub, all category pages, and all canonical products');
const uniqueSitemapUrls = new Set(sitemapUrls);
const sitemapProductUrls = sitemapUrls.filter(url => url.startsWith(`${baseUrl}/products/`) && url !== `${baseUrl}/products/`);
const expectedProductUrls = canonicalProducts.map(item => `${baseUrl}/products/${item.id}/`);
assert(sitemapUrls.length === uniqueSitemapUrls.size, 'Sitemap URLs are unique');
assert(sitemapProductUrls.length === canonicalProducts.length, 'Sitemap includes every canonical product and workshop video page exactly once');
for (const url of expectedProductUrls) assert(uniqueSitemapUrls.has(url), `Sitemap includes ${url}`);
assert(!/<lastmod>/i.test(sitemapXml), 'Sitemap omits unverified lastmod timestamps');
const sourceSitemapUrls = [...sourceSitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
assert(!/<lastmod>/i.test(sourceSitemapXml), 'Source sitemap omits unverified lastmod timestamps');
assert(sourceSitemapXml.trim() === sitemapXml.trim(), 'Source and build sitemaps are generated identically');
assert(sourceSitemapUrls.length === sitemapUrls.length && new Set(sourceSitemapUrls).size === sourceSitemapUrls.length, 'Source sitemap contains the complete unique URL set');
assert(!sourceSitemapUrls.includes(`${baseUrl}/calculator.html`), 'Sitemap excludes the standalone calculator until it has public indexing metadata');
assert(!/<lastmod>|calculator\.html/i.test(sitemapUpdater), 'Legacy sitemap updater delegates without reintroducing stale dates or unprepared URLs');
assert(!/<lastmod>|calculator\.html/i.test(sitemapGenerator), 'Canonical sitemap generator avoids stale dates and unprepared URLs');

if (process.exitCode) {
  console.error('SEO output validation failed.');
} else {
  console.log(`SEO output validation passed: 2 homepages, 1 canonical brand entity per homepage, ${productSchemaCount} Product schemas, ${videoSchemaCount} VideoObject schemas, and ${sitemapUrls.length} unique sitemap URLs.`);
}
