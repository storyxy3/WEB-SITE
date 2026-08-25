import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createCatalogServer } from "./server.mjs";

test("特供版多级分类、商品分类与审查报告 API", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "cp-catalog-special-"));
  const server = createCatalogServer({ dbPath: join(temp, "test.db") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(temp, { recursive: true, force: true });
  });

  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  assert.deepEqual(health, { ok: true, productCount: 1574, categoryCount: 47, overrideCount: 0 });

  const initial = await fetch(`${base}/api/categories`).then((response) => response.json());
  assert.equal(initial.categories.length, 47);
  assert.equal(initial.categories.every((item) => item.id && item.label && item.sourceName), true);
  const productPage = await fetch(`${base}/api/products?limit=12`).then((response) => response.json());
  assert.equal(productPage.total, 1574);
  assert.equal(productPage.products.length, 12);
  const product = productPage.products[0];

  const rootResponse = await fetch(`${base}/api/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ label: "服饰" }),
  });
  assert.equal(rootResponse.status, 201);
  const rootResult = await rootResponse.json();
  const rootId = rootResult.id;
  const childResponse = await fetch(`${base}/api/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ label: "T恤", parentId: rootId }),
  });
  assert.equal(childResponse.status, 201);
  const childResult = await childResponse.json();
  const childId = childResult.id;
  assert.equal(childResult.categories.find((item) => item.id === childId).path, "服饰 / T恤");
  assert.equal((await fetch(`${base}/api/health`).then((response) => response.json())).categoryCount, 49);

  const originalCategory = childResult.categories.find((item) => item.sourceName === product.originalCategory);
  const localizedEntries = childResult.categories.map(({ id, label, parentId, visible }) => ({
    id,
    label: id === originalCategory.id ? "徽章" : label,
    parentId: id === originalCategory.id ? rootId : parentId,
    visible,
  }));
  const localizedResponse = await fetch(`${base}/api/categories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categories: localizedEntries }),
  });
  assert.equal(localizedResponse.status, 200);
  const localized = await localizedResponse.json();
  assert.equal(localized.categories.find((item) => item.id === originalCategory.id).path, "服饰 / 徽章");

  const cycleEntries = localized.categories.map(({ id, label, parentId, visible }) => ({
    id, label, visible, parentId: id === rootId ? childId : parentId,
  }));
  assert.equal((await fetch(`${base}/api/categories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categories: cycleEntries }),
  })).status, 400);
  assert.equal((await fetch(`${base}/api/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ label: "T恤", parentId: rootId }),
  })).status, 409);

  const classifyResponse = await fetch(`${base}/api/products/${encodeURIComponent(product.code)}/category`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categoryId: childId }),
  });
  assert.equal(classifyResponse.status, 200);
  assert.equal((await classifyResponse.json()).product.overridden, true);
  const manual = await fetch(`${base}/api/products?q=${encodeURIComponent(product.code)}&manual=1`).then((response) => response.json());
  assert.equal(manual.total, 1);
  assert.equal(manual.products[0].categoryId, childId);
  assert.equal(manual.products[0].category, "服饰 / T恤");
  assert.equal(manual.products[0].originalCategoryPath, "服饰 / 徽章");
  const filtered = await fetch(`${base}/api/products?category=${encodeURIComponent(childId)}`).then((response) => response.json());
  assert.equal(filtered.total, 1);
  const mergedProducts = await fetch(`${base}/data/products.json`).then((response) => response.json());
  assert.equal(mergedProducts.find((item) => item.code === product.code).category, "服饰 / T恤");
  const changedCounts = await fetch(`${base}/api/categories`).then((response) => response.json());
  assert.equal(changedCounts.categories.find((item) => item.id === childId).productCount, 1);
  assert.equal((await fetch(`${base}/api/categories/${encodeURIComponent(childId)}`, { method: "DELETE" })).status, 409);

  const restoreResponse = await fetch(`${base}/api/products/${encodeURIComponent(product.code)}/category`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categoryId: null }),
  });
  const restoredProduct = (await restoreResponse.json()).product;
  assert.equal(restoredProduct.overridden, false);
  assert.equal(restoredProduct.category, "服饰 / 徽章");
  assert.equal((await fetch(`${base}/api/products?manual=1`).then((response) => response.json())).total, 0);
  assert.equal((await fetch(`${base}/api/products/${encodeURIComponent(product.code)}/category`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categoryId: "不存在的分类" }),
  })).status, 400);

  assert.equal((await fetch(`${base}/api/categories/${encodeURIComponent(childId)}`, { method: "DELETE" })).status, 200);
  const afterChildDelete = await fetch(`${base}/api/categories`).then((response) => response.json());
  const flattenedEntries = afterChildDelete.categories.map(({ id, label, parentId, visible }) => ({
    id,
    label,
    parentId: id === originalCategory.id ? null : parentId,
    visible: id === originalCategory.id ? false : visible,
  }));
  const savedResponse = await fetch(`${base}/api/categories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categories: flattenedEntries }),
  });
  assert.equal(savedResponse.status, 200);
  const saved = await savedResponse.json();
  assert.equal(saved.categories.find((item) => item.id === originalCategory.id).name, "徽章");
  assert.equal(saved.categories.find((item) => item.id === originalCategory.id).visible, false);
  assert.equal((await fetch(`${base}/api/categories/${encodeURIComponent(rootId)}`, { method: "DELETE" })).status, 200);
  assert.equal((await fetch(`${base}/api/categories/${encodeURIComponent(originalCategory.id)}`, { method: "DELETE" })).status, 409);

  const invalid = await fetch(`${base}/api/categories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categories: [] }),
  });
  assert.equal(invalid.status, 400);

  const createResponse = await fetch(`${base}/api/reviews`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: "测试审查",
      module: "api",
      severity: "low",
      finding: "接口可以保存报告。",
      recommendation: "保持当前实现。",
    }),
  });
  assert.equal(createResponse.status, 201);
  const { review } = await createResponse.json();
  assert.equal(review.status, "open");

  const patchResponse = await fetch(`${base}/api/reviews/${review.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "resolved" }),
  });
  assert.equal(patchResponse.status, 200);
  const reviews = await fetch(`${base}/api/reviews`).then((response) => response.json());
  assert.equal(reviews.reviews[0].status, "resolved");

  const deleteResponse = await fetch(`${base}/api/reviews/${review.id}`, { method: "DELETE" });
  assert.equal(deleteResponse.status, 200);
  const afterDelete = await fetch(`${base}/api/reviews`).then((response) => response.json());
  assert.equal(afterDelete.reviews.length, 0);

  const admin = await fetch(`${base}/admin/`);
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /分类编排/);
  assert.equal((await fetch(`${base}/assets/%2e%2e/.git/config`)).status, 404);
});

test("旧版分类数据库会保留设置并升级", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "cp-catalog-legacy-"));
  const dbPath = join(temp, "legacy.db");
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE category_settings (
      name TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      visible INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    INSERT INTO category_settings VALUES ('Tシャツ', 0, 0, '2026-01-01T00:00:00.000Z');
    CREATE TABLE product_category_overrides (
      product_code TEXT PRIMARY KEY,
      category_name TEXT NOT NULL REFERENCES category_settings(name) ON UPDATE CASCADE ON DELETE RESTRICT,
      updated_at TEXT NOT NULL
    );
    INSERT INTO product_category_overrides VALUES ('SK-0006375-NS', 'Tシャツ', '2026-01-01T00:00:00.000Z');
  `);
  legacy.close();

  const server = createCatalogServer({ dbPath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(temp, { recursive: true, force: true });
  });

  const categories = await fetch(`${base}/api/categories`).then((response) => response.json());
  const migrated = categories.categories.find((item) => item.sourceName === "Tシャツ");
  assert.equal(migrated.label, "Tシャツ");
  assert.equal(migrated.visible, false);
  assert.equal(categories.categories.length, 47);
  const product = await fetch(`${base}/api/products?q=SK-0006375-NS&manual=1`).then((response) => response.json());
  assert.equal(product.total, 1);
  assert.equal(product.products[0].categoryId, "Tシャツ");
});
