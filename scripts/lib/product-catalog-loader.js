import fs from 'fs';
import path from 'path';

function getCategoryItemNumber(id, slug) {
  const prefix = slug + '-item-';
  const value = String(id || '');
  if (!value.startsWith(prefix)) return null;
  const suffix = value.slice(prefix.length);
  return /^[0-9]+$/.test(suffix) ? Number(suffix) : null;
}

/**
 * Loads `data/products.json` (100% preserved existing items) and cleanly merges
 * verified auto-generated new products (`data/generated-products.json`) and
 * Product_ID-matched galleries (`data/product-galleries.json`).
 * Generated products receive stable category item IDs while their original
 * Google Sheets Product_ID remains in sheetProductId.
 */
export function loadMergedCatalog(rootDir) {
  const productsPath = path.join(rootDir, 'data', 'products.json');
  const generatedPath = path.join(rootDir, 'data', 'generated-products.json');
  const galleriesPath = path.join(rootDir, 'data', 'product-galleries.json');

  const baseData = JSON.parse(fs.readFileSync(productsPath, 'utf8'));
  const galleriesData = fs.existsSync(galleriesPath)
    ? (JSON.parse(fs.readFileSync(galleriesPath, 'utf8')).items || {})
    : {};
  const generatedData = fs.existsSync(generatedPath)
    ? JSON.parse(fs.readFileSync(generatedPath, 'utf8'))
    : { items: [], byCategory: {} };

  const seenIds = new Set();
  const seenSheetIds = new Set();
  const mergedCategories = {};
  const galleriesById = { ...galleriesData };
  const nextItemNumber = {};

  // Preserve every existing site ID and append generated products after the
  // highest existing number. Never fill gaps: a gap may represent a retired ID.
  for (const [slug, catObj] of Object.entries(baseData.categories || {})) {
    const items = (catObj.items || []).map((item) => {
      seenIds.add(item.id);
      const number = getCategoryItemNumber(item.id, slug);
      if (number !== null) nextItemNumber[slug] = Math.max(nextItemNumber[slug] || 0, number);
      const galEntry = galleriesData[item.id];
      if (galEntry && galEntry.sheetProductId) {
        seenSheetIds.add(galEntry.sheetProductId);
      }
      return { ...item };
    });
    mergedCategories[slug] = { ...catObj, items };
  }

  // Reserve any already-normalized generated IDs before allocating new ones.
  for (const item of (generatedData.items || [])) {
    if (!item || !item.id) continue;
    const slug = item.categorySlug || 'decor';
    const number = getCategoryItemNumber(item.id, slug);
    if (number !== null) nextItemNumber[slug] = Math.max(nextItemNumber[slug] || 0, number);
  }

  for (const newItem of (generatedData.items || [])) {
    if (!newItem || !newItem.id) continue;
    const pidKey = newItem.sheetProductId || newItem.id;
    if (seenSheetIds.has(pidKey)) continue;

    const slug = newItem.categorySlug || 'decor';
    if (!mergedCategories[slug]) {
      mergedCategories[slug] = {
        title: newItem.categoryTitle || slug,
        titleAr: newItem.categoryTitleAr || slug,
        items: []
      };
    }

    const existingSiteId = getCategoryItemNumber(newItem.id, slug) !== null;
    let siteId = existingSiteId ? newItem.id : '';
    if (!siteId) {
      let candidate = (nextItemNumber[slug] || 0) + 1;
      while (seenIds.has(slug + '-item-' + candidate)) candidate++;
      siteId = slug + '-item-' + candidate;
      nextItemNumber[slug] = candidate;
    }
    if (seenIds.has(siteId)) continue;

    seenIds.add(siteId);
    seenSheetIds.add(pidKey);
    const normalizedItem = {
      ...newItem,
      id: siteId,
      sheetProductId: pidKey
    };
    mergedCategories[slug].items.push(normalizedItem);

    // Keep the original sheet-keyed gallery intact and expose a site-ID alias
    // so every build stage can resolve the same gallery after ID normalization.
    const galleryEntry = galleriesData[pidKey] || galleriesData[newItem.id];
    if (galleryEntry) galleriesById[siteId] = galleryEntry;
  }

  return {
    categories: mergedCategories,
    galleriesById,
    generatedItems: generatedData.items || []
  };
}
