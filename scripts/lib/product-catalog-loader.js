import fs from 'fs';
import path from 'path';

/**
 * Loads `data/products.json` (100% preserved existing items) and cleanly merges
 * verified auto-generated new products (`data/generated-products.json`) and
 * Product_ID-matched galleries (`data/product-galleries.json`).
 * Deduplicates deterministically by unique product id / sheetProductId.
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

  for (const [slug, catObj] of Object.entries(baseData.categories || {})) {
    const items = (catObj.items || []).map((item) => {
      seenIds.add(item.id);
      const galEntry = galleriesData[item.id];
      if (galEntry && galEntry.sheetProductId) {
        seenSheetIds.add(galEntry.sheetProductId);
      }
      return { ...item };
    });
    mergedCategories[slug] = { ...catObj, items };
  }

  for (const newItem of (generatedData.items || [])) {
    if (!newItem || !newItem.id) continue;
    const pidKey = newItem.sheetProductId || newItem.id;
    if (seenIds.has(newItem.id) || seenSheetIds.has(pidKey)) continue;
    seenIds.add(newItem.id);
    seenSheetIds.add(pidKey);

    const slug = newItem.categorySlug || 'decor';
    if (!mergedCategories[slug]) {
      mergedCategories[slug] = {
        title: newItem.categoryTitle || slug,
        titleAr: newItem.categoryTitleAr || slug,
        items: []
      };
    }
    mergedCategories[slug].items.push({ ...newItem });
  }

  return {
    categories: mergedCategories,
    galleriesById: galleriesData,
    generatedItems: generatedData.items || []
  };
}
