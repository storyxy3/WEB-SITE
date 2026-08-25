"use strict";

const $ = (selector) => document.querySelector(selector);
const state = {
  categories: [], reviews: [], products: [], dirty: false,
  productPage: 1, productPages: 1, productTotal: 0, overrideCount: 0,
};
const labels = {
  architecture: "架构", database: "数据库", api: "API", ui: "界面", data: "数据",
  info: "信息", low: "低", medium: "中", high: "高",
  open: "待处理", resolved: "已解决", accepted: "接受风险",
  cp: "CP Store", sp: "SEGA PLAZA", an: "animate",
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
  return body;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[char]);
}

let toastTimer;
function toast(message, error = false) {
  const element = $("#toast");
  element.textContent = message;
  element.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.className = "toast"; }, 2600);
}

function setDirty(value = true) {
  state.dirty = value;
  const element = $("#category-state");
  element.textContent = value ? "有尚未保存的编排" : "已与数据库同步";
  element.classList.toggle("dirty", value);
}

function renderSummary() {
  $("#sum-products").textContent = state.categories.reduce((sum, item) => sum + item.productCount, 0);
  $("#sum-categories").textContent = state.categories.length;
  $("#sum-hidden").textContent = state.categories.filter((item) => !item.visible).length;
  $("#sum-overrides").textContent = state.overrideCount;
  $("#sum-open").textContent = state.reviews.filter((item) => item.status === "open").length;
}

function fillProductCategoryFilter() {
  const select = $("#product-category");
  const selected = select.value;
  select.innerHTML = '<option value="">全部分类</option>' + state.categories.map((item) =>
    `<option value="${escapeHtml(item.id)}">${escapeHtml(item.path)}</option>`).join("");
  select.value = selected;
}

function categoryOptions(selected) {
  return state.categories.map((item) =>
    `<option value="${escapeHtml(item.id)}" ${item.id === selected ? "selected" : ""}>${"　".repeat(item.depth)}${item.depth ? "└ " : ""}${escapeHtml(item.label)}</option>`
  ).join("");
}

function renderProducts() {
  const host = $("#product-grid");
  $("#product-result").textContent = `共 ${state.productTotal} 件`;
  $("#product-page").textContent = `${state.productPage} / ${state.productPages} 页`;
  $("#product-prev").disabled = state.productPage <= 1;
  $("#product-next").disabled = state.productPage >= state.productPages;
  if (!state.products.length) {
    host.innerHTML = '<div class="product-empty">没有符合条件的商品。</div>';
    renderSummary();
    return;
  }
  host.innerHTML = state.products.map((product) => `
    <article class="product-module${product.overridden ? " overridden" : ""}" data-code="${escapeHtml(product.code)}">
      <div class="product-image">${product.thumbUrl ? `<img loading="lazy" src="${escapeHtml(product.thumbUrl)}" alt="">` : "无图片"}</div>
      <div class="product-content">
        <div class="product-head">
          <span class="product-source">${labels[product.source] || escapeHtml(product.source)}</span>
          ${product.overridden ? '<span class="manual-badge">人工分类</span>' : ""}
        </div>
        <h3 class="product-title">${escapeHtml(product.title)}</h3>
        <div class="product-code">${escapeHtml(product.code)}</div>
        <label class="product-category-control">当前分类
          <select data-product-category aria-label="修改 ${escapeHtml(product.title)} 的分类">
            ${categoryOptions(product.categoryId)}
          </select>
        </label>
        <div class="original-category">原始日文：${escapeHtml(product.originalCategory)}</div>
        ${product.originalCategoryPath !== product.originalCategory ? `<div class="original-category">默认路径：${escapeHtml(product.originalCategoryPath)}</div>` : ""}
        ${product.overridden ? '<button class="reset-product" type="button" data-reset-category>恢复原分类</button>' : ""}
      </div>
    </article>`).join("");
  renderSummary();
}

let productRequest = 0;
async function loadProducts() {
  const request = ++productRequest;
  $("#product-grid").innerHTML = '<div class="product-empty">正在读取商品模块…</div>';
  const params = new URLSearchParams({ page: state.productPage, limit: 48 });
  const query = $("#product-q").value.trim();
  if (query) params.set("q", query);
  if ($("#product-category").value) params.set("category", $("#product-category").value);
  if ($("#product-source").value) params.set("source", $("#product-source").value);
  if ($("#product-manual").checked) params.set("manual", "1");
  const result = await api(`/api/products?${params}`);
  if (request !== productRequest) return;
  if (state.productPage > result.pages) {
    state.productPage = result.pages;
    return loadProducts();
  }
  state.products = result.products;
  state.productPage = result.page;
  state.productPages = result.pages;
  state.productTotal = result.total;
  state.overrideCount = result.overrideCount;
  renderProducts();
}

async function saveProductCategory(code, categoryId) {
  const product = state.products.find((item) => item.code === code);
  if (!product || product.categoryId === categoryId) return;
  const previousCategoryId = product.categoryId;
  const previousOverride = product.overridden;
  const result = await api(`/api/products/${encodeURIComponent(code)}/category`, {
    method: "PATCH",
    body: JSON.stringify({ categoryId }),
  });
  const oldCount = state.categories.find((item) => item.id === previousCategoryId);
  const newCount = state.categories.find((item) => item.id === result.product.categoryId);
  if (oldCount) oldCount.productCount--;
  if (newCount) newCount.productCount++;
  if (previousOverride !== result.product.overridden) state.overrideCount += result.product.overridden ? 1 : -1;
  renderCategories();
  await loadProducts();
  toast(result.product.overridden ? "商品分类已保存" : "已恢复原分类");
}

function descendantsOf(id) {
  const ids = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of state.categories) {
      if (item.parentId === id || ids.has(item.parentId)) {
        if (!ids.has(item.id)) { ids.add(item.id); changed = true; }
      }
    }
  }
  return ids;
}

function refreshCategoryTree() {
  const byParent = new Map();
  const ids = new Set(state.categories.map((item) => item.id));
  for (const item of state.categories) {
    if (item.parentId && !ids.has(item.parentId)) item.parentId = null;
    const parentId = item.parentId || null;
    if (!byParent.has(parentId)) byParent.set(parentId, []);
    byParent.get(parentId).push(item);
  }
  for (const children of byParent.values()) children.sort((a, b) => a.sortOrder - b.sortOrder);
  const flattened = [];
  const walk = (item, depth, parentPath) => {
    item.depth = depth;
    item.path = parentPath ? `${parentPath} / ${item.label}` : item.label;
    item.name = item.path;
    flattened.push(item);
    for (const child of byParent.get(item.id) || []) walk(child, depth + 1, item.path);
  };
  for (const root of byParent.get(null) || []) walk(root, 0, "");
  state.categories = flattened;
}

function parentOptions(selected, excludedId = "") {
  const excluded = excludedId ? descendantsOf(excludedId).add(excludedId) : new Set();
  return '<option value="">顶级分类</option>' + state.categories
    .filter((item) => !excluded.has(item.id))
    .map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selected ? "selected" : ""}>${escapeHtml(item.path)}</option>`)
    .join("");
}

function renderCategories() {
  refreshCategoryTree();
  $("#new-category-parent").innerHTML = parentOptions("");
  $("#category-list").innerHTML = state.categories.map((item) => {
    const siblings = state.categories.filter((entry) => entry.parentId === item.parentId);
    const siblingIndex = siblings.findIndex((entry) => entry.id === item.id);
    return `
      <li class="category-item" data-id="${escapeHtml(item.id)}" style="--depth:${item.depth}">
        <div class="category-main">
          <span class="tree-branch" aria-hidden="true">${item.depth ? "└" : "●"}</span>
          <label>显示名称<input data-label maxlength="80" value="${escapeHtml(item.label)}"></label>
          <small>${item.sourceName ? `原始：${escapeHtml(item.sourceName)}` : "自定义分类"}</small>
        </div>
        <label class="category-parent">上级<select data-parent>${parentOptions(item.parentId || "", item.id)}</select></label>
        <span class="count">${item.productCount} 件</span>
        <label class="visibility"><input type="checkbox" data-visible ${item.visible ? "checked" : ""}>显示</label>
        <span class="move">
          <button type="button" data-move="-1" aria-label="上移 ${escapeHtml(item.label)}" ${siblingIndex === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-move="1" aria-label="下移 ${escapeHtml(item.label)}" ${siblingIndex === siblings.length - 1 ? "disabled" : ""}>↓</button>
        </span>
        ${item.custom ? '<button class="category-delete" type="button" data-delete-category>删除</button>' : '<span class="source-lock">保留原始</span>'}
      </li>`;
  }).join("");
  renderSummary();
}

function moveCategory(id, direction) {
  const item = state.categories.find((entry) => entry.id === id);
  const siblings = state.categories.filter((entry) => entry.parentId === item.parentId);
  const from = siblings.findIndex((entry) => entry.id === id);
  const target = siblings[from + direction];
  if (!target) return;
  [item.sortOrder, target.sortOrder] = [target.sortOrder, item.sortOrder];
  setDirty();
  renderCategories();
}

async function removeCategory(id) {
  if (state.dirty) await saveCategories(false);
  const item = state.categories.find((entry) => entry.id === id);
  if (!confirm(`确定删除自定义分类“${item.label}”？`)) return;
  const result = await api(`/api/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
  state.categories = result.categories;
  setDirty(false);
  renderCategories();
  fillProductCategoryFilter();
  await loadProducts();
  toast("分类已删除");
}

function bindCategoryEvents() {
  const list = $("#category-list");
  list.addEventListener("click", (event) => {
    const row = event.target.closest(".category-item");
    if (!row) return;
    const move = event.target.closest("[data-move]");
    if (move) moveCategory(row.dataset.id, Number(move.dataset.move));
    if (event.target.closest("[data-delete-category]"))
      removeCategory(row.dataset.id).catch((error) => toast(error.message, true));
  });
  list.addEventListener("change", (event) => {
    const row = event.target.closest(".category-item");
    if (!row) return;
    const item = state.categories.find((entry) => entry.id === row.dataset.id);
    if (event.target.matches("[data-visible]")) item.visible = event.target.checked;
    else if (event.target.matches("[data-label]")) item.label = event.target.value.trim();
    else if (event.target.matches("[data-parent]")) {
      item.parentId = event.target.value || null;
      item.sortOrder = Math.max(-1, ...state.categories.filter((entry) => entry.parentId === item.parentId)
        .map((entry) => entry.sortOrder)) + 1;
    } else return;
    setDirty();
    renderCategories();
  });
}

async function saveCategories(showToast = true) {
  const result = await api("/api/categories", {
    method: "PUT",
    body: JSON.stringify({ categories: state.categories.map(({ id, label, parentId, visible }) => ({ id, label, parentId, visible })) }),
  });
  state.categories = result.categories;
  setDirty(false);
  renderCategories();
  fillProductCategoryFilter();
  await loadProducts();
  if (showToast) toast("分类树已保存");
}

function renderReviews() {
  const host = $("#review-list");
  if (!state.reviews.length) {
    host.innerHTML = '<div class="review-empty">还没有审查报告。</div>';
    renderSummary();
    return;
  }
  host.innerHTML = state.reviews.map((review) => `
    <article class="review-card" data-id="${review.id}">
      <header><h3>${escapeHtml(review.title)}</h3><span>#${review.id}</span></header>
      <div class="review-meta">
        <span class="pill">${labels[review.module]}</span>
        <span class="pill ${review.severity}">严重度：${labels[review.severity]}</span>
        <span class="pill">${labels[review.status]}</span>
      </div>
      <p>${escapeHtml(review.finding)}</p>
      ${review.recommendation ? `<p class="recommendation">建议：${escapeHtml(review.recommendation)}</p>` : ""}
      <div class="review-actions">
        <select data-status aria-label="报告状态">
          ${["open", "resolved", "accepted"].map((status) =>
            `<option value="${status}" ${status === review.status ? "selected" : ""}>${labels[status]}</option>`).join("")}
        </select>
        <button class="button danger" type="button" data-delete>删除</button>
      </div>
    </article>`).join("");
  renderSummary();
}

async function loadAll() {
  const [categoryData, reviewData, specData] = await Promise.all([
    api("/api/categories"), api("/api/reviews"), api("/api/spec"),
  ]);
  state.categories = categoryData.categories;
  state.reviews = reviewData.reviews;
  $("#spec-content").textContent = specData.markdown;
  fillProductCategoryFilter();
  renderCategories();
  renderReviews();
  await loadProducts();
}

document.querySelector(".tabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-panel]");
  if (!tab) return;
  document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
  document.querySelectorAll(".panel").forEach((panel) => {
    const active = panel.id === `panel-${tab.dataset.panel}`;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  });
});

$("#save-categories").addEventListener("click", () => saveCategories().catch((error) => toast(error.message, true)));
$("#reload-categories").addEventListener("click", async () => {
  try {
    state.categories = (await api("/api/categories")).categories;
    setDirty(false);
    renderCategories();
    fillProductCategoryFilter();
    toast("已放弃未保存修改");
  } catch (error) { toast(error.message, true); }
});
$("#category-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  try {
    if (state.dirty) await saveCategories(false);
    const result = await api("/api/categories", { method: "POST", body: JSON.stringify(values) });
    state.categories = result.categories;
    event.currentTarget.reset();
    setDirty(false);
    renderCategories();
    fillProductCategoryFilter();
    await loadProducts();
    toast("分类已创建");
  } catch (error) { toast(error.message, true); }
});

let productSearchTimer;
$("#product-q").addEventListener("input", () => {
  clearTimeout(productSearchTimer);
  productSearchTimer = setTimeout(() => { state.productPage = 1; loadProducts().catch((error) => toast(error.message, true)); }, 250);
});
for (const selector of ["#product-category", "#product-source", "#product-manual"]) {
  $(selector).addEventListener("change", () => {
    state.productPage = 1;
    loadProducts().catch((error) => toast(error.message, true));
  });
}
$("#product-prev").addEventListener("click", () => {
  if (state.productPage <= 1) return;
  state.productPage--;
  loadProducts().catch((error) => toast(error.message, true));
});
$("#product-next").addEventListener("click", () => {
  if (state.productPage >= state.productPages) return;
  state.productPage++;
  loadProducts().catch((error) => toast(error.message, true));
});
$("#product-grid").addEventListener("change", (event) => {
  if (!event.target.matches("[data-product-category]")) return;
  const card = event.target.closest("[data-code]");
  const select = event.target;
  const previousCategory = state.products.find((item) => item.code === card.dataset.code).categoryId;
  select.disabled = true;
  saveProductCategory(card.dataset.code, select.value)
    .catch((error) => { select.value = previousCategory; select.disabled = false; toast(error.message, true); });
});
$("#product-grid").addEventListener("click", (event) => {
  const button = event.target.closest("[data-reset-category]");
  if (!button) return;
  const card = button.closest("[data-code]");
  const product = state.products.find((item) => item.code === card.dataset.code);
  button.disabled = true;
  saveProductCategory(product.code, null)
    .catch((error) => { button.disabled = false; toast(error.message, true); });
});

$("#review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  try {
    const result = await api("/api/reviews", { method: "POST", body: JSON.stringify(values) });
    state.reviews.unshift(result.review);
    event.currentTarget.reset();
    renderReviews();
    toast("审查报告已创建");
  } catch (error) { toast(error.message, true); }
});

$("#review-list").addEventListener("change", async (event) => {
  if (!event.target.matches("[data-status]")) return;
  const card = event.target.closest("[data-id]");
  try {
    await api(`/api/reviews/${card.dataset.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: event.target.value }),
    });
    state.reviews.find((item) => item.id === Number(card.dataset.id)).status = event.target.value;
    renderReviews();
    toast("报告状态已更新");
  } catch (error) { toast(error.message, true); }
});

$("#review-list").addEventListener("click", async (event) => {
  if (!event.target.matches("[data-delete]")) return;
  const card = event.target.closest("[data-id]");
  if (!confirm("确定删除这份审查报告？")) return;
  try {
    await api(`/api/reviews/${card.dataset.id}`, { method: "DELETE" });
    state.reviews = state.reviews.filter((item) => item.id !== Number(card.dataset.id));
    renderReviews();
    toast("审查报告已删除");
  } catch (error) { toast(error.message, true); }
});

window.addEventListener("beforeunload", (event) => {
  if (!state.dirty) return;
  event.preventDefault();
});

bindCategoryEvents();
loadAll().catch((error) => toast(error.message, true));
