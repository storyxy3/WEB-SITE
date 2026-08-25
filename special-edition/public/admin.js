"use strict";

const $ = (selector) => document.querySelector(selector);
const state = { categories: [], reviews: [], dirty: false };
const labels = {
  architecture: "架构", database: "数据库", api: "API", ui: "界面", data: "数据",
  info: "信息", low: "低", medium: "中", high: "高",
  open: "待处理", resolved: "已解决", accepted: "接受风险",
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
  $("#sum-open").textContent = state.reviews.filter((item) => item.status === "open").length;
}

function renderCategories() {
  $("#category-list").innerHTML = state.categories.map((item, index) => `
    <li class="category-item" draggable="true" data-name="${escapeHtml(item.name)}">
      <div class="category-name"><span class="drag" aria-hidden="true">⠿</span>${escapeHtml(item.name)}</div>
      <span class="count">${item.productCount} 件</span>
      <label class="visibility"><input type="checkbox" data-visible ${item.visible ? "checked" : ""}>显示</label>
      <span class="move">
        <button type="button" data-move="-1" aria-label="上移 ${escapeHtml(item.name)}" ${index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" data-move="1" aria-label="下移 ${escapeHtml(item.name)}" ${index === state.categories.length - 1 ? "disabled" : ""}>↓</button>
      </span>
    </li>`).join("");
  renderSummary();
}

function moveCategory(name, direction, targetName = null, after = false) {
  const from = state.categories.findIndex((item) => item.name === name);
  let to = targetName ? state.categories.findIndex((item) => item.name === targetName) : from + direction;
  if (from < 0 || to < 0 || to >= state.categories.length || from === to) return;
  const [item] = state.categories.splice(from, 1);
  if (targetName) {
    to = state.categories.findIndex((entry) => entry.name === targetName) + (after ? 1 : 0);
  }
  state.categories.splice(to, 0, item);
  setDirty();
  renderCategories();
}

function bindCategoryEvents() {
  const list = $("#category-list");
  let dragging = "";
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-move]");
    const item = event.target.closest(".category-item");
    if (button && item) moveCategory(item.dataset.name, Number(button.dataset.move));
  });
  list.addEventListener("change", (event) => {
    if (!event.target.matches("[data-visible]")) return;
    const name = event.target.closest(".category-item").dataset.name;
    state.categories.find((item) => item.name === name).visible = event.target.checked;
    setDirty();
    renderSummary();
  });
  list.addEventListener("dragstart", (event) => {
    const item = event.target.closest(".category-item");
    if (!item) return;
    dragging = item.dataset.name;
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    const item = event.target.closest(".category-item");
    if (!item || item.dataset.name === dragging) return;
    event.preventDefault();
    list.querySelectorAll(".drag-over").forEach((row) => row.classList.remove("drag-over"));
    item.classList.add("drag-over");
  });
  list.addEventListener("drop", (event) => {
    const item = event.target.closest(".category-item");
    if (!item || !dragging || item.dataset.name === dragging) return;
    event.preventDefault();
    const after = event.clientY > item.getBoundingClientRect().top + item.offsetHeight / 2;
    moveCategory(dragging, 0, item.dataset.name, after);
    dragging = "";
  });
  list.addEventListener("dragend", () => {
    dragging = "";
    list.querySelectorAll(".drag-over").forEach((row) => row.classList.remove("drag-over"));
  });
}

async function saveCategories() {
  const result = await api("/api/categories", {
    method: "PUT",
    body: JSON.stringify({ categories: state.categories.map(({ name, visible }) => ({ name, visible })) }),
  });
  state.categories = result.categories;
  setDirty(false);
  renderCategories();
  toast("分类编排已保存");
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
  renderCategories();
  renderReviews();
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
$("#reset-categories").addEventListener("click", () => {
  state.categories.sort((a, b) => a.defaultOrder - b.defaultOrder);
  setDirty();
  renderCategories();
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

