import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCatalogServer } from "./server.mjs";

test("特供版分类编排与审查报告 API", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "cp-catalog-special-"));
  const server = createCatalogServer({ dbPath: join(temp, "test.db") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(temp, { recursive: true, force: true });
  });

  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  assert.deepEqual(health, { ok: true, productCount: 1574, categoryCount: 47 });

  const initial = await fetch(`${base}/api/categories`).then((response) => response.json());
  assert.equal(initial.categories.length, 47);
  const reversed = initial.categories.toReversed().map(({ name }, index) => ({ name, visible: index !== 0 }));
  const savedResponse = await fetch(`${base}/api/categories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ categories: reversed }),
  });
  assert.equal(savedResponse.status, 200);
  const saved = await savedResponse.json();
  assert.equal(saved.categories[0].name, reversed[0].name);
  assert.equal(saved.categories[0].visible, false);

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

