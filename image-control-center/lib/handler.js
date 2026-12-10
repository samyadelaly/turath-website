import { get as getPrivateBlob, put as putPrivateBlob, del as deletePrivateBlob } from "@vercel/blob";
import { createSign, createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const PRODUCT_FOLDER_ID = "1bqaX75EJk1gf77pYCv9AtNdJqCnt6Kbr";
const PRODUCT_FOLDER_NAME = "Turath products ";
const EXCHANGE_FOLDER_ID = "1B291JX-e6Tq1rjaiB_OtjfhJf-qcHWVQ";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CATALOG_URL = "https://raw.githubusercontent.com/samyadelaly/turath-website/geo-comprehensive-repair/data/products.json";
const MANIFESTS = [
  { name: "image_inventory.csv", id: "10CELZZHJzixVC-A06CinFmUExooUOd1B", format: "csv" },
  { name: "image_inventory.json", id: "1pD7vUS19F18h37wVndee6sNdsalCtsMJ", format: "json" },
  { name: "duplicate_groups.json", id: "1dhYkNnF4X8QRVSK76OpBZYErjtBAy8Um", format: "json" },
  { name: "similar_angles.json", id: "1vm_TUITWYfmtrr-P6VEZ8qwajZrU326o", format: "json" },
  { name: "product_image_matches.json", id: "170EsrIQ50Pz7l97wIlicsH4_7MklIHbJ", format: "json" },
  { name: "orientation_classification.json", id: "1q5w_1dj0tfIhk7c9FmXl8OkH56JpE-KT", format: "json" },
  { name: "recommended_product_images.json", id: "1Xuc-ymv3MTJhuL8-cu4hb3uK5bGqXVk8", format: "json" },
  { name: "review_status.json", id: "1CZIeJiLjB4dFqx_e9Vt_Dn1EW-SPHKjE", format: "json" },
  { name: "audit_summary.md", id: "1d6l95RCEweU3N3zqIVVEElyBllZXKAJh", format: "markdown" }
];

let accessTokenCache = { token: "", expiresAt: 0, pending: null };
let exchangeCache = { data: null, expiresAt: 0, pending: null };
let catalogCache = { data: null, expiresAt: 0, pending: null };
const CACHE_MS = 5 * 60 * 1000;

function json(res, status, value, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  res.end(JSON.stringify(value));
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

function previewToken(fileId, expiresAt) {
  const secret = process.env.TURATH_CONTROL_CENTER_PASSWORD || "";
  if (!secret) throw new Error("Preview token signing is unavailable.");
  const payload = String(fileId) + "." + String(expiresAt);
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return String(expiresAt) + "." + signature;
}

function validPreviewToken(fileId, token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || !/^\d{10}$/.test(parts[0]) || !/^[A-Za-z0-9_-]{40,50}$/.test(parts[1])) return false;
  const expiresAt = Number(parts[0]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < now || expiresAt > now + 20 * 60) return false;
  try {
    const expected = previewToken(fileId, expiresAt).split(".")[1];
    return safeEqual(parts[1], expected);
  } catch {
    return false;
  }
}

function requireAuth(req, res) {
  const expectedUser = process.env.TURATH_CONTROL_CENTER_USER || "";
  const expectedPassword = process.env.TURATH_CONTROL_CENTER_PASSWORD || "";
  if (!expectedUser || !expectedPassword) {
    json(res, 503, {
      ok: false,
      error: "Control Center login is not configured yet. Add TURATH_CONTROL_CENTER_USER and TURATH_CONTROL_CENTER_PASSWORD to the Vercel Preview environment."
    });
    return false;
  }
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="TURATH Image Control Center", charset="UTF-8"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end("Authentication required");
    return false;
  }
  let decoded = "";
  try { decoded = Buffer.from(header.slice(6), "base64").toString("utf8"); } catch {}
  const split = decoded.indexOf(":");
  const valid = split > 0
    && safeEqual(decoded.slice(0, split), expectedUser)
    && safeEqual(decoded.slice(split + 1), expectedPassword);
  if (!valid) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="TURATH Image Control Center", charset="UTF-8"',
      "Cache-Control": "no-store"
    });
    res.end("Invalid credentials");
    return false;
  }
  return true;
}

function base64url(value) {
  return Buffer.from(value).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function getServiceAccount() {
  const raw = process.env.TURATH_GOOGLE_SERVICE_ACCOUNT_JSON || "";
  if (!raw.trim()) throw new Error("Google Service Account is not configured. Add TURATH_GOOGLE_SERVICE_ACCOUNT_JSON to the Vercel Preview environment.");
  let account;
  try { account = JSON.parse(raw); } catch {
    throw new Error("TURATH_GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the complete downloaded service-account JSON file.");
  }
  if (!account.client_email || !account.private_key) {
    throw new Error("The Service Account JSON is missing client_email or private_key.");
  }
  if (account.client_email !== "turath-image-control-center-re@turath-admin-sync.iam.gserviceaccount.com") {
    throw new Error("The configured JSON belongs to a different Service Account. Use the turath-image-control-center-re account JSON key.");
  }
  return account;
}

async function getDriveAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (accessTokenCache.token && accessTokenCache.expiresAt > now + 90) return accessTokenCache.token;
  if (accessTokenCache.pending) return accessTokenCache.pending;
  accessTokenCache.pending = (async () => {
    const account = getServiceAccount();
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(JSON.stringify({
      iss: account.client_email,
      scope: DRIVE_SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600
    }));
    const unsigned = header + "." + claims;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + "." + signer.sign(account.private_key).toString("base64url");
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      }),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error("Google rejected the Service Account token request (HTTP " + response.status + "). Check the JSON key and confirm the Drive API is enabled.");
    const result = await response.json();
    if (!result.access_token) throw new Error("Google did not return a Drive access token.");
    accessTokenCache = {
      token: result.access_token,
      expiresAt: now + Number(result.expires_in || 3600),
      pending: null
    };
    return result.access_token;
  })();
  try { return await accessTokenCache.pending; }
  finally { accessTokenCache.pending = null; }
}

async function driveApi(url, token) {
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    const status = response.status;
    if (status === 403 || status === 404) {
      throw new Error("Google Drive denied access (HTTP " + status + "). Confirm the service-account email has Viewer access to both TURATH folders and that Drive API is enabled.");
    }
    throw new Error("Google Drive request failed (HTTP " + status + ").");
  }
  return response;
}

async function fetchManifest(token, manifest) {
  const metadataUrl = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(manifest.id));
  metadataUrl.searchParams.set("fields", "id,name,mimeType,size,parents,trashed");
  const metadataResponse = await driveApi(metadataUrl, token);
  const metadata = await metadataResponse.json();
  if (metadata.id !== manifest.id || metadata.trashed || metadata.name !== manifest.name || !(metadata.parents || []).includes(EXCHANGE_FOLDER_ID)) {
    throw new Error("Exchange manifest identity/folder validation failed for " + manifest.name + ".");
  }
  const downloadUrl = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(manifest.id) + "?alt=media";
  const downloadResponse = await driveApi(downloadUrl, token);
  const bytes = Buffer.from(await downloadResponse.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (metadata.size && Number(metadata.size) !== bytes.length) {
    throw new Error("Exchange manifest size differs from Google Drive metadata for " + manifest.name + ".");
  }
  let data = null;
  if (manifest.format === "json") {
    try { data = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")); }
    catch { throw new Error("Exchange manifest contains invalid JSON: " + manifest.name + "."); }
  }
  return { name: manifest.name, id: manifest.id, bytes: bytes.length, sha256: sha256, valid: true, data: data };
}

async function readExchange(force = false) {
  if (!force && exchangeCache.data && exchangeCache.expiresAt > Date.now()) return exchangeCache.data;
  if (!force && exchangeCache.pending) return exchangeCache.pending;
  exchangeCache.pending = (async () => {
    const token = await getDriveAccessToken();
    const results = await Promise.all(MANIFESTS.map(function (item) { return fetchManifest(token, item); }));
    const parsed = {};
    for (const item of results) parsed[item.name] = item.data;
    const inventory = parsed["image_inventory.json"] || {};
    const images = mergeImageRecords(parsed);
    const data = {
      ok: results.length === MANIFESTS.length,
      folder_id: EXCHANGE_FOLDER_ID,
      folder_name: "TURATH_Image_Exchange",
      validated_files: results.length,
      expected_files: MANIFESTS.length,
      files: results.map(function (item) { return { name: item.name, drive_file_id: item.id, bytes: item.bytes, sha256: item.sha256, integrity: "ID + NAME + FOLDER VERIFIED" }; }),
      images: images,
      summary: {
        image_records: images.length,
        unique_drive_images: new Set(images.map(function (item) { return item.drive_file_id; }).filter(Boolean)).size,
        inventory_record_count: Array.isArray(inventory.records) ? inventory.records.length : images.length
      }
    };
    exchangeCache = { data: data, expiresAt: Date.now() + CACHE_MS, pending: null };
    return data;
  })();
  try { return await exchangeCache.pending; }
  finally { exchangeCache.pending = null; }
}

function normalizedObject(record) {
  const result = {};
  for (const key of Object.keys(record || {})) result[key.toLowerCase().replace(/[^a-z0-9]/g, "")] = record[key];
  return result;
}

function pick(record, names) {
  const values = normalizedObject(record);
  for (const name of names) {
    const value = values[name.toLowerCase().replace(/[^a-z0-9]/g, "")];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return "";
}

function collectObjects(root) {
  const rows = [];
  const seen = new WeakSet();
  function walk(value) {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const child of value) walk(child);
      return;
    }
    rows.push(value);
    for (const child of Object.values(value)) walk(child);
  }
  walk(root);
  return rows;
}

function collectObjectsWithProductContext(root) {
  const rows = [];
  const seen = new WeakSet();
  function walk(value, inheritedProductId) {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const child of value) walk(child, inheritedProductId);
      return;
    }
    const ownProductId = pick(value, ["product_id", "assigned_product_id", "matched_product_id", "target_product_id"]);
    const contextProductId = ownProductId || inheritedProductId || "";
    rows.push({ raw: value, productId: contextProductId });
    for (const [key, child] of Object.entries(value)) {
      const keyedProductId = /^TUR-[A-Z]{2,5}-\d{2,5}$/i.test(key) ? key : contextProductId;
      walk(child, keyedProductId);
    }
  }
  walk(root, "");
  return rows;
}
function mergeImageRecords(parsed) {
  const merged = new Map();
  const sources = [
    "image_inventory.json",
    "duplicate_groups.json",
    "similar_angles.json",
    "product_image_matches.json",
    "orientation_classification.json",
    "recommended_product_images.json",
    "review_status.json"
  ];
  for (const sourceName of sources) {
    const root = parsed[sourceName];
    for (const entry of collectObjectsWithProductContext(root)) {
      const raw = entry.raw;
      const imageId = String(pick(raw, ["image_record_id", "image_id", "record_id"]) || "");
      const driveId = String(pick(raw, ["drive_file_id", "file_id", "google_drive_id"]) || "");
      if (!imageId && !driveId) continue;
      const key = driveId || imageId;
      const existingKey = (driveId && merged.has(driveId)) ? driveId : (imageId && merged.has(imageId)) ? imageId : key;
      const current = merged.get(existingKey) || {
        image_record_id: imageId || "",
        drive_file_id: driveId || "",
        product_ids: [],
        original_filename: "",
        orientation: "",
        match_status: "",
        review_status: "PENDING"
      };
      const productId = pick(raw, ["product_id", "assigned_product_id", "matched_product_id", "target_product_id"]) || entry.productId;
      const manyProducts = Array.isArray(raw.product_ids) ? raw.product_ids : [];
      for (const candidate of [productId].concat(manyProducts)) {
        if (candidate && !current.product_ids.includes(String(candidate))) current.product_ids.push(String(candidate));
      }
      current.drive_file_id = current.drive_file_id || driveId;
      current.image_record_id = current.image_record_id || imageId;
      current.original_filename = current.original_filename || String(pick(raw, ["original_filename", "filename", "name"]) || "");
      current.orientation = current.orientation || String(pick(raw, ["orientation", "orientation_class", "aspect_ratio", "image_orientation"]) || "");
      current.match_status = current.match_status || String(pick(raw, ["match_status", "confidence_status"]) || "");
      current.review_status = String(pick(raw, ["review_status", "human_review_status"]) || current.review_status);
      const confidence = pick(raw, ["confidence_score", "match_score", "similarity_score"]);
      if (confidence !== "") current.confidence_score = Number(confidence);
      const width = pick(raw, ["width", "image_width"]);
      const height = pick(raw, ["height", "image_height"]);
      if (width !== "") current.width = Number(width);
      if (height !== "") current.height = Number(height);
      const exactGroup = pick(raw, ["exact_duplicate_group_id", "duplicate_group_id", "exact_group_id"]);
      const visualGroup = pick(raw, ["visual_duplicate_group_id", "perceptual_duplicate_group_id", "visual_group_id"]);
      const angleGroup = pick(raw, ["similar_angle_group_id", "angle_group_id", "similarity_group_id"]);
      if (exactGroup) current.exact_duplicate_group_id = String(exactGroup);
      if (visualGroup) current.visual_duplicate_group_id = String(visualGroup);
      if (angleGroup) current.similar_angle_group_id = String(angleGroup);
      if (pick(raw, ["duplicate_role", "image_role"])) current.duplicate_role = String(pick(raw, ["duplicate_role", "image_role"]));
      const exactHash = pick(raw, ["sha256", "sha_256", "content_sha256", "file_sha256"]);
      const perceptualHash = pick(raw, ["perceptual_hash", "phash", "p_hash", "dhash"]);
      if (exactHash) current.exact_hash = String(exactHash).toLowerCase();
      if (perceptualHash) current.perceptual_hash = String(perceptualHash).toLowerCase();
      if (existingKey !== key) merged.delete(existingKey);
      merged.set(key, current);
    }
  }

  function membersOf(group) {
    const found = [];
    for (const key of ["image_ids", "image_record_ids", "member_ids", "member_image_ids", "group_members", "file_ids", "images", "members", "files", "duplicate_images", "similar_images", "records", "items"]) {
      const value = group && group[key];
      if (!Array.isArray(value)) continue;
      for (const member of value) {
        const id = typeof member === "string" ? member : pick(member, ["drive_file_id", "file_id", "google_drive_id", "image_record_id", "image_id", "record_id", "id"]);
        if (id) found.push(String(id));
      }
    }
    return Array.from(new Set(found));
  }
  for (const [sourceName, field] of [["duplicate_groups.json", "exact_duplicate_group_id"], ["similar_angles.json", "similar_angle_group_id"]]) {
    const root = parsed[sourceName];
    for (const group of collectObjects(root)) {
      const ids = membersOf(group);
      if (ids.length < 2) continue;
      const groupId = String(pick(group, ["group_id", "duplicate_group_id", "similar_angle_group_id", "id"]) || sourceName + ":" + ids.slice().sort().join(":"));
      for (const id of ids) {
        const record = Array.from(merged.values()).find((item) => item.drive_file_id === id || item.image_record_id === id);
        if (record && !record[field]) record[field] = groupId;
      }
    }
  }
  const exactBuckets = new Map(), visualBuckets = new Map();
  for (const record of merged.values()) {
    if (record.exact_hash) {
      const key = record.exact_hash;
      if (!exactBuckets.has(key)) exactBuckets.set(key, []);
      exactBuckets.get(key).push(record);
    }
    if (record.perceptual_hash) {
      const key = record.perceptual_hash;
      if (!visualBuckets.has(key)) visualBuckets.set(key, []);
      visualBuckets.get(key).push(record);
    }
  }
  for (const [hash, records] of exactBuckets) if (records.length > 1) records.forEach((item) => { item.exact_duplicate_group_id = item.exact_duplicate_group_id || "sha256:" + hash; });
  for (const [hash, records] of visualBuckets) if (records.length > 1) records.forEach((item) => { item.visual_duplicate_group_id = item.visual_duplicate_group_id || "perceptual:" + hash; });
  const hashed = Array.from(merged.values()).filter((item) => item.perceptual_hash && /^(?:[a-f0-9]+|[01]+)$/i.test(item.perceptual_hash));
  const parent = hashed.map((_, index) => index);
  function rootOf(index) { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; }
  function join(a, b) { const ra = rootOf(a), rb = rootOf(b); if (ra !== rb) parent[rb] = ra; }
  function distance(a, b) {
    if (a.length !== b.length) return Infinity;
    let total = 0;
    for (let i = 0; i < a.length; i++) {
      const x = parseInt(a[i], /^[01]+$/.test(a) ? 2 : 16);
      const y = parseInt(b[i], /^[01]+$/.test(b) ? 2 : 16);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
      let bits = x ^ y;
      while (bits) { total += bits & 1; bits >>= 1; }
      if (total > 6) return total;
    }
    return total;
  }
  for (let i = 0; i < hashed.length; i++) {
    for (let j = i + 1; j < hashed.length; j++) {
      if (distance(hashed[i].perceptual_hash, hashed[j].perceptual_hash) <= 6) join(i, j);
    }
  }
  const clusters = new Map();
  hashed.forEach((item, index) => {
    const root = rootOf(index);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(item);
  });
  for (const [root, records] of clusters) if (records.length > 1) {
    const groupId = "phash-near:" + records.map((item) => item.drive_file_id).sort().join(":");
    records.forEach((item) => { item.visual_duplicate_group_id = item.visual_duplicate_group_id || groupId; });
  }
  return Array.from(merged.values()).filter(function (item) { return item.drive_file_id; });
}

function normalizeCatalog(document) {
  const products = [];
  const categories = document && document.categories && typeof document.categories === "object" ? document.categories : {};
  for (const [slug, category] of Object.entries(categories)) {
    const items = Array.isArray(category.items) ? category.items : [];
    for (const item of items) {
      if (!item || !item.id) continue;
      products.push({
        id: String(item.id),
        title_en: String(item.title || ""),
        title_ar: String(item.titleAr || ""),
        category: String(item.categoryTitle || category.title || slug),
        category_ar: String(item.categoryTitleAr || category.titleAr || ""),
        category_slug: slug,
        material: String(item.material || ""),
        record_type: item.videoUrl || slug === "action" ? "ACTION_VIDEO" : "PHYSICAL_PRODUCT"
      });
    }
  }
  return products.sort(function (a, b) { return a.id.localeCompare(b.id); });
}

async function readCatalog(force = false) {
  if (!force && catalogCache.data && catalogCache.expiresAt > Date.now()) return catalogCache.data;
  if (!force && catalogCache.pending) return catalogCache.pending;
  catalogCache.pending = (async () => {
    const response = await fetch(CATALOG_URL, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Website product catalog could not be read (HTTP " + response.status + ").");
    const document = await response.json();
    const products = normalizeCatalog(document);
    if (!products.length) throw new Error("Website catalog schema returned no product records.");
    const data = { products: products, total: products.length, source: "GitHub read-only catalog", ref: "geo-comprehensive-repair" };
    catalogCache = { data: data, expiresAt: Date.now() + CACHE_MS, pending: null };
    return data;
  })();
  try { return await catalogCache.pending; }
  finally { catalogCache.pending = null; }
}

async function listDriveImages(token, folderId) {
  const items = [];
  let pageToken = "";
  do {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", "'" + folderId + "' in parents and trashed=false");
    url.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,size,md5Checksum,createdTime,modifiedTime)");
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("supportsAllDrives", "true");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await driveApi(url, token);
    const result = await response.json();
    for (const file of (result.files || [])) {
      if (file.mimeType !== "application/vnd.google-apps.folder"
          && ((file.mimeType || "").startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name || ""))) items.push(file);
    }
    pageToken = result.nextPageToken || "";
  } while (pageToken);
  return items;
}


function validProductId(value) { return /^[A-Za-z0-9_-]{1,80}$/.test(String(value || "")); }
function validDriveId(value) { return /^[A-Za-z0-9_-]{10,}$/.test(String(value || "")); }
function cleanReviewState(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Review state must be a JSON object.");
  const list = (value, field) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 2000 || value.some((id) => !validDriveId(id))) throw new Error("Invalid " + field + " list.");
    return Array.from(new Set(value.map(String)));
  };
  const added = list(input.added, "added");
  const excluded = list(input.excluded, "excluded");
  const pairs = Array.isArray(input.pairs) ? input.pairs.slice(0, 1000).map((pair) => {
    if (!Array.isArray(pair) || pair.length < 2 || pair.length > 20 || pair.some((id) => !validDriveId(id))) throw new Error("Invalid image group.");
    return Array.from(new Set(pair.map(String)));
  }) : [];
  const decisions = {};
  if (input.decisions && typeof input.decisions === "object" && !Array.isArray(input.decisions)) {
    for (const [id, decision] of Object.entries(input.decisions).slice(0, 2000)) {
      if (!validDriveId(id) || !["approved", "later", "excluded"].includes(decision)) throw new Error("Invalid image decision.");
      decisions[id] = decision;
    }
  }
  const placements = {};
  for (const device of ["desktop", "tablet", "mobile"]) {
    const item = input.placements && input.placements[device] || {};
    if (item.main && !validDriveId(item.main)) throw new Error("Invalid " + device + " main image.");
    placements[device] = { main: item.main || "", thumbs: list(item.thumbs, device + " thumbnails") };
  }
  return { added, excluded, pairs, decisions, placements, updatedAt: new Date().toISOString() };
}
async function readRequestJson(req, limit = 150000) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Review state exceeds the 150 KB limit.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new Error("Request body must be valid JSON."); }
}

export async function handle(req, res) {
  const url = new URL(req.url || "/", "https://control-center.local");
  const pathname = url.pathname;
  const driveImageMatch = pathname.match(/^\/api\/drive-image\/([A-Za-z0-9_-]{10,})$/);
  const imageMatch = pathname.match(/^\/api\/image\/([A-Za-z0-9_-]{10,})$/);
  const signedImageAccess = Boolean(
    (driveImageMatch && validPreviewToken(driveImageMatch[1], url.searchParams.get("token"))) ||
    (imageMatch && validPreviewToken(imageMatch[1], url.searchParams.get("token")))
  );

  if (!signedImageAccess && !requireAuth(req, res)) return;
  const reviewPath = pathname === "/api/review-state";
  if (!reviewPath && req.method !== "GET") return json(res, 405, { ok: false, error: "This endpoint is read-only." });
  if (reviewPath && !["GET", "PUT"].includes(req.method)) return json(res, 405, { ok: false, error: "Only GET and PUT are supported for private review drafts." });

  if (reviewPath) {
    const productId = url.searchParams.get("product_id") || "";
    if (!validProductId(productId)) return json(res, 400, { ok: false, error: "A valid product_id is required." });
    try {
      const pathname = "turath-review-drafts/" + productId + ".json";
      if (req.method === "GET") {
        const blob = await getPrivateBlob(pathname, { access: "private" });
        if (!blob) return json(res, 200, { ok: true, exists: false, product_id: productId, state: null });
        const raw = await new Response(blob.stream).text();
        const saved = JSON.parse(raw);
        return json(res, 200, { ok: true, exists: true, product_id: productId, state: saved });
      }
      const catalog = await readCatalog();
      if (!catalog.products.some((product) => product.id === productId)) return json(res, 404, { ok: false, error: "Product is not in the current TURATH catalog." });
      const input = await readRequestJson(req);
      const state = cleanReviewState(input);
      await putPrivateBlob(pathname, JSON.stringify(state), {
        access: "private", addRandomSuffix: false, allowOverwrite: true,
        contentType: "application/json; charset=utf-8", cacheControlMaxAge: 60
      });
      return json(res, 200, { ok: true, saved: true, product_id: productId, updatedAt: state.updatedAt });
    } catch (error) {
      console.error("[review-state]", error && error.message ? error.message : "unknown error");
      return json(res, 500, { ok: false, error: error && error.message ? error.message : "Private review storage failed." });
    }
  }

  if (pathname === "/api/status") {
    let serviceAccountConfigured = false;
    try { getServiceAccount(); serviceAccountConfigured = true; } catch {}
    return json(res, 200, {
      ok: true,
      mode: "HOSTED_READ_ONLY",
      service_account_configured: serviceAccountConfigured,
      folder_ids: { products: PRODUCT_FOLDER_ID, exchange: EXCHANGE_FOLDER_ID },
      writes_enabled: false,
      publishing_enabled: false
    });
  }

  if (pathname === "/api/diagnostics") {
    let stage = "service_account_json";
    try {
      const account = getServiceAccount();
      stage = "google_token";
      const token = await getDriveAccessToken();
      stage = "drive_folder_permissions";
      async function checkFolder(id, expectedName) {
        const endpoint = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id));
        endpoint.searchParams.set("fields", "id,name,mimeType,trashed");
        const response = await driveApi(endpoint, token);
        const folder = await response.json();
        const ok = folder.id === id && folder.name === expectedName && folder.mimeType === "application/vnd.google-apps.folder" && !folder.trashed;
        return { ok, name: folder.name || "", expected_name_matches: folder.name === expectedName, folder_type: folder.mimeType || "", id_matches: folder.id === id };
      }
      const folders = await Promise.all([
        checkFolder(PRODUCT_FOLDER_ID, PRODUCT_FOLDER_NAME),
        checkFolder(EXCHANGE_FOLDER_ID, "TURATH_Image_Exchange")
      ]);
      if (folders.some(function (folder) { return !folder.ok; })) {
        return json(res, 403, {
          ok: false,
          stage: "drive_folder_permissions",
          error: "Google authenticated successfully, but one or both shared folders are unavailable or their folder names do not match.",
          service_account: account.client_email,
          folders: { products: folders[0], exchange: folders[1] }
        });
      }
      stage = "exchange_manifest_metadata";
      const manifestChecks = await Promise.all(MANIFESTS.map(async function (manifest) {
        const endpoint = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(manifest.id));
        endpoint.searchParams.set("fields", "id,name,mimeType,parents,trashed");
        const response = await driveApi(endpoint, token);
        const metadata = await response.json();
        return {
          name: manifest.name,
          ok: metadata.id === manifest.id && metadata.name === manifest.name && (metadata.parents || []).includes(EXCHANGE_FOLDER_ID) && !metadata.trashed,
          in_exchange_folder: (metadata.parents || []).includes(EXCHANGE_FOLDER_ID),
          name_matches: metadata.name === manifest.name
        };
      }));
      const missing = manifestChecks.filter(function (item) { return !item.ok; });
      let privateReviewStorage = { ok: false, round_trip: "not_tested" };
      if (!missing.length) {
        stage = "private_review_storage";
        const testPath = "turath-review-drafts/.health-" + randomUUID() + ".json";
        const testPayload = JSON.stringify({ ok: true, checked_at: new Date().toISOString() });
        await putPrivateBlob(testPath, testPayload, {
          access: "private", addRandomSuffix: false, allowOverwrite: true,
          contentType: "application/json", cacheControlMaxAge: 60
        });
        const stored = await getPrivateBlob(testPath, { access: "private" });
        if (!stored) throw new Error("Private review storage write succeeded but the test file could not be read back.");
        const storedText = await new Response(stored.stream).text();
        if (storedText !== testPayload) throw new Error("Private review storage read-back did not match the saved test data.");
        await deletePrivateBlob(testPath);
        privateReviewStorage = { ok: true, access: "private", round_trip: "verified", test_file_deleted: true };
      }
      return json(res, missing.length ? 409 : 200, {
        ok: missing.length === 0,
        stage: "complete",
        service_account: account.client_email,
        token: "OK",
        folders: { products: folders[0], exchange: folders[1] },
        manifests: { total: manifestChecks.length, passed: manifestChecks.length - missing.length, failed: missing.length, files: manifestChecks },
        private_review_storage: privateReviewStorage,
        mode: "PRIVATE_REVIEW_DRAFTS",
        writes_enabled: false
      });
    } catch (error) {
      return json(res, 502, {
        ok: false,
        stage: stage,
        error: error && typeof error.message === "string" ? error.message : "The connection test failed. Check the Vercel function logs.",
        writes_enabled: false
      });
    }
  }

  if (pathname === "/api/bootstrap") {
    const force = url.searchParams.get("refresh") === "1";
    const results = await Promise.allSettled([readCatalog(force), readExchange(force)]);
    const catalog = results[0].status === "fulfilled" ? results[0].value : null;
    const exchange = results[1].status === "fulfilled" ? results[1].value : null;
    return json(res, catalog || exchange ? 200 : 503, {
      ok: Boolean(catalog && exchange),
      products: catalog ? catalog.products : [],
      images: exchange ? exchange.images.map(function (item) {
        return item.drive_file_id ? { ...item, preview_token: previewToken(item.drive_file_id, Math.floor(Date.now() / 1000) + 15 * 60) } : item;
      }) : [],
      summary: {
        products: catalog ? catalog.total : 0,
        images: exchange ? exchange.summary.image_records : 0,
        validated_exchange_files: exchange ? exchange.validated_files : 0
      },
      sources: {
        website_catalog: catalog ? { ok: true, source: catalog.source, ref: catalog.ref, count: catalog.total } : { ok: false, error: results[0].reason && results[0].reason.message || "Catalog unavailable" },
        image_exchange: exchange ? { ok: true, folder: exchange.folder_name, validated_files: exchange.validated_files, expected_files: exchange.expected_files, summary: exchange.summary } : { ok: false, error: results[1].reason && results[1].reason.message || "Exchange unavailable" }
      },
      exchange_files: exchange ? exchange.files : [],
      human_review: { loaded: false, note: "Human Review snapshot is intentionally not imported into the public repository. It remains separate from AI matches." },
      editing_enabled: false,
      approval_enabled: false,
      publishing_enabled: false,
      mode: "HOSTED_READ_ONLY"
    });
  }

  if (pathname === "/api/drive-scan") {
    try {
      const token = await getDriveAccessToken();
      const files = await listDriveImages(token, PRODUCT_FOLDER_ID);
      return json(res, 200, {
        ok: true,
        folder_id: PRODUCT_FOLDER_ID,
        folder_name: PRODUCT_FOLDER_NAME,
        total_images: files.length,
        files: files.map(function (item) {
          const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
          return { id: item.id, name: item.name, mimeType: item.mimeType, size: Number(item.size || 0), modifiedTime: item.modifiedTime || "", preview_token: previewToken(item.id, expiresAt) };
        }),
        originals_modified: false
      });
    } catch (error) {
      return json(res, 502, { ok: false, error: error.message || "Drive scan failed.", originals_modified: false });
    }
  }

  if (driveImageMatch) {
    const fileId = driveImageMatch[1];
    try {
      const token = await getDriveAccessToken();
      const metadataUrl = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId));
      metadataUrl.searchParams.set("fields", "id,name,mimeType,parents,size");
      metadataUrl.searchParams.set("supportsAllDrives", "true");
      const metadataResponse = await driveApi(metadataUrl, token);
      const metadata = await metadataResponse.json();
      if (metadata.id !== fileId || !(metadata.parents || []).includes(PRODUCT_FOLDER_ID)
          || !String(metadata.mimeType || "").startsWith("image/")) {
        return json(res, 404, { ok: false, error: "This image is not an image file directly inside the approved Turath products folder." });
      }
      if (Number(metadata.size || 0) > 15 * 1024 * 1024) return json(res, 413, { ok: false, error: "Image exceeds the 15 MB preview limit." });
      const mediaUrl = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId));
      mediaUrl.searchParams.set("alt", "media");
      mediaUrl.searchParams.set("supportsAllDrives", "true");
      const mediaResponse = await driveApi(mediaUrl, token);
      const bytes = Buffer.from(await mediaResponse.arrayBuffer());
      if (bytes.length > 15 * 1024 * 1024) return json(res, 413, { ok: false, error: "Image exceeds the 15 MB preview limit." });
      res.writeHead(200, {
        "Content-Type": metadata.mimeType,
        "Content-Length": bytes.length,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
      });
      return res.end(bytes);
    } catch (error) {
      console.error("[drive-image-preview] failed", {
        file_id: fileId,
        message: error && typeof error.message === "string" ? error.message : "Unknown Drive image preview error"
      });
      return json(res, 502, { ok: false, error: error.message || "Drive image preview failed." });
    }
  }

  if (imageMatch) {
    const fileId = imageMatch[1];
    try {
      const exchange = await readExchange();
      const allowed = exchange.images.some(function (image) { return image.drive_file_id === fileId; });
      if (!allowed) return json(res, 404, { ok: false, error: "This image is not in the validated Exchange inventory." });
      const token = await getDriveAccessToken();
      const mediaUrl = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId));
      mediaUrl.searchParams.set("alt", "media");
      mediaUrl.searchParams.set("supportsAllDrives", "true");
      const response = await driveApi(mediaUrl, token);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 15 * 1024 * 1024) return json(res, 413, { ok: false, error: "Image exceeds the 15 MB preview limit." });
      const metadataUrl = new URL("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId));
      metadataUrl.searchParams.set("fields", "mimeType");
      metadataUrl.searchParams.set("supportsAllDrives", "true");
      const metadata = await (await driveApi(metadataUrl, token)).json();
      res.writeHead(200, {
        "Content-Type": metadata.mimeType || "application/octet-stream",
        "Content-Length": bytes.length,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
      });
      return res.end(bytes);
    } catch (error) {
      console.error("[exchange-image-preview] failed", {
        file_id: fileId,
        message: error && typeof error.message === "string" ? error.message : "Unknown Exchange image preview error"
      });
      return json(res, 502, { ok: false, error: error.message || "Image preview failed." });
    }
  }

  return json(res, 404, { ok: false, error: "Not found." });
}

