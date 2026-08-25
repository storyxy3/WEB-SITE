import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = resolve(here, "..");
const defaultResourceRoot = resolve(defaultRepoRoot, "../cp-catalog-resources");
const defaultDbPath = join(here, "data/admin.db");

const REVIEW_MODULES = new Set(["architecture", "database", "api", "ui", "data"]);
const REVIEW_SEVERITIES = new Set(["info", "low", "medium", "high"]);
const REVIEW_STATUSES = new Set(["open", "resolved", "accepted"]);

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function now() {
  return new Date().toISOString();
}

function openDatabase(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(readFileSync(join(here, "schema.sql"), "utf8"));
  const columns = new Set(db.prepare("PRAGMA table_info(category_settings)").all().map((row) => row.name));
  if (!columns.has("label")) db.exec("ALTER TABLE category_settings ADD COLUMN label TEXT");
  if (!columns.has("source_name")) db.exec("ALTER TABLE category_settings ADD COLUMN source_name TEXT");
  if (!columns.has("parent_name")) db.exec("ALTER TABLE category_settings ADD COLUMN parent_name TEXT REFERENCES category_settings(name) ON DELETE RESTRICT");
  db.exec("UPDATE category_settings SET label = name WHERE label IS NULL OR trim(label) = ''");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_category_settings_source ON category_settings(source_name) WHERE source_name IS NOT NULL");
  return db;
}

function loadCatalog(repoRoot) {
  const products = JSON.parse(readFileSync(join(repoRoot, "data/products.json"), "utf8"));
  const meta = JSON.parse(readFileSync(join(repoRoot, "data/meta.json"), "utf8"));
  const counts = new Map();
  for (const product of products) counts.set(product.category, (counts.get(product.category) || 0) + 1);
  const names = meta.categoryList.filter((name) => counts.has(name));
  for (const name of counts.keys()) if (!names.includes(name)) names.push(name);
  return { names, products, byCode: new Map(products.map((product) => [product.code, product])), productCount: products.length };
}

function syncCategories(db, catalog) {
  const rows = db.prepare("SELECT name, source_name FROM category_settings").all();
  const byId = new Map(rows.map((row) => [row.name, row]));
  const bySource = new Map(rows.filter((row) => row.source_name).map((row) => [row.source_name, row]));
  let next = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS value FROM category_settings").get().value) + 1;
  const insert = db.prepare(`
    INSERT INTO category_settings (name, label, source_name, parent_name, sort_order, visible, updated_at)
    VALUES (?, ?, ?, NULL, ?, 1, ?)
  `);
  const markSource = db.prepare("UPDATE category_settings SET source_name = ? WHERE name = ?");
  for (const [index, name] of catalog.names.entries()) {
    if (bySource.has(name)) continue;
    if (byId.has(name)) markSource.run(name, name);
    else insert.run(name, name, name, rows.length ? next++ : index, now());
  }
}

function readOverrides(db) {
  return new Map(db.prepare("SELECT product_code, category_name FROM product_category_overrides").all()
    .map((row) => [row.product_code, row.category_name]));
}

function normalizeSearch(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase();
}

function categoryState(db, catalog) {
  const rows = db.prepare(`
    SELECT name AS id, label, source_name AS sourceName, parent_name AS parentId,
           sort_order AS sortOrder, visible, updated_at AS updatedAt
    FROM category_settings
  `).all();
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const children = new Map();
  for (const row of rows) {
    const parentId = row.parentId && rowsById.has(row.parentId) ? row.parentId : null;
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(row);
  }
  for (const group of children.values()) {
    group.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, "zh-CN"));
  }

  const categories = [];
  const byId = new Map();
  const seen = new Set();
  const walk = (row, depth, parentPath) => {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    const path = parentPath ? `${parentPath} / ${row.label}` : row.label;
    const item = {
      ...row,
      name: path,
      path,
      depth,
      visible: Boolean(row.visible),
      custom: !row.sourceName,
      productCount: 0,
    };
    categories.push(item);
    byId.set(item.id, item);
    for (const child of children.get(row.id) || []) walk(child, depth + 1, path);
  };
  for (const root of children.get(null) || []) walk(root, 0, "");
  for (const row of rows) if (!seen.has(row.id)) walk(row, 0, "");

  const sourceIds = new Map(categories.filter((item) => item.sourceName)
    .map((item) => [item.sourceName, item.id]));
  const overrides = readOverrides(db);
  for (const product of catalog.products) {
    const id = overrides.get(product.code) || sourceIds.get(product.category);
    const category = byId.get(id);
    if (category) category.productCount++;
  }
  return { categories, byId, sourceIds, overrides };
}

function listCategories(db, catalog) {
  return categoryState(db, catalog).categories;
}

function effectiveProducts(db, catalog) {
  const categories = categoryState(db, catalog);
  return catalog.products.map((product) => {
    const id = categories.overrides.get(product.code) || categories.sourceIds.get(product.category);
    const category = categories.byId.get(id);
    return category && category.path !== product.category ? { ...product, category: category.path } : product;
  });
}

function listProductModules(db, catalog, url) {
  const query = normalizeSearch(url.searchParams.get("q"));
  const categoryId = url.searchParams.get("category") || "";
  const source = url.searchParams.get("source") || "";
  const manualOnly = url.searchParams.get("manual") === "1";
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const limit = Math.min(96, Math.max(12, Number.parseInt(url.searchParams.get("limit") || "48", 10) || 48));
  const categories = categoryState(db, catalog);
  if (categoryId && !categories.byId.has(categoryId)) throw new HttpError(400, "unknown category");
  if (source && !["cp", "sp", "an"].includes(source)) throw new HttpError(400, "unknown source");

  const products = catalog.products.filter((product) => {
    const effectiveId = categories.overrides.get(product.code) || categories.sourceIds.get(product.category);
    const path = categories.byId.get(effectiveId)?.path || "";
    return (!query || normalizeSearch(`${product.title} ${product.code} ${product.searchText || ""} ${path}`).includes(query)) &&
      (!categoryId || effectiveId === categoryId) &&
      (!source || product.source === source) &&
      (!manualOnly || categories.overrides.has(product.code));
  });
  const total = products.length;
  const start = (page - 1) * limit;
  const items = products.slice(start, start + limit).map((product) => {
    const originalCategoryId = categories.sourceIds.get(product.category);
    const effectiveId = categories.overrides.get(product.code) || originalCategoryId;
    const effectiveCategory = categories.byId.get(effectiveId);
    const originalCategory = categories.byId.get(originalCategoryId);
    const thumb = product.images?.[0]?.thumb || "";
    return {
      code: product.code,
      title: product.title,
      source: product.source,
      categoryId: effectiveId,
      category: effectiveCategory?.path || product.category,
      originalCategoryId,
      originalCategory: product.category,
      originalCategoryPath: originalCategory?.path || product.category,
      overridden: categories.overrides.has(product.code),
      thumbUrl: thumb ? `/cp-catalog-resources/${thumb.replace(/^\/+/, "")}` : "",
    };
  });
  const overrideCount = [...categories.overrides.keys()].filter((code) => catalog.byCode.has(code)).length;
  return { products: items, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)), overrideCount };
}

function saveProductCategory(db, catalog, code, categoryId) {
  const product = catalog.byCode.get(code);
  if (!product) throw new HttpError(404, "product not found");
  const categories = categoryState(db, catalog);
  const originalCategoryId = categories.sourceIds.get(product.category);
  if (categoryId !== null && (typeof categoryId !== "string" || !categories.byId.has(categoryId)))
    throw new HttpError(400, "unknown category");
  if (categoryId === null || categoryId === originalCategoryId) {
    db.prepare("DELETE FROM product_category_overrides WHERE product_code = ?").run(code);
    categoryId = originalCategoryId;
  } else {
    db.prepare(`
      INSERT INTO product_category_overrides (product_code, category_name, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(product_code) DO UPDATE SET category_name = excluded.category_name, updated_at = excluded.updated_at
    `).run(code, categoryId, now());
  }
  const category = categories.byId.get(categoryId);
  return {
    code,
    categoryId,
    category: category.path,
    originalCategoryId,
    originalCategory: product.category,
    originalCategoryPath: categories.byId.get(originalCategoryId)?.path || product.category,
    overridden: categoryId !== originalCategoryId,
  };
}

function categoryLabel(value) {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label || label.length > 80) throw new HttpError(400, "label must be 1-80 characters");
  return label;
}

function validateCategoryLayout(db, body) {
  const current = db.prepare("SELECT name AS id FROM category_settings").all();
  if (!Array.isArray(body?.categories) || body.categories.length !== current.length)
    throw new HttpError(400, `categories must contain all ${current.length} current categories`);
  const allowed = new Set(current.map((row) => row.id));
  const seen = new Set();
  const entries = body.categories.map((entry) => {
    if (!entry || typeof entry.id !== "string" || !allowed.has(entry.id) || seen.has(entry.id))
      throw new HttpError(400, "categories contain an unknown or duplicate id");
    seen.add(entry.id);
    const parentId = entry.parentId || null;
    if (parentId && (!allowed.has(parentId) || parentId === entry.id)) throw new HttpError(400, "invalid parent category");
    return { id: entry.id, label: categoryLabel(entry.label), parentId, visible: entry.visible !== false };
  });
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const siblingLabels = new Set();
  for (const entry of entries) {
    const siblingKey = `${entry.parentId || ""}\0${normalizeSearch(entry.label)}`;
    if (siblingLabels.has(siblingKey)) throw new HttpError(400, "sibling category labels must be unique");
    siblingLabels.add(siblingKey);
    const ancestors = new Set([entry.id]);
    let parentId = entry.parentId;
    while (parentId) {
      if (ancestors.has(parentId)) throw new HttpError(400, "category tree contains a cycle");
      ancestors.add(parentId);
      parentId = byId.get(parentId)?.parentId || null;
    }
  }
  return entries;
}

function saveCategoryLayout(db, entries) {
  const update = db.prepare(`
    UPDATE category_settings
    SET label = ?, parent_name = ?, sort_order = ?, visible = ?, updated_at = ?
    WHERE name = ?
  `);
  db.exec("BEGIN");
  try {
    const timestamp = now();
    entries.forEach((entry, index) => update.run(
      entry.label, entry.parentId, index, entry.visible ? 1 : 0, timestamp, entry.id
    ));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function createCategory(db, body) {
  const label = categoryLabel(body?.label);
  const parentId = body?.parentId || null;
  if (parentId && !db.prepare("SELECT 1 FROM category_settings WHERE name = ?").get(parentId))
    throw new HttpError(400, "unknown parent category");
  const duplicate = db.prepare(`
    SELECT label FROM category_settings
    WHERE COALESCE(parent_name, '') = COALESCE(?, '')
  `).all(parentId).some((row) => normalizeSearch(row.label) === normalizeSearch(label));
  if (duplicate) throw new HttpError(409, "a category with this label already exists under that parent");
  const id = `custom:${randomUUID()}`;
  const sortOrder = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM category_settings").get().value);
  db.prepare(`
    INSERT INTO category_settings (name, label, source_name, parent_name, sort_order, visible, updated_at)
    VALUES (?, ?, NULL, ?, ?, 1, ?)
  `).run(id, label, parentId, sortOrder, now());
  return id;
}

function deleteCategory(db, id) {
  const category = db.prepare("SELECT source_name AS sourceName FROM category_settings WHERE name = ?").get(id);
  if (!category) throw new HttpError(404, "category not found");
  if (category.sourceName) throw new HttpError(409, "original categories cannot be deleted");
  if (db.prepare("SELECT 1 FROM category_settings WHERE parent_name = ? LIMIT 1").get(id))
    throw new HttpError(409, "move or delete child categories first");
  if (db.prepare("SELECT 1 FROM product_category_overrides WHERE category_name = ? LIMIT 1").get(id))
    throw new HttpError(409, "restore or move classified products first");
  db.prepare("DELETE FROM category_settings WHERE name = ?").run(id);
}

function validateReview(body) {
  const text = (key, max, required = true) => {
    const value = typeof body?.[key] === "string" ? body[key].trim() : "";
    if ((required && !value) || value.length > max)
      throw new HttpError(400, `${key} must be ${required ? "1-" : "0-"}${max} characters`);
    return value;
  };
  const module = text("module", 20);
  const severity = text("severity", 10);
  const status = body?.status ? text("status", 10) : "open";
  if (!REVIEW_MODULES.has(module)) throw new HttpError(400, "invalid review module");
  if (!REVIEW_SEVERITIES.has(severity)) throw new HttpError(400, "invalid review severity");
  if (!REVIEW_STATUSES.has(status)) throw new HttpError(400, "invalid review status");
  return {
    title: text("title", 120), module, severity, status,
    finding: text("finding", 2000),
    recommendation: text("recommendation", 2000, false),
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolveBody, reject) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new HttpError(413, "request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolveBody(raw ? JSON.parse(raw) : {}); }
      catch { reject(new HttpError(400, "invalid JSON")); }
    });
    req.on("error", reject);
  });
}

function safePath(root, relativePath) {
  let decoded;
  try { decoded = decodeURIComponent(relativePath); }
  catch { return null; }
  const target = resolve(root, decoded.replace(/^\/+/, ""));
  return target === root || target.startsWith(root + sep) ? target : null;
}

function sendFile(res, root, relativePath) {
  let target = safePath(root, relativePath);
  if (!target || !existsSync(target)) return false;
  if (statSync(target).isDirectory()) target = join(target, "index.html");
  if (!existsSync(target) || !statSync(target).isFile()) return false;
  const type = MIME[extname(target).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "content-type": type,
    "content-length": statSync(target).size,
    "cache-control": type.startsWith("image/") ? "public, max-age=86400" : "no-cache",
  });
  createReadStream(target).pipe(res);
  return true;
}

function listReviews(db) {
  return db.prepare(`
    SELECT id, title, module, severity, status, finding, recommendation,
           created_at AS createdAt, updated_at AS updatedAt
    FROM review_reports
    ORDER BY updated_at DESC, id DESC
  `).all();
}

export function createCatalogServer({
  repoRoot = defaultRepoRoot,
  resourceRoot = defaultResourceRoot,
  dbPath = defaultDbPath,
} = {}) {
  const catalog = loadCatalog(repoRoot);
  const db = openDatabase(dbPath);
  syncCategories(db, catalog);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const method = req.method || "GET";
    try {
      if (url.pathname === "/api/health" && method === "GET") {
        const categories = categoryState(db, catalog);
        return sendJson(res, 200, {
          ok: true,
          productCount: catalog.productCount,
          categoryCount: categories.categories.length,
          overrideCount: [...categories.overrides.keys()].filter((code) => catalog.byCode.has(code)).length,
        });
      }
      if (url.pathname === "/api/categories" && method === "GET") {
        return sendJson(res, 200, { categories: listCategories(db, catalog) });
      }
      if (url.pathname === "/api/categories" && method === "POST") {
        const id = createCategory(db, await readJson(req));
        return sendJson(res, 201, { id, categories: listCategories(db, catalog) });
      }
      if (url.pathname === "/api/categories" && method === "PUT") {
        const entries = validateCategoryLayout(db, await readJson(req));
        saveCategoryLayout(db, entries);
        return sendJson(res, 200, { categories: listCategories(db, catalog) });
      }
      const categoryMatch = url.pathname.match(/^\/api\/categories\/([^/]+)$/);
      if (categoryMatch && method === "DELETE") {
        let id;
        try { id = decodeURIComponent(categoryMatch[1]); }
        catch { throw new HttpError(400, "invalid category id"); }
        deleteCategory(db, id);
        return sendJson(res, 200, { categories: listCategories(db, catalog) });
      }
      if (url.pathname === "/api/products" && method === "GET") {
        return sendJson(res, 200, listProductModules(db, catalog, url));
      }
      const productCategoryMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/category$/);
      if (productCategoryMatch && method === "PATCH") {
        let code;
        try { code = decodeURIComponent(productCategoryMatch[1]); }
        catch { throw new HttpError(400, "invalid product code"); }
        const body = await readJson(req);
        const categoryId = Object.hasOwn(body, "categoryId") ? body.categoryId : body.category;
        return sendJson(res, 200, { product: saveProductCategory(db, catalog, code, categoryId) });
      }
      if (url.pathname === "/api/reviews" && method === "GET") {
        return sendJson(res, 200, { reviews: listReviews(db) });
      }
      if (url.pathname === "/api/reviews" && method === "POST") {
        const review = validateReview(await readJson(req));
        const timestamp = now();
        const result = db.prepare(`
          INSERT INTO review_reports
            (title, module, severity, status, finding, recommendation, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(review.title, review.module, review.severity, review.status,
          review.finding, review.recommendation, timestamp, timestamp);
        const created = db.prepare("SELECT * FROM review_reports WHERE id = ?").get(result.lastInsertRowid);
        return sendJson(res, 201, { review: created });
      }
      const reviewMatch = url.pathname.match(/^\/api\/reviews\/(\d+)$/);
      if (reviewMatch && method === "PATCH") {
        const body = await readJson(req);
        if (!REVIEW_STATUSES.has(body.status)) throw new HttpError(400, "invalid review status");
        const result = db.prepare("UPDATE review_reports SET status = ?, updated_at = ? WHERE id = ?")
          .run(body.status, now(), Number(reviewMatch[1]));
        if (!result.changes) throw new HttpError(404, "review not found");
        return sendJson(res, 200, { ok: true });
      }
      if (reviewMatch && method === "DELETE") {
        const result = db.prepare("DELETE FROM review_reports WHERE id = ?").run(Number(reviewMatch[1]));
        if (!result.changes) throw new HttpError(404, "review not found");
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname === "/api/spec" && method === "GET") {
        return sendJson(res, 200, { markdown: readFileSync(join(here, "SPEC.md"), "utf8") });
      }

      if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "method not allowed");
      if (url.pathname === "/admin") {
        res.writeHead(302, { location: "/admin/" });
        return res.end();
      }
      if (url.pathname.startsWith("/admin/") && sendFile(res, join(here, "public"), url.pathname.slice(7))) return;
      if (url.pathname.startsWith("/cp-catalog-resources/") &&
          sendFile(res, resourceRoot, url.pathname.slice("/cp-catalog-resources/".length))) return;
      if (url.pathname === "/" || url.pathname === "/index.html") {
        if (sendFile(res, repoRoot, "index.html")) return;
      }
      if (url.pathname.startsWith("/assets/") && sendFile(res, join(repoRoot, "assets"), url.pathname.slice(8))) return;
      if (url.pathname === "/data/products.json") {
        return sendJson(res, 200, effectiveProducts(db, catalog));
      }
      if (url.pathname === "/data/meta.json") {
        if (sendFile(res, repoRoot, url.pathname.slice(1))) return;
      }
      throw new HttpError(404, "not found");
    } catch (error) {
      if (!res.headersSent) sendJson(res, error.status || 500, { error: error.message || "internal error" });
      else res.destroy();
    }
  });

  server.on("close", () => db.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portFlag = process.argv.indexOf("--port");
  const port = portFlag >= 0 ? Number(process.argv[portFlag + 1]) : 8780;
  const server = createCatalogServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`特供版: http://127.0.0.1:${port}/`);
    console.log(`管理后台: http://127.0.0.1:${port}/admin/`);
  });
}
