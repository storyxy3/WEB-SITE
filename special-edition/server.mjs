import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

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
  return db;
}

function loadCatalog(repoRoot) {
  const products = JSON.parse(readFileSync(join(repoRoot, "data/products.json"), "utf8"));
  const meta = JSON.parse(readFileSync(join(repoRoot, "data/meta.json"), "utf8"));
  const counts = new Map();
  for (const product of products) counts.set(product.category, (counts.get(product.category) || 0) + 1);
  const names = meta.categoryList.filter((name) => counts.has(name));
  for (const name of counts.keys()) if (!names.includes(name)) names.push(name);
  return { names, counts, productCount: products.length };
}

function syncCategories(db, catalog) {
  const existing = new Set(db.prepare("SELECT name FROM category_settings").all().map((row) => row.name));
  let next = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS value FROM category_settings").get().value) + 1;
  const insert = db.prepare(`
    INSERT INTO category_settings (name, sort_order, visible, updated_at)
    VALUES (?, ?, 1, ?)
  `);
  for (const [index, name] of catalog.names.entries()) {
    if (!existing.has(name)) insert.run(name, existing.size ? next++ : index, now());
  }
}

function listCategories(db, catalog) {
  const defaults = new Map(catalog.names.map((name, index) => [name, index]));
  return db.prepare(`
      SELECT name, sort_order AS sortOrder, visible, updated_at AS updatedAt
      FROM category_settings
      ORDER BY sort_order, name
    `).all()
    .filter((row) => defaults.has(row.name))
    .map((row) => ({
      ...row,
      visible: Boolean(row.visible),
      defaultOrder: defaults.get(row.name),
      productCount: catalog.counts.get(row.name) || 0,
    }));
}

function validateCategoryOrder(body, catalog) {
  if (!Array.isArray(body?.categories) || body.categories.length !== catalog.names.length)
    throw new HttpError(400, `categories must contain all ${catalog.names.length} current categories`);
  const allowed = new Set(catalog.names);
  const seen = new Set();
  return body.categories.map((entry) => {
    if (!entry || typeof entry.name !== "string" || !allowed.has(entry.name) || seen.has(entry.name))
      throw new HttpError(400, "categories contain an unknown or duplicate name");
    seen.add(entry.name);
    return { name: entry.name, visible: entry.visible !== false };
  });
}

function saveCategoryOrder(db, entries) {
  const update = db.prepare(`
    UPDATE category_settings
    SET sort_order = ?, visible = ?, updated_at = ?
    WHERE name = ?
  `);
  db.exec("BEGIN");
  try {
    const timestamp = now();
    entries.forEach((entry, index) => update.run(index, entry.visible ? 1 : 0, timestamp, entry.name));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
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
        return sendJson(res, 200, { ok: true, productCount: catalog.productCount, categoryCount: catalog.names.length });
      }
      if (url.pathname === "/api/categories" && method === "GET") {
        return sendJson(res, 200, { categories: listCategories(db, catalog) });
      }
      if (url.pathname === "/api/categories" && method === "PUT") {
        const entries = validateCategoryOrder(await readJson(req), catalog);
        saveCategoryOrder(db, entries);
        return sendJson(res, 200, { categories: listCategories(db, catalog) });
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
      if (url.pathname === "/data/meta.json" || url.pathname === "/data/products.json") {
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

