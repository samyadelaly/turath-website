const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.cwd();
const BASE = 'https://www.turath-egypt.com';
const ORG_ID = BASE + '/#organization';
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.json'), 'utf8'));
const cats = data.categories || {};
const action = (cats.action && cats.action.items) || [];
const actionMap = new Map(action.map(x => [x.id, x]));
const allItems = Object.values(cats).flatMap(c => (c.items || []).map(x => Object.assign({}, x, { _catSlug: c.slug })));
const itemById = new Map(allItems.map(x => [x.id, x]));
function resolveArabicProductHref(rawUrl) {
  const m = rawUrl.match(/^\/(?:ar\/)?products\/([a-z0-9-]+)\/?$/i);
  if (!m) return rawUrl;
  const id = m[1];
  const item = itemById.get(id);
  if (actionMap.has(id) || /^action-item-\d+$/i.test(id)) {
    return '/products/' + id + '/?lang=ar';
  }
  if (item) {
    if (item.canonicalId) return '/ar/products/' + item.canonicalId + '/';
    if (typeof item.canonicalUrl === 'string' && item.canonicalUrl.startsWith('/products/')) {
      return item.canonicalUrl.replace(/^\/products\//, '/ar/products/');
    }
    if (typeof item.isShowcaseOf === 'string' && item.isShowcaseOf.includes('/products/')) {
      return item.isShowcaseOf.replace(/^https?:\/\/[^/]+/, '').replace(/^\/products\//, '/ar/products/');
    }
  }
  return '/ar/products/' + id + '/';
}
const stats = { actionPages: 0, arabicActionPages: 0, catalogsFilled: 0, actionCards: 0, orgSchemasUnified: 0, commuteRefsRemoved: 0, llmsUpdated: 0 };

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, fn);
    else if (e.isFile() && /\.html$/i.test(e.name)) fn(p);
  }
}
function arrayBounds(s, name) {
  const m = new RegExp('(?:var|const|let)\\s+' + name + '\\s*=').exec(s);
  if (!m) return null;
  const start = s.indexOf('[', m.index + m[0].length);
  if (start < 0) return null;
  let d = 0, q = '', esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (q) { if (esc) { esc = false; continue; } if (c === '\\') { esc = true; continue; } if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '[') d++;
    else if (c === ']' && --d === 0) return { start, end: i + 1, raw: s.slice(start, i + 1) };
  }
  return null;
}
function readArray(s, name) {
  const b = arrayBounds(s, name);
  if (!b) return null;
  try { const v = vm.runInNewContext('(' + b.raw + ')'); return Array.isArray(v) ? v : null; } catch (_) { return null; }
}
function writeArray(s, name, arr) {
  const b = arrayBounds(s, name);
  return b ? s.slice(0, b.start) + JSON.stringify(arr) + s.slice(b.end) : s;
}
function record(item, old) {
  old = old || {};
  const en = item.description || item.desc || old.description || old.desc || '';
  const ar = item.descriptionAr || item.descAr || old.descriptionAr || old.descAr || '';
  return Object.assign({}, old, {
    id: item.id, title: item.title || old.title || '', titleEn: item.title || old.title || '',
    titleAr: item.titleAr || old.titleAr || '', description: en, descriptionEn: en,
    descriptionAr: ar, desc: en, descEn: en, descAr: ar,
    keywords: item.keywords || old.keywords || '',
    image: item.categorySlug === 'action' ? (item.videoPoster || item.image || '') : (item.image || old.image || ''),
    categorySlug: item.categorySlug || old.categorySlug || '',
    categoryTitle: item.categoryTitle || old.categoryTitle || '',
    categoryTitleAr: item.categoryTitleAr || old.categoryTitleAr || '',
    categoryFile: item.categoryFile || old.categoryFile || '',
    material: item.material || old.material || '',
    videoUrl: item.videoUrl || old.videoUrl || '', videoPoster: item.videoPoster || old.videoPoster || ''
  });
}
function syncAction(s) {
  if (!/action-item-\d+/.test(s)) return s;
  const films = readArray(s, 'filmsData');
  if (films) s = writeArray(s, 'filmsData', films.map(f => {
    const p = actionMap.get(f.id);
    return p ? Object.assign({}, f, {
      src: p.videoUrl || f.src, poster: p.videoPoster || f.poster,
      title: p.title, titleEn: p.title, titleAr: p.titleAr || '',
      desc: p.description || '', descEn: p.description || '', descAr: p.descriptionAr || ''
    }) : f;
  }));
  const cat = readArray(s, '__turathCatalog');
  if (cat) s = writeArray(s, '__turathCatalog', action.map(p => record(Object.assign({}, p, {
    categorySlug: 'action', categoryTitle: 'Turath in Action',
    categoryTitleAr: 'حرفية النحاس في ورشة تراث', categoryFile: 'action.html'
  }), cat.find(x => x.id === p.id))));
  return s;
}
function actionProductLanguage(s) {
  s = s.replace('titleEl.innerText = film.title;', [
    "titleEl.innerText = window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? (film.titleAr || film.title) : film.title;",
    "titleEl.setAttribute('lang', window.__TURATH_PRODUCT_LANGUAGE);",
    "titleEl.setAttribute('dir', window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? 'rtl' : 'ltr');",
    "document.title = titleEl.innerText + ' | TURATH';"
  ].join('\n        '));
  s = s.replace('descEl.innerText = film.desc;', [
    "descEl.innerText = window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? (film.descAr || film.desc) : film.desc;",
    "descEl.setAttribute('lang', window.__TURATH_PRODUCT_LANGUAGE);",
    "descEl.setAttribute('dir', window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? 'rtl' : 'ltr');"
  ].join('\n        '));
  s = s.replace(
    "const shareUrl = 'https://www.turath-egypt.com/' + pageName + '?film=' + currentIndex;",
    "const shareUrl = window.location.pathname.includes('/products/') ? (window.location.origin + window.location.pathname + (window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? '?lang=ar' : '')) : ('https://www.turath-egypt.com/' + pageName + '?film=' + currentIndex);"
  );
  s = s.replace(
    "const shareTitle = film.title + ' | Turath Egypt';",
    "const shareTitle = (window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? (film.titleAr || film.title) : film.title) + ' | Turath Egypt';"
  );
  s = s.replace(
    "const shareText = film.title + '\\n' + film.desc + '\\n\\nWatch our documentary capturing handcrafted brass artistry at Turath workshops:\\n' + shareUrl;",
    "const shareText = (window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? (film.titleAr || film.title) : film.title) + '\\n' + (window.__TURATH_PRODUCT_LANGUAGE === 'ar' ? (film.descAr || film.desc) : film.desc) + '\\n\\nTURATH Egypt — Devoted to creativity.\\n' + shareUrl;"
  );
  const headScript = [
    '<script id="turath-product-language-context">',
    '(function(){var l=new URLSearchParams(location.search).get("lang")==="ar"?"ar":"en";',
    'window.__TURATH_PRODUCT_LANGUAGE=l;document.documentElement.lang=l;',
    'document.documentElement.dir=l==="ar"?"rtl":"ltr";',
    'document.documentElement.classList.toggle("is-rtl",l==="ar");})();',
    '</script>'
  ].join('\n');
  if (!s.includes('id="turath-product-language-context"')) s = s.replace('</head>', headScript + '\n</head>');
  const navScript = [
    '<script id="turath-action-language-navigation">',
    '(function(){var l=window.__TURATH_PRODUCT_LANGUAGE||"en";',
    'var b=document.querySelector("a.arrow-turath");if(b)b.href=l==="ar"?"/action-ar":"/action";',
    'if(l==="ar")["prev-btn","next-btn"].forEach(function(id){var a=document.getElementById(id);if(!a||!a.href)return;var u=new URL(a.href,location.origin);u.searchParams.set("lang","ar");a.href=u.pathname+u.search+u.hash;});',
    'var t=document.getElementById("slider-title"),d=document.getElementById("slider-desc");',
    'if(t){t.lang=l;t.dir=l==="ar"?"rtl":"ltr";}if(d){d.lang=l;d.dir=l==="ar"?"rtl":"ltr";}})();',
    '</script>'
  ].join('\n');
  if (!s.includes('id="turath-action-language-navigation"')) s = s.replace('</body>', navScript + '\n</body>');
  return s;
}
function ensureArabicFont(s) {
  if (s.includes('Noto+Sans+Arabic')) return s;
  const assets = [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet">',
    '<style id="turath-arabic-product-font">html[dir="rtl"] #slider-title, html[dir="rtl"] #slider-desc { font-family: "Noto Sans Arabic", sans-serif !important; }</style>'
  ].join('\n');
  return s.replace('</head>', assets + '\n</head>');
}
function preserveArabicProductLinks(s) {
  if (!/<html[^>]*lang=["']ar["']/i.test(s)) return s;
  return s.replace(/href=(["'])(\/(?:ar\/)?products\/[a-z0-9-]+\/?)(\1)/gi, (m, q, url) => {
    const localizedUrl = resolveArabicProductHref(url);
    return 'href=' + q + localizedUrl + q;
  });
}
function fillCatalog(s, item) {
  const arr = readArray(s, '__turathCatalog');
  if (arr) {
    if (arr.some(x => x && x.id === item.id)) return s;
    if (arr.length > 1) return s;
    s = writeArray(s, '__turathCatalog', [record(item, arr[0])]);
    stats.catalogsFilled++;
    return s;
  }
  s = s.replace('</body>', '<script>var __turathCatalog=' + JSON.stringify([record(item)]) + ';</script>\n</body>');
  stats.catalogsFilled++;
  return s;
}
function fixCards(s) {
  for (const p of action) {
    const image = p.videoPoster || p.image;
    if (!image) continue;
    const re = new RegExp('(<a\\b[^>]*href="[^"]*\\/products\\/' + p.id + '\\/[^"]*"[^>]*>[\\s\\S]*?<img\\b[^>]*\\bsrc=")[^"]*(")', 'gi');
    s = s.replace(re, (m, a, b) => { if (m.includes(a + image + b)) return m; stats.actionCards++; return a + image + b; });
  }
  return s;
}
function unifyOrg(s) {
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi;
  const blocks = [...s.matchAll(re)];
  const parsed = [];
  function scan(obj, found) {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) { obj.forEach(x => scan(x, found)); return; }
    const types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
    if (obj['@id'] === ORG_ID && types.some(t => ['Organization','LocalBusiness','Manufacturer'].includes(t))) found.push(obj);
    if (Array.isArray(obj['@graph'])) obj['@graph'].forEach(x => scan(x, found));
  }
  for (let i = 0; i < blocks.length; i++) {
    try { const j = JSON.parse(blocks[i][0].replace(/^<script[^>]*>|<\/script>$/gi, '')); const found=[]; scan(j,found); if(found.length) parsed.push({raw:blocks[i][0],json:j,found}); } catch (_) {}
  }
  const all = parsed.flatMap(x => x.found);
  if (!all.length) return s;
  const primary = all.find(x => (Array.isArray(x['@type']) ? x['@type'] : [x['@type']]).includes('LocalBusiness')) || all[0];
  primary.areaServed = 'Worldwide';
  if (Array.isArray(primary.contactPoint)) primary.contactPoint.forEach(x => { x.areaServed = 'Worldwide'; });
  const duplicates = new Set(all.filter(x => x !== primary));
  for (const entry of parsed) {
    const remove = obj => {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) { for(let i=obj.length-1;i>=0;i--){if(duplicates.has(obj[i]))obj.splice(i,1);else remove(obj[i]);} return; }
      if (Array.isArray(obj['@graph'])) for(let i=obj['@graph'].length-1;i>=0;i--){if(duplicates.has(obj['@graph'][i]))obj['@graph'].splice(i,1);else remove(obj['@graph'][i]);}
    };
    remove(entry.json);
    if (duplicates.has(entry.json)) s = s.replace(entry.raw, '');
    else s = s.replace(entry.raw, '<script type="application/ld+json">\n' + JSON.stringify(entry.json,null,2) + '\n</script>');
  }
  if (all.length > 1) stats.orgSchemasUnified++;
  return s;
}
function repair(file) {
  let s = fs.readFileSync(file, 'utf8');
  const actionPage = /[\\/]action\.html$/i.test(file);
  const actionProduct = /[\\/]products[\\/]action-item-\d+(?:[\\/]|\.html)/i.test(file);
  if (actionPage || actionProduct) {
    s = syncAction(s);
    if (actionProduct) { s = actionProductLanguage(s); stats.arabicActionPages++; }
    stats.actionPages++;
  }
  const productMatch = file.match(/[\\/]products[\\/]([^\\/]+)(?:[\\/]index\.html|\.html)$/i);
  if (productMatch) {
    const item = allItems.find(x => x.id === productMatch[1]);
    if (item) { s = fillCatalog(s, item); s = ensureArabicFont(s); }
  }
  s = preserveArabicProductLinks(s, file);
  if (/products(?:\.html|[\\/]index\.html)$/i.test(file)) s = fixCards(s);
  s = unifyOrg(s);
  s = s.replace(/<source\b(?=[^>]*data-src=["']\/video\/commute\.webm["'])[^>]*\/?>/gi, () => { stats.commuteRefsRemoved++; return ''; });
  // Final domain guard runs after all audit repairs so legacy static pages cannot reintroduce Vercel URLs.
  s = s.replace(/turath-egypt\.vercel\.app/gi, 'www.turath-egypt.com');
  fs.writeFileSync(file, s, 'utf8');
}
const done = new Set();
for (const file of [path.join(ROOT, 'index.html'), path.join(ROOT, 'action.html')]) {
  if (fs.existsSync(file)) { done.add(path.resolve(file)); repair(file); }
}
for (const dir of [path.join(ROOT, 'public'), path.join(ROOT, 'dist')]) {
  walk(dir, file => { const p = path.resolve(file); if (!done.has(p)) { done.add(p); repair(file); } });
}

for (const file of [
  path.join(ROOT,'llms.txt'), path.join(ROOT,'public','llms.txt'),
  path.join(ROOT,'public','llms-full.txt'), path.join(ROOT,'dist','llms.txt'),
  path.join(ROOT,'dist','llms-full.txt')
]) {
  if (!fs.existsSync(file)) continue;
  let s = fs.readFileSync(file,'utf8');
  if (file.endsWith('llms.txt')) {
    if (!/Manufacturing time:\s*10 to 25 days/i.test(s)) s = s.replace(/- Shipping:[^\n]*/i, '- Manufacturing time: 10 to 25 days.\n- Shipping: Available worldwide. Delivery timing and cost are quoted according to destination.');
    else s = s.replace(/- Shipping:[^\n]*/i, '- Shipping: Available worldwide. Delivery timing and cost are quoted according to destination.');
  } else {
    s = s.replace(/- Manufacturing time is 10 to 25 days\.[^\n]*/i, '- Manufacturing time is 10 to 25 days. Shipping is available worldwide; delivery timing and cost are quoted according to destination.');
    s = s.replace(/- International shipping arrangements are discussed according to the product and destination\.\n?/gi, '');
  }
  fs.writeFileSync(file,s,'utf8'); stats.llmsUpdated++;
}
console.log('[repair-production-audit] ' + JSON.stringify(stats));
