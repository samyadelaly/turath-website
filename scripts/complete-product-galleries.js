import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const EXCHANGE_DIR = 'C:/Users/SAM/.gemini/antigravity/scratch/TURATH_Image_Cleanup/TURATH_Image_Exchange';
const GALLERIES_PATH = path.join(ROOT, 'data', 'product-galleries.json');
const GENERATED_PATH = path.join(ROOT, 'data', 'generated-products.json');
const ADDITIONS_PATH = path.join(ROOT, 'data', 'exchange-additions.json');
const SHEET_GALLERY_DIR = path.join(ROOT, 'public', 'assets', 'images', 'sheet-gallery');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
}

function writeJson(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function is169(w, h) {
  return w > 0 && h > 0 && Math.abs(w / h - 16 / 9) / (16 / 9) <= 0.03;
}

function is916(w, h) {
  return w > 0 && h > 0 && Math.abs(w / h - 9 / 16) / (9 / 16) <= 0.03;
}

function extractDriveIdFromUrl(u) {
  const m = String(u || '').match(/sheet-gallery\/([^/.]+)\./);
  return m ? m[1] : '';
}

function resolveExchangeSourceFile(r) {
  if (r.mirrored_local_copies?.length) {
    const p = path.join(ROOT, 'public', r.mirrored_local_copies[0].replace(/^\/+/, ''));
    if (fs.existsSync(p)) return p;
  }
  if (r.original_image_path && fs.existsSync(r.original_image_path)) return r.original_image_path;
  return null;
}

function ensurePublicSheetAsset(record) {
  // If already in public/assets/images/..., return existing relative URL
  if (record.mirrored_local_copies?.length) {
    const rel = record.mirrored_local_copies[0];
    const abs = path.join(ROOT, 'public', rel.replace(/^\/+/, ''));
    if (fs.existsSync(abs)) return rel;
  }
  if (record.original_url && record.original_url.startsWith('/assets/')) {
    const abs = path.join(ROOT, 'public', record.original_url.replace(/^\/+/, ''));
    if (fs.existsSync(abs)) return record.original_url;
  }

  // Copy non-destructively into public/assets/images/sheet-gallery/
  const srcPath = record.local_file_path || resolveExchangeSourceFile(record);
  if (!srcPath || !fs.existsSync(srcPath)) return null;

  const ext = path.extname(srcPath).toLowerCase() || '.jpg';
  const baseName = record.drive_file_id
    ? `${record.drive_file_id}${ext}`
    : `${record.image_record_id}${ext}`;
  const destAbs = path.join(SHEET_GALLERY_DIR, baseName);
  fs.mkdirSync(SHEET_GALLERY_DIR, { recursive: true });
  if (!fs.existsSync(destAbs)) {
    fs.copyFileSync(srcPath, destAbs);
  }
  return `/assets/images/sheet-gallery/${baseName}`;
}

const galleriesDoc = readJson(GALLERIES_PATH);
const generatedDoc = readJson(GENERATED_PATH);
const invDoc = readJson(path.join(EXCHANGE_DIR, 'image_inventory.json'));
const dupDoc = readJson(path.join(EXCHANGE_DIR, 'duplicate_groups.json'));
const additionsDoc = fs.existsSync(ADDITIONS_PATH) ? readJson(ADDITIONS_PATH) : { records: [] };

// Map derivative counterparts (DERIV-xxx) and visual/exact duplicate groups
const derivCounterpartMap = new Map(); // image_record_id -> [counterpart_ids]
for (const g of dupDoc.landscape_portrait_derivative_groups || []) {
  const ids = (g.members || []).map(m => m.image_record_id);
  for (const id of ids) {
    derivCounterpartMap.set(id, ids.filter(x => x !== id));
  }
}

const invById = new Map();
const invByDriveId = new Map();
const invByUrl = new Map();

for (const r of [...(invDoc.records || []), ...(additionsDoc.records || [])]) {
  invById.set(r.image_record_id, r);
  if (r.drive_file_id && !invByDriveId.has(r.drive_file_id)) {
    invByDriveId.set(r.drive_file_id, r);
  }
  if (r.mirrored_local_copies?.[0]) {
    invByUrl.set(r.mirrored_local_copies[0], r);
  }
  if (r.original_url && r.original_url.startsWith('/assets/')) {
    invByUrl.set(r.original_url, r);
  }
}

// Group candidate records by product_id
const candidatesByPid = new Map();
for (const r of [...(invDoc.records || []), ...(additionsDoc.records || [])]) {
  if (!r.product_id || r.product_id === 'UNMATCHED') continue;
  if (r.orientation !== '16:9' && r.orientation !== '9:16') continue;
  if (r.is_redundant_duplicate) continue;
  if (!candidatesByPid.has(r.product_id)) candidatesByPid.set(r.product_id, []);
  candidatesByPid.get(r.product_id).push(r);
}

let updatedEntriesCount = 0;
let slidesCleanedCount = 0;
let slidesAddedCount = 0;
let slidesTrimmedOver5 = 0;

for (const [gk, entry] of Object.entries(galleriesDoc.items || {})) {
  const pid = entry.sheetProductId;
  const origArr = entry.gallery || [];
  const usedKeys = new Set(); // sha256, driveId, url, visualDupGroup, exactDupGroup

  const markUsed = (rec, url) => {
    if (url) usedKeys.add(`url:${url}`);
    if (rec?.drive_file_id) usedKeys.add(`drv:${rec.drive_file_id}`);
    if (rec?.sha256) usedKeys.add(`sha:${rec.sha256}`);
    if (rec?.exact_duplicate_group_id) usedKeys.add(`ex:${rec.exact_duplicate_group_id}`);
    if (rec?.visual_duplicate_group_id) usedKeys.add(`vis:${rec.visual_duplicate_group_id}`);
  };

  const isAlreadyUsed = (rec, url) => {
    if (url && usedKeys.has(`url:${url}`)) return true;
    if (rec?.drive_file_id && usedKeys.has(`drv:${rec.drive_file_id}`)) return true;
    if (rec?.sha256 && usedKeys.has(`sha:${rec.sha256}`)) return true;
    if (rec?.exact_duplicate_group_id && usedKeys.has(`ex:${rec.exact_duplicate_group_id}`)) return true;
    if (rec?.visual_duplicate_group_id && usedKeys.has(`vis:${rec.visual_duplicate_group_id}`)) return true;
    return false;
  };

  const lookupRecForUrl = (u) => {
    const did = extractDriveIdFromUrl(u);
    return (did && invByDriveId.get(did)) || invByUrl.get(u) || null;
  };

  // 1. Clean existing slides: keep ONLY valid 9:16 src and valid 16:9 desktopSrc belonging to pid, max 5
  const cleanSlides = [];
  for (const s of origArr) {
    let validSrc = s.src && is916(s.width, s.height) ? s.src : null;
    let validDesk = s.desktopSrc && is169(s.desktopWidth, s.desktopHeight) ? s.desktopSrc : null;

    const srcRec = validSrc ? lookupRecForUrl(validSrc) : null;
    const deskRec = validDesk ? lookupRecForUrl(validDesk) : null;

    // Cross-product guard
    if (srcRec && srcRec.product_id && srcRec.product_id !== pid) validSrc = null;
    if (deskRec && deskRec.product_id && deskRec.product_id !== pid) validDesk = null;

    // Duplicate guard
    if (validSrc && isAlreadyUsed(srcRec, validSrc)) validSrc = null;
    if (validDesk && isAlreadyUsed(deskRec, validDesk)) validDesk = null;

    if (!validSrc && !validDesk) {
      slidesCleanedCount++;
      continue;
    }

    if (validSrc !== s.src || validDesk !== s.desktopSrc) slidesCleanedCount++;

    if (validSrc) markUsed(srcRec, validSrc);
    if (validDesk) markUsed(deskRec, validDesk);

    const nextSlide = {};
    if (validSrc) {
      nextSlide.src = validSrc;
      nextSlide.thumb = validSrc;
      nextSlide.width = s.width;
      nextSlide.height = s.height;
    }
    if (validDesk) {
      nextSlide.desktopSrc = validDesk;
      nextSlide.desktopWidth = s.desktopWidth;
      nextSlide.desktopHeight = s.desktopHeight;
    }
    cleanSlides.push(nextSlide);
    if (cleanSlides.length >= 5) break;
  }

  if (origArr.length > 5) {
    slidesTrimmedOver5 += (origArr.length - cleanSlides.length);
  }

  // 2. Pair any slide missing desktopSrc or src using DERIV-xxx or available 16:9 / 9:16 pool
  const pool = candidatesByPid.get(pid) || [];
  const pool916 = pool.filter(r => r.orientation === '9:16');
  const pool169 = pool.filter(r => r.orientation === '16:9');

  // Sort pool: prefer drive_original and existing sheet/preferred before derivatives
  const scoreRec = (r) => {
    let sc = 0;
    if (r.source_type === 'drive_original') sc += 4;
    if (r.source_type === 'incoming_confirmed') sc += 3;
    if (r.is_preferred) sc += 2;
    if (r.is_in_active_sheet) sc += 1;
    return sc;
  };
  pool916.sort((a, b) => scoreRec(b) - scoreRec(a));
  pool169.sort((a, b) => scoreRec(b) - scoreRec(a));

  // Complete missing desktopSrc on existing 9:16 slides
  for (const s of cleanSlides) {
    if (s.src && !s.desktopSrc) {
      const sRec = lookupRecForUrl(s.src);
      let candidateDesk = null;
      if (sRec) {
        for (const cid of derivCounterpartMap.get(sRec.image_record_id) || []) {
          const cRec = invById.get(cid);
          if (cRec && cRec.product_id === pid && cRec.orientation === '16:9' && !isAlreadyUsed(cRec, null)) {
            candidateDesk = cRec;
            break;
          }
        }
      }
      if (!candidateDesk) {
        candidateDesk = pool169.find(r => !isAlreadyUsed(r, ensurePublicSheetAsset(r)));
      }
      if (candidateDesk) {
        const url = ensurePublicSheetAsset(candidateDesk);
        if (url && !isAlreadyUsed(candidateDesk, url)) {
          s.desktopSrc = url;
          s.desktopWidth = candidateDesk.width;
          s.desktopHeight = candidateDesk.height;
          markUsed(candidateDesk, url);
        }
      }
    }
    if (!s.src && s.desktopSrc) {
      const dRec = lookupRecForUrl(s.desktopSrc);
      let candidatePort = null;
      if (dRec) {
        for (const cid of derivCounterpartMap.get(dRec.image_record_id) || []) {
          const cRec = invById.get(cid);
          if (cRec && cRec.product_id === pid && cRec.orientation === '9:16' && !isAlreadyUsed(cRec, null)) {
            candidatePort = cRec;
            break;
          }
        }
      }
      if (!candidatePort) {
        candidatePort = pool916.find(r => !isAlreadyUsed(r, ensurePublicSheetAsset(r)));
      }
      if (candidatePort) {
        const url = ensurePublicSheetAsset(candidatePort);
        if (url && !isAlreadyUsed(candidatePort, url)) {
          s.src = url;
          s.thumb = url;
          s.width = candidatePort.width;
          s.height = candidatePort.height;
          markUsed(candidatePort, url);
        }
      }
    }
  }

  // 3. Add up to 5 unique slides for products currently < 5
  while (cleanSlides.length < 5) {
    const nextPort = pool916.find(r => !isAlreadyUsed(r, ensurePublicSheetAsset(r)));
    const nextDesk = (() => {
      if (nextPort) {
        for (const cid of derivCounterpartMap.get(nextPort.image_record_id) || []) {
          const cRec = invById.get(cid);
          if (cRec && cRec.product_id === pid && cRec.orientation === '16:9' && !isAlreadyUsed(cRec, ensurePublicSheetAsset(cRec))) {
            return cRec;
          }
        }
      }
      return pool169.find(r => !isAlreadyUsed(r, ensurePublicSheetAsset(r)));
    })();

    if (!nextPort && !nextDesk) break;

    const newSlide = {};
    if (nextPort) {
      const pUrl = ensurePublicSheetAsset(nextPort);
      if (pUrl && !isAlreadyUsed(nextPort, pUrl)) {
        newSlide.src = pUrl;
        newSlide.thumb = pUrl;
        newSlide.width = nextPort.width;
        newSlide.height = nextPort.height;
        markUsed(nextPort, pUrl);
      }
    }
    if (nextDesk) {
      const dUrl = ensurePublicSheetAsset(nextDesk);
      if (dUrl && !isAlreadyUsed(nextDesk, dUrl)) {
        newSlide.desktopSrc = dUrl;
        newSlide.desktopWidth = nextDesk.width;
        newSlide.desktopHeight = nextDesk.height;
        markUsed(nextDesk, dUrl);
      }
    }
    if (!newSlide.src && !newSlide.desktopSrc) break;
    cleanSlides.push(newSlide);
    slidesAddedCount++;
  }

  if (JSON.stringify(cleanSlides) !== JSON.stringify(origArr)) {
    entry.gallery = cleanSlides;
    entry.count = cleanSlides.length;
    updatedEntriesCount++;
  }
}

// Keep generated-products.json primary images aligned with cleaned galleries
for (const genItem of generatedDoc.items || []) {
  const gal = galleriesDoc.items?.[genItem.id];
  if (!gal || !gal.gallery?.length) continue;
  const firstPort = gal.gallery.find(s => s.src);
  const firstDesk = gal.gallery.find(s => s.desktopSrc);
  if (firstPort?.src) genItem.image = firstPort.src;
  if (firstDesk?.desktopSrc) genItem.desktopImage = firstDesk.desktopSrc;
}

galleriesDoc.generatedAt = new Date().toISOString();
writeJson(GALLERIES_PATH, galleriesDoc);
writeJson(GENERATED_PATH, generatedDoc);

// Print final distribution
const dist = {};
const under2 = [];
for (const [gk, entry] of Object.entries(galleriesDoc.items || {})) {
  const n = (entry.gallery || []).length;
  dist[n] = (dist[n] || 0) + 1;
  if (n < 2) under2.push({ gk, pid: entry.sheetProductId, count: n });
}

console.log(JSON.stringify({
  updatedEntriesCount,
  slidesCleanedCount,
  slidesAddedCount,
  slidesTrimmedOver5,
  finalSlideCountDistribution: dist,
  remainingUnder2Count: under2.length,
  remainingUnder2: under2,
}, null, 2));
