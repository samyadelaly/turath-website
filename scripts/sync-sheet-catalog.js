import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import sharp from 'sharp';
import {
  resolveCategory,
  validateCandidateProduct,
  generateCompliantCopy
} from './lib/turath-content-rules.js';

const execFileAsync = promisify(execFile);

const ROOT = process.cwd();
const SPREADSHEET_ID = '16vvR6FtXNnwL9kzPC5jcEVUA2PzCfcXFHWgxveshC_Q';
const SHEET_RANGE = 'كتالوج_المنتجات_الرئيسي!A1:AD500';
const AGY_ACCOUNT = process.env.AGY_ACCOUNT || 'turath.egypt@gmail.com';
const DEFAULT_CACHE_DIR = 'C:/Users/SAM/.gemini/antigravity/brain/4a138245-4728-4ee1-9f79-b3ec32249cff/scratch/drive_cache';
const DEFAULT_INFO_JSONL = 'C:/Users/SAM/.gemini/antigravity/brain/4a138245-4728-4ee1-9f79-b3ec32249cff/scratch/all_drive_info.jsonl';
const SHEET_GALLERY_PUBLIC_DIR = path.join(ROOT, 'public/assets/images/sheet-gallery');
const SITE_ORIGIN = 'https://turath-egypt.vercel.app';

function readJson(filePath) {
  let s = fs.readFileSync(filePath, 'utf8');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  return JSON.parse(s);
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function extractDriveId(urlOrId) {
  if (!urlOrId) return null;
  const s = String(urlOrId).trim();
  const m = s.match(/[-\w]{25,}/);
  return m ? m[0] : null;
}

function isLocalPath(val) {
  return typeof val === 'string' && (val.startsWith('/assets/') || val.startsWith('http://localhost') || val.startsWith('file://'));
}

const fpCache = new Map();
async function computeFingerprint(filePath) {
  if (fpCache.has(filePath)) return fpCache.get(filePath);
  const fileBuf = fs.readFileSync(filePath);
  const md5 = crypto.createHash('md5').update(fileBuf).digest('hex');
  const meta = await sharp(fileBuf).metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  const isLandscape = w >= h;

  // Decode full image ONCE into crisp single-channel grayscale raw buffer for fast sub-resizing
  const baseW = isLandscape ? 320 : 180;
  const baseH = isLandscape ? 180 : 320;
  const { data: grayBase, info: grayInfo } = await sharp(fileBuf)
    .toColourspace('b-w')
    .resize(baseW, baseH, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rawOpts = { raw: { width: grayInfo.width, height: grayInfo.height, channels: grayInfo.channels } };
  const toGray1Ch = (pipeline) => pipeline.toColourspace('b-w').raw().toBuffer();
  const vec = await toGray1Ch(sharp(grayBase, rawOpts).resize(16, 16, { fit: 'fill' }));

  const res = { vec, md5, width: w, height: h, isLandscape };
  if (isLandscape && w > 0 && h > 0) {
    res.l64 = await toGray1Ch(sharp(grayBase, rawOpts).resize(64, 36, { fit: 'fill' }));
    res.l32 = await toGray1Ch(sharp(grayBase, rawOpts).resize(32, 18, { fit: 'fill' }));
  } else if (w > 0 && h > 0) {
    const crops = [];
    for (const frac of [1.0, 0.72, 0.56, 0.42]) {
      const ch = Math.max(16, Math.round(grayInfo.height * frac));
      const ct = Math.round((grayInfo.height - ch) / 2);
      const th = Math.min(36, Math.round(36 * (frac === 1.0 ? 1 : 0.85)));
      const tw = Math.max(8, Math.round(th * (w / (h * frac))));
      if (tw <= 64 && th <= 36) {
        crops.push({
          w: tw,
          h: th,
          buf: await toGray1Ch(sharp(grayBase, rawOpts).extract({ left: 0, top: ct, width: grayInfo.width, height: ch }).resize(tw, th, { fit: 'fill' }))
        });
      }
    }
    const ch56 = Math.max(16, Math.round(grayInfo.height * 0.56));
    const ct56 = Math.round((grayInfo.height - ch56) / 2);
    crops.push({
      w: 28,
      h: 28,
      buf: await toGray1Ch(sharp(grayBase, rawOpts).extract({ left: 0, top: ct56, width: grayInfo.width, height: ch56 }).resize(28, 28, { fit: 'fill' }))
    });
    crops.push({
      w: 18,
      h: 18,
      buf: await toGray1Ch(sharp(grayBase, rawOpts).extract({ left: 0, top: ct56, width: grayInfo.width, height: ch56 }).resize(18, 18, { fit: 'fill' }))
    });
    res.pCrops = crops;
  }
  fpCache.set(filePath, res);
  return res;
}

function nccRegion(lBuf, lW, pBuf, pW, pH, offX, offY) {
  let ma = 0;
  let mb = 0;
  const n = pW * pH;
  for (let y = 0; y < pH; y++) {
    const ly = (offY + y) * lW + offX;
    const py = y * pW;
    for (let x = 0; x < pW; x++) {
      ma += lBuf[ly + x];
      mb += pBuf[py + x];
    }
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let y = 0; y < pH; y++) {
    const ly = (offY + y) * lW + offX;
    const py = y * pW;
    for (let x = 0; x < pW; x++) {
      const xa = lBuf[ly + x] - ma;
      const xb = pBuf[py + x] - mb;
      num += xa * xb;
      da += xa * xa;
      db += xb * xb;
    }
  }
  return (da > 1e-6 && db > 1e-6) ? num / Math.sqrt(da * db) : 0;
}

function matchPortraitToLandscapeScore(pFp, lFp) {
  if (!pFp?.pCrops || !lFp?.l64) return -1;
  let best = -1;
  for (const c of pFp.pCrops) {
    for (let oy = 0; oy <= 36 - c.h; oy += 2) {
      for (let ox = 0; ox <= 64 - c.w; ox += 1) {
        const s = nccRegion(lFp.l64, 64, c.buf, c.w, c.h, ox, oy);
        if (s > best) best = s;
      }
    }
  }
  return best;
}

function mseVec(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum / a.length);
}

async function readSheetRowsLive() {
  const cmd = process.platform === 'win32' ? 'gsheets.cmd' : 'gsheets';
  const { stdout } = await execFileAsync(cmd, [
    'readonly', 'read', SPREADSHEET_ID, SHEET_RANGE, '--json'
  ], {
    shell: process.platform === 'win32',
    env: { ...process.env, AGY_ACCOUNT },
    maxBuffer: 25 * 1024 * 1024
  });
  let clean = stdout;
  if (clean.charCodeAt(0) === 0xFEFF) clean = clean.slice(1);
  return JSON.parse(clean);
}

function rowsToObjects(matrix) {
  if (!Array.isArray(matrix) || !matrix.length) return [];
  if (!Array.isArray(matrix[0])) return matrix; // Already objects (e.g. test JSON)
  const headers = matrix[0].map(h => String(h || '').trim());
  const out = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row || !row.some(c => String(c || '').trim() !== '')) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] !== undefined ? String(row[idx]) : '';
    });
    obj.__rowNumber = i + 1;
    out.push(obj);
  }
  return out;
}

async function fetchDriveInfoForIds(ids, existingInfoMap) {
  const missing = ids.filter(id => !existingInfoMap[id]);
  if (!missing.length) return existingInfoMap;
  const cmd = process.platform === 'win32' ? 'gdrive.cmd' : 'gdrive';
  for (const id of missing) {
    try {
      const { stdout } = await execFileAsync(cmd, ['readonly', 'info', id, '--json'], {
        shell: process.platform === 'win32',
        env: { ...process.env, AGY_ACCOUNT },
        maxBuffer: 4 * 1024 * 1024
      });
      existingInfoMap[id] = JSON.parse(stdout);
    } catch (err) {
      console.warn(`[sync-sheet-catalog] Warning: could not read Drive info for ${id}: ${err.message}`);
    }
  }
  return existingInfoMap;
}

async function ensureLocalImageFile(entry, cacheDir) {
  // entry can be Drive ID or direct local path under public/
  if (entry.localSrc) {
    const abs = path.join(ROOT, 'public', entry.localSrc.replace(/^\//, ''));
    if (fs.existsSync(abs)) return { publicUrl: entry.localSrc, absPath: abs };
    return null;
  }
  const id = entry.driveId;
  if (!id) return null;

  const publicDest = path.join(SHEET_GALLERY_PUBLIC_DIR, `${id}.jpg`);
  const publicUrl = `/assets/images/sheet-gallery/${id}.jpg`;

  if (fs.existsSync(publicDest) && fs.statSync(publicDest).size > 500) {
    return { publicUrl, absPath: publicDest };
  }

  const cached = path.join(cacheDir, `${id}.jpg`);
  if (fs.existsSync(cached) && fs.statSync(cached).size > 500) {
    fs.mkdirSync(SHEET_GALLERY_PUBLIC_DIR, { recursive: true });
    fs.copyFileSync(cached, publicDest);
    return { publicUrl, absPath: publicDest };
  }

  // Fallback: strictly read-only download from Google Drive
  fs.mkdirSync(SHEET_GALLERY_PUBLIC_DIR, { recursive: true });
  const cmd = process.platform === 'win32' ? 'gdrive.cmd' : 'gdrive';
  try {
    await execFileAsync(cmd, ['readonly', 'download', id, '--out', publicDest], {
      shell: process.platform === 'win32',
      env: { ...process.env, AGY_ACCOUNT },
      maxBuffer: 10 * 1024 * 1024
    });
    if (fs.existsSync(publicDest) && fs.statSync(publicDest).size > 500) {
      return { publicUrl, absPath: publicDest };
    }
  } catch (err) {
    console.warn(`[sync-sheet-catalog] Download failed for Drive ID ${id}: ${err.message}`);
  }
  return null;
}

function parseOrderedImagesFromRow(row) {
  const rawList = [];
  const pushItem = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    if (isLocalPath(clean)) {
      rawList.push({ key: clean, localSrc: clean });
      return;
    }
    const id = extractDriveId(clean);
    if (id) rawList.push({ key: id, driveId: id });
  };

  if (row.All_Photos_URLs && row.All_Photos_URLs.trim()) {
    row.All_Photos_URLs.split('|').forEach(pushItem);
  }
  if (rawList.length === 0 && row.Primary_Image_URL && row.Primary_Image_URL.trim()) {
    pushItem(row.Primary_Image_URL);
  }
  if (row.Landscape_Photos_URLs && row.Landscape_Photos_URLs.trim()) {
    row.Landscape_Photos_URLs.split('|').forEach(pushItem);
  }
  if (row.Landscape_Hero_URL && row.Landscape_Hero_URL.trim()) {
    pushItem(row.Landscape_Hero_URL);
  }

  // Deduplicate strictly WITHIN the same product while preserving original order
  const seenKeys = new Set();
  const deduped = [];
  for (const item of rawList) {
    if (seenKeys.has(item.key)) continue;
    seenKeys.add(item.key);
    deduped.push(item);
  }
  return deduped;
}

async function buildGallerySlides(row, driveInfo, cacheDir, primaryLocalSrc = null, primaryLocalDesktopSrc = null) {
  const orderedRaw = parseOrderedImagesFromRow(row);
  const resolved = [];
  const seenMd5WithinProduct = new Set();

  for (const entry of orderedRaw) {
    const fileRes = await ensureLocalImageFile(entry, cacheDir);
    if (!fileRes) continue;
    let fp;
    try {
      fp = await computeFingerprint(fileRes.absPath);
    } catch {
      continue;
    }
    // Deduplicate identical file bytes within the SAME product (never across products!)
    if (seenMd5WithinProduct.has(fp.md5)) continue;
    seenMd5WithinProduct.add(fp.md5);

    const fileName = entry.driveId ? (driveInfo[entry.driveId]?.name || `${entry.driveId}.jpg`) : path.basename(fileRes.publicUrl);
    const isDesktopName = /_desktop\.(jpe?g|png|webp)$/i.test(fileName);
    const baseKey = fileName.replace(/_desktop\.(jpe?g|png|webp)$|\.(jpe?g|png|webp)$/i, '').toLowerCase();
    resolved.push({
      ...entry,
      publicUrl: fileRes.publicUrl,
      absPath: fileRes.absPath,
      fileName,
      baseKey,
      isDesktopName,
      isLandscape: fp.isLandscape,
      width: fp.width,
      height: fp.height,
      md5: fp.md5,
      vec: fp.vec,
      fp
    });
  }

  let primFp = null;
  let deskFp = null;
  if (primaryLocalSrc) {
    const absPrim = path.join(ROOT, 'public', primaryLocalSrc.replace(/^\//, ''));
    if (fs.existsSync(absPrim)) primFp = await computeFingerprint(absPrim);
  }
  if (primaryLocalDesktopSrc) {
    const absDesk = path.join(ROOT, 'public', primaryLocalDesktopSrc.replace(/^\//, ''));
    if (fs.existsSync(absDesk)) deskFp = await computeFingerprint(absDesk);
  }

  const portraits = resolved.filter(img => !img.isLandscape);
  const landscapes = resolved.filter(img => img.isLandscape);

  const pairedLForP = new Map(); // portrait.key -> landscape item
  const usedPKeys = new Set();
  const usedLKeys = new Set();

  // Track which Sheet portrait & landscape correspond to existing primary Slide 0
  let primSheetP = null;
  if (primFp) {
    primSheetP = portraits.find(p => p.md5 === primFp.md5 || mseVec(p.vec, primFp.vec) <= 3.0) || null;
  }
  if (deskFp) {
    const primSheetL = landscapes.find(l => l.md5 === deskFp.md5 || mseVec(l.vec, deskFp.vec) <= 3.0)
      || (primSheetP ? landscapes.find(l => l.baseKey === primSheetP.baseKey) : null);
    if (primSheetP) {
      usedPKeys.add(primSheetP.key);
    }
    if (primSheetL && primSheetP) {
      pairedLForP.set(primSheetP.key, primSheetL);
      usedLKeys.add(primSheetL.key);
    }
  }

  // Pass 1: Exact filename twin (<ts>_desktop.jpg <-> <ts>.jpg)
  for (const l of landscapes) {
    if (usedLKeys.has(l.key)) continue;
    const p = portraits.find(x => !usedPKeys.has(x.key) && x.baseKey === l.baseKey);
    if (p) {
      pairedLForP.set(p.key, l);
      usedPKeys.add(p.key);
      usedLKeys.add(l.key);
    }
  }

  // Pass 2: Visual 1-to-1 bijective matching (greedy best-first across remaining Portrait & Landscape images)
  // Guard: compute each L's best match across ALL portraits so a duplicate L never falls back onto a wrong 2nd-choice portrait!
  const bestOverallForL = new Map();
  for (const l of landscapes) {
    if (usedLKeys.has(l.key)) continue;
    let bestP = null;
    let bestSc = -1;
    for (const p of portraits) {
      const sc = matchPortraitToLandscapeScore(p.fp, l.fp);
      if (sc > bestSc) {
        bestSc = sc;
        bestP = p;
      }
    }
    bestOverallForL.set(l.key, { p: bestP, score: bestSc });
  }

  const candidates = [];
  for (const l of landscapes) {
    if (usedLKeys.has(l.key)) continue;
    const ov = bestOverallForL.get(l.key);
    for (const p of portraits) {
      if (usedPKeys.has(p.key)) continue;
      const sc = matchPortraitToLandscapeScore(p.fp, l.fp);
      // Skip if this L strongly belongs to an already-paired portrait (avoid mis-pairing a duplicate L!)
      if (ov && ov.p && ov.p.key !== p.key && ov.score >= 0.75 && sc < ov.score - 0.12) continue;
      candidates.push({ p, l, score: sc });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const c of candidates) {
    if (usedPKeys.has(c.p.key) || usedLKeys.has(c.l.key)) continue;
    const ov = bestOverallForL.get(c.l.key);
    if (ov && ov.p && usedPKeys.has(ov.p.key) && ov.score >= 0.75 && c.score < ov.score - 0.12) continue;
    if (c.score >= 0.55) {
      pairedLForP.set(c.p.key, c.l);
      usedPKeys.add(c.p.key);
      usedLKeys.add(c.l.key);
    }
  }

  // Pass 3: Check leftover landscapes — reject duplicate crops of already-paired shots!
  const acceptedLandscapes = [...pairedLForP.values()];
  if (deskFp) acceptedLandscapes.push({ fp: deskFp });

  const uniqueLeftoverLandscapes = [];
  for (const l of landscapes) {
    if (usedLKeys.has(l.key)) continue;
    let bestPairedPScore = -1;
    for (const p of portraits) {
      if (!usedPKeys.has(p.key)) continue;
      const sc = matchPortraitToLandscapeScore(p.fp, l.fp);
      if (sc > bestPairedPScore) bestPairedPScore = sc;
    }
    let bestLSim = -1;
    for (const al of acceptedLandscapes) {
      if (!al.fp?.l32 || !l.fp?.l32) continue;
      const s = nccRegion(al.fp.l32, 32, l.fp.l32, 32, 18, 0, 0);
      if (s > bestLSim) bestLSim = s;
    }
    // Duplicate of an already-paired portrait pose or near-identical landscape -> skip!
    if (bestPairedPScore >= 0.78 || bestLSim >= 0.82) {
      continue;
    }
    uniqueLeftoverLandscapes.push(l);
    acceptedLandscapes.push(l);
  }

  // Assemble slides preserving original ordered sequence:
  // Portrait items carry their paired desktopSrc; leftover unique landscapes are kept only as Landscape-only slides.
  const leftoverSet = new Set(uniqueLeftoverLandscapes.map(l => l.key));
  const slides = [];
  for (const img of resolved) {
    if (!img.isLandscape) {
      const pairedL = pairedLForP.get(img.key);
      const slide = {
        src: img.publicUrl,
        thumb: img.publicUrl,
        width: img.width,
        height: img.height,
        md5: img.md5,
        vec: img.vec
      };
      if (pairedL) {
        slide.desktopSrc = pairedL.publicUrl;
        slide.desktopWidth = pairedL.width;
        slide.desktopHeight = pairedL.height;
      }
      slides.push(slide);
    } else if (leftoverSet.has(img.key)) {
      slides.push({
        src: img.publicUrl,
        thumb: img.publicUrl,
        width: img.width,
        height: img.height,
        desktopSrc: img.publicUrl,
        desktopWidth: img.width,
        desktopHeight: img.height,
        md5: img.md5,
        vec: img.vec
      });
    }
  }

  // If this is an existing site product, preserve primaryLocalSrc & primaryLocalDesktopSrc cleanly at index 0
  if (primaryLocalSrc) {
    const filteredSlides = [];
    let matchedSlideDesktop = null;
    let matchedDeskW = null;
    let matchedDeskH = null;
    for (const s of slides) {
      if (primFp && (s.md5 === primFp.md5 || mseVec(s.vec, primFp.vec) <= 3.0)) {
        if (s.desktopSrc && !matchedSlideDesktop) {
          matchedSlideDesktop = s.desktopSrc;
          matchedDeskW = s.desktopWidth;
          matchedDeskH = s.desktopHeight;
        }
        continue;
      }
      filteredSlides.push(s);
    }

    const slide0 = {
      src: primaryLocalSrc,
      thumb: primaryLocalSrc,
      width: primFp?.width || 571,
      height: primFp?.height || 1024
    };
    if (deskFp) {
      slide0.desktopSrc = primaryLocalDesktopSrc;
      slide0.desktopWidth = deskFp.width;
      slide0.desktopHeight = deskFp.height;
    } else if (matchedSlideDesktop) {
      slide0.desktopSrc = matchedSlideDesktop;
      if (matchedDeskW) slide0.desktopWidth = matchedDeskW;
      if (matchedDeskH) slide0.desktopHeight = matchedDeskH;
    }

    return [slide0, ...filteredSlides].map(stripInternalFp);
  }

  return slides.map(stripInternalFp);
}

function stripInternalFp(s) {
  const out = { src: s.src, thumb: s.thumb, width: s.width, height: s.height };
  if (s.desktopSrc) {
    out.desktopSrc = s.desktopSrc;
    if (s.desktopWidth) out.desktopWidth = s.desktopWidth;
    if (s.desktopHeight) out.desktopHeight = s.desktopHeight;
  }
  return out;
}

async function runSync(options = {}) {
  const {
    sheetJsonPath = null,
    outputReportPath = path.join(ROOT, 'data/catalog-sync-report.json'),
    outputGalleriesPath = path.join(ROOT, 'data/product-galleries.json'),
    outputGeneratedPath = path.join(ROOT, 'data/generated-products.json'),
    outputReviewPath = path.join(ROOT, 'data/manual-review-queue.json'),
    cacheDir = DEFAULT_CACHE_DIR,
    liveSheet = false,
    dryRun = false
  } = options;

  const productsJson = readJson(path.join(ROOT, 'data/products.json'));
  const idMapData = readJson(path.join(ROOT, 'data/sheet-product-id-map.json'));
  const siteToSheet = idMapData.siteToSheet || {};

  // Build reverse index sheetProductId -> [existingWebsiteIds]
  const sheetToSites = {};
  const existingSiteIds = new Set();
  const existingItemById = {};
  for (const [cat, obj] of Object.entries(productsJson.categories)) {
    if (cat === 'action') continue;
    for (const it of obj.items) {
      existingSiteIds.add(it.id);
      existingItemById[it.id] = { cat, ...it };
      const mappedTid = siteToSheet[it.id] || it.id;
      sheetToSites[mappedTid] = sheetToSites[mappedTid] || [];
      sheetToSites[mappedTid].push(it.id);
    }
  }

  let rawMatrix;
  if (sheetJsonPath) {
    rawMatrix = readJson(sheetJsonPath);
  } else if (!liveSheet && fs.existsSync('C:/Users/SAM/.gemini/antigravity/brain/4a138245-4728-4ee1-9f79-b3ec32249cff/scratch/sheet_catalog.json')) {
    // Allow explicit cached snapshot unless --live is passed
    rawMatrix = readJson('C:/Users/SAM/.gemini/antigravity/brain/4a138245-4728-4ee1-9f79-b3ec32249cff/scratch/sheet_catalog.json');
  } else {
    rawMatrix = await readSheetRowsLive();
  }

  const rows = rowsToObjects(rawMatrix);

  // Load Drive metadata cache if present, else fetch missing IDs read-only
  const driveInfo = {};
  if (fs.existsSync(DEFAULT_INFO_JSONL)) {
    for (const line of fs.readFileSync(DEFAULT_INFO_JSONL, 'utf8').trim().split('\n')) {
      if (!line) continue;
      const o = JSON.parse(line);
      if (o._ok && o.data) driveInfo[o.id] = o.data;
    }
  }

  const allDriveIdsInFeed = new Set();
  for (const row of rows) {
    parseOrderedImagesFromRow(row).forEach(x => { if (x.driveId) allDriveIdsInFeed.add(x.driveId); });
  }
  await fetchDriveInfoForIds([...allDriveIdsInFeed], driveInfo);

  // Deduplicate rows by Product_ID within feed
  const seenSheetProductIds = new Set();
  const duplicateRowsSkipped = [];
  const galleriesBySiteId = {};
  const generatedProducts = [];
  const manualReviewQueue = [];

  for (const row of rows) {
    const pid = String(row.Product_ID || '').trim();
    if (!pid) {
      manualReviewQueue.push({
        rowNumber: row.__rowNumber || null,
        Product_ID: '',
        reasons: ['missing_or_invalid_product_id'],
        raw: { Name_EN: row.Name_EN, Name_AR: row.Name_AR, Category: row.Category }
      });
      continue;
    }

    if (seenSheetProductIds.has(pid)) {
      duplicateRowsSkipped.push({
        Product_ID: pid,
        rowNumber: row.__rowNumber || null,
        reason: 'duplicate_product_id_in_sheet_feed'
      });
      continue;
    }
    seenSheetProductIds.add(pid);

    const matchedSiteIds = sheetToSites[pid] || [];

    if (matchedSiteIds.length > 0) {
      // Existing product(s) mapped via Product_ID — NEVER mutate data/products.json!
      for (const sid of matchedSiteIds) {
        const siteItem = existingItemById[sid];
        const desktopCandidate = siteItem.image.replace(/(\.[a-z0-9]+)$/i, '-desktop$1');
        const slides = await buildGallerySlides(row, driveInfo, cacheDir, siteItem.image, desktopCandidate);
        galleriesBySiteId[sid] = {
          sheetProductId: pid,
          count: slides.length,
          gallery: slides
        };
      }
      continue;
    }

    // Also guard if Product_ID directly collides with any existing website product ID
    if (existingSiteIds.has(pid)) {
      duplicateRowsSkipped.push({
        Product_ID: pid,
        rowNumber: row.__rowNumber || null,
        reason: 'product_id_already_exists_in_products_json'
      });
      continue;
    }

    // Newly detected Product_ID! Resolve images first so we can verify image availability
    const candidateSlides = await buildGallerySlides(row, driveInfo, cacheDir, null, null);
    const validation = validateCandidateProduct(row, candidateSlides.length);
    if (!validation.ok) {
      manualReviewQueue.push({
        Product_ID: pid,
        rowNumber: row.__rowNumber || null,
        reasons: validation.reasons,
        raw: {
          Name_EN: row.Name_EN || '',
          Name_AR: row.Name_AR || '',
          Category: row.Category || '',
          Specs_EN: row.Specs_EN || '',
          Specs_AR: row.Specs_AR || '',
          Photos_Count: row.Photos_Count || ''
        }
      });
      continue;
    }

    const copy = generateCompliantCopy(row);
    const firstSlide = candidateSlides[0];
    const firstLandscape = candidateSlides.find(s => s.desktopSrc) || firstSlide;
    const catMeta = validation.category;

    const newItem = {
      id: pid,
      sheetProductId: pid,
      isAutoGenerated: true,
      title: copy.title,
      titleAr: copy.titleAr,
      description: copy.description,
      descriptionAr: copy.descriptionAr,
      keywords: catMeta.defaultKeywords,
      image: firstSlide.src,
      desktopImage: firstSlide.desktopSrc || firstLandscape.desktopSrc || firstSlide.src,
      categorySlug: catMeta.slug,
      categoryTitle: catMeta.title,
      categoryTitleAr: catMeta.titleAr,
      categoryFile: catMeta.file
    };

    generatedProducts.push(newItem);
    galleriesBySiteId[pid] = {
      sheetProductId: pid,
      count: candidateSlides.length,
      gallery: candidateSlides
    };
  }

  // Group generated products by categorySlug preserving deterministic order
  const generatedByCategory = {};
  for (const item of generatedProducts) {
    generatedByCategory[item.categorySlug] = generatedByCategory[item.categorySlug] || [];
    generatedByCategory[item.categorySlug].push(item);
  }

  const singleImageProducts = Object.entries(galleriesBySiteId).filter(([, v]) => v.count <= 1).map(([id]) => id);
  const multiImageProducts = Object.entries(galleriesBySiteId).filter(([, v]) => v.count > 1).map(([id]) => id);

  const report = {
    generatedAt: new Date().toISOString(),
    sourceMode: sheetJsonPath ? `file:${sheetJsonPath}` : (liveSheet ? 'google-sheets-live-readonly' : 'cached-sheet-readonly'),
    totalSheetRowsProcessed: rows.length,
    uniqueSheetProductIds: seenSheetProductIds.size,
    existingMatchedItemsCount: Object.keys(galleriesBySiteId).filter(id => existingSiteIds.has(id)).length,
    newVerifiedProductsCount: generatedProducts.length,
    singleImageProductsCount: singleImageProducts.length,
    multiImageProductsCount: multiImageProducts.length,
    duplicatesSkippedCount: duplicateRowsSkipped.length,
    duplicatesSkipped: duplicateRowsSkipped,
    manualReviewQueueCount: manualReviewQueue.length,
    manualReviewQueue
  };

  if (!dryRun) {
    writeJson(outputGalleriesPath, {
      version: 1,
      generatedAt: report.generatedAt,
      items: galleriesBySiteId
    });
    writeJson(outputGeneratedPath, {
      version: 1,
      generatedAt: report.generatedAt,
      items: generatedProducts,
      byCategory: generatedByCategory
    });
    writeJson(outputReviewPath, {
      version: 1,
      generatedAt: report.generatedAt,
      items: manualReviewQueue
    });
    writeJson(outputReportPath, report);
  }

  console.log('[sync-sheet-catalog] Done:', JSON.stringify({
    totalRows: report.totalSheetRowsProcessed,
    existingMatched: report.existingMatchedItemsCount,
    newVerified: report.newVerifiedProductsCount,
    singleImage: report.singleImageProductsCount,
    multiImage: report.multiImageProductsCount,
    duplicatesSkipped: report.duplicatesSkippedCount,
    manualReview: report.manualReviewQueueCount
  }));

  return { report, galleriesBySiteId, generatedProducts, manualReviewQueue };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'))) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return (i !== -1 && args[i + 1]) ? args[i + 1] : null;
  };
  runSync({
    sheetJsonPath: getArg('--test-sheet'),
    liveSheet: args.includes('--live'),
    dryRun: args.includes('--dry-run')
  }).catch(err => {
    console.error('[sync-sheet-catalog] Fatal error:', err);
    process.exit(1);
  });
}

export { runSync };
