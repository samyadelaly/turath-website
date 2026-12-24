const fs = require('fs');

let sitemap = fs.readFileSync('public/sitemap.xml', 'utf8');

// Update all 2026-11-19 dates to 2026-11-22
sitemap = sitemap.replace(/<lastmod>2026-11-19<\/lastmod>/g, '<lastmod>2026-11-22</lastmod>');

fs.writeFileSync('public/sitemap.xml', sitemap, 'utf8');
console.log('Successfully updated sitemap.xml');
