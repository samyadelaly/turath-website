import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadMergedCatalog } from './lib/product-catalog-loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const BASE_URL = 'https://turath-egypt.vercel.app';
const productsDataPath = path.join(rootDir, 'data', 'products.json');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

const sitemapPublicPath = path.join(publicDir, 'sitemap.xml');
const sitemapDistPath = path.join(distDir, 'sitemap.xml');

const robotsPublicPath = path.join(publicDir, 'robots.txt');
const robotsDistPath = path.join(distDir, 'robots.txt');

if (!fs.existsSync(productsDataPath)) {
  console.error(`Error: Products data file not found at ${productsDataPath}`);
  process.exit(1);
}

const data = loadMergedCatalog(rootDir);

// Keep the AI-readable catalog summary synchronized with the active merged catalog.
const physicalCategories = Object.entries(data.categories).filter(([slug]) => slug !== 'action');
const physicalCount = physicalCategories.reduce((sum, [, category]) => sum + (category.items || []).length, 0);
const actionCount = (data.categories.action?.items || []).length;
const catalogSummary = [
  '## Current Catalog Summary',
  'Catalog counts below are generated from the active merged site catalog.',
  '',
  ...physicalCategories.map(([slug, category]) => `- ${slug}: ${(category.items || []).length} items (${BASE_URL}/${slug})`),
  `- action: ${actionCount} workshop videos (${BASE_URL}/action)`,
  `- Total physical portfolio designs: ${physicalCount}`,
  `- Total workshop action videos: ${actionCount}`,
  `- Total standalone SSG pages: ${physicalCount + actionCount}`
].join('\n');
const llmsFullPublicPath = path.join(publicDir, 'llms-full.txt');
if (fs.existsSync(llmsFullPublicPath)) {
  const existingLlmsFull = fs.readFileSync(llmsFullPublicPath, 'utf8');
  const updatedLlmsFull = /## Current Catalog Summary[\s\S]*$/m.test(existingLlmsFull)
    ? existingLlmsFull.replace(/## Current Catalog Summary[\s\S]*$/m, catalogSummary)
    : existingLlmsFull.trimEnd() + '\n\n' + catalogSummary + '\n';
  fs.writeFileSync(llmsFullPublicPath, updatedLlmsFull, 'utf8');
}

const urls = [];

// 1. Homepages (English & Arabic) & Catalog Hub
urls.push({
  loc: `${BASE_URL}/`,
});

urls.push({
  loc: `${BASE_URL}/ar`,
});

urls.push({
  loc: `${BASE_URL}/products/`,
});

// 2. Category Pages (English + Arabic)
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

for (const catFile of categoryFiles) {
  urls.push({
    loc: `${BASE_URL}/${catFile.replace(/\.html$/, '')}`,
  });
}

// 3. Individual Product Pages (gathered from merged catalog with duplicate prevention)
// Three masterpieces pages are generated but were held out of the sitemap because they
// canonicalise to another product. The owner asked for every product page to be listed,
// so they are added back explicitly. Their canonical target is unchanged.
const SITEMAP_CANONICAL_EXCEPTIONS = new Set([
  'masterpieces-item-3',
  'masterpieces-item-4',
  'masterpieces-item-6'
]);
let productCount = 0;
const seenProductUrls = new Set();
for (const [categoryKey, categoryData] of Object.entries(data.categories)) {
  const items = categoryData.items || [];
  for (const item of items) {
    const productId = item.id;
    if (!productId) continue;

    // Exclude non-canonical showcase items to ensure 100% canonical index (Google Search Central best practice)
    if ((item.canonicalId || item.canonicalUrl || item.isShowcaseOf) && !SITEMAP_CANONICAL_EXCEPTIONS.has(productId)) {
      continue;
    }

    const loc = `${BASE_URL}/products/${productId}/`;
    if (seenProductUrls.has(loc)) continue;
    seenProductUrls.add(loc);

    urls.push({
      loc,
    });
    productCount++;
  }
}

// Build standard XML sitemap format
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    url => `  <url>
    <loc>${url.loc}</loc>
  </url>`
  )
  .join('\n')}
</urlset>
`;

// Robots.txt content ensuring all bots and AI search engines have full crawl permissions
const robotsTxt = `User-agent: *
Allow: /

# Search Engine Crawlers
User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: YandexBot
Allow: /

# OpenAI Crawlers (ChatGPT Search & AI Training)
User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

# Google AI & Gemini Crawlers
User-agent: Google-Extended
Allow: /

User-agent: GoogleOther
Allow: /

# Anthropic Claude Crawlers
User-agent: ClaudeBot
Allow: /

User-agent: Claude-Web
Allow: /

# Perplexity AI Crawler
User-agent: PerplexityBot
Allow: /

# Apple Intelligence Crawlers
User-agent: Applebot
Allow: /

User-agent: Applebot-Extended
Allow: /

# Foundational AI & Research Crawlers
User-agent: CCBot
Allow: /

User-agent: cohere-ai
Allow: /

User-agent: FacebookBot
Allow: /

User-agent: YouBot
Allow: /

# Sitemap Location
Sitemap: https://turath-egypt.vercel.app/sitemap.xml
`;

fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(sitemapPublicPath, sitemapXml.trim() + '\n', 'utf8');
fs.writeFileSync(robotsPublicPath, robotsTxt.trim() + '\n', 'utf8');

if (fs.existsSync(distDir)) {
  fs.writeFileSync(sitemapDistPath, sitemapXml.trim() + '\n', 'utf8');
  fs.writeFileSync(robotsDistPath, robotsTxt.trim() + '\n', 'utf8');
  const llmsPublic = path.join(publicDir, 'llms.txt');
  const llmsDist = path.join(distDir, 'llms.txt');
  if (fs.existsSync(llmsPublic)) fs.copyFileSync(llmsPublic, llmsDist);
  const llmsFullPublic = path.join(publicDir, 'llms-full.txt');
  const llmsFullDist = path.join(distDir, 'llms-full.txt');
  if (fs.existsSync(llmsFullPublic)) fs.copyFileSync(llmsFullPublic, llmsFullDist);
}

console.log(`\n======================================================`);
console.log(`Sitemap generated successfully!`);
console.log(`Saved to: ${sitemapPublicPath}${fs.existsSync(distDir) ? ' and ' + sitemapDistPath : ''}`);
console.log(`Total URLs: ${urls.length} (2 homepages, ${categoryFiles.length} categories, ${productCount} products)`);
console.log(`Robots.txt verified with all AI search engine permissions.`);
console.log(`======================================================\n`);
