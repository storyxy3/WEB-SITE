/* カラパレ図鑑 — vanilla JS, no deps
   v3 三源合一版：
   - 不再按 CP/PLAZA/animate 分渠道导航，全部商品统一为一个目录（source 仅作内部标记）
   - 排序 = 推出日期 新しい順。CP 无日期 → 用 animate 挂载発売日作锚点，
     其余按商店新着順（数组原序）在锚点间插值出估算日期
   - 路由模型（hash）：#/{cat}/{product}、#/all、#/（ホーム）；旧 #/SK-xxx 兼容
   - 角色/团队筛选走查询串：?q=&char=&unit= */
"use strict";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const enc = encodeURIComponent;
const BATCH = 40;
const RESOURCE_BASE = "../cp-catalog-resources/";
const resourceUrl = (path) => path ? RESOURCE_BASE + path : "";

let meta = null, products = [], filtered = [], shown = 0, cats = [];

/* 筛选状态（唯一真源）：q/char/unit 走查询串，cat/product 走 hash 路径 */
const state = { q: "", char: "", unit: "", cat: "", all: false, product: "" };

/* ---------- 日期解析与排序 ---------- */
/** 把各种日期串转成可比较数字。"2024-09-13"→20240913、"2026-11 下旬"→20261125 */
function parseDateNum(s) {
	if (!s) return NaN;
	const y = s.match(/(\d{4})/); if (!y) return NaN;
	const m = s.match(/[\/\-年](\d{1,2})/); const mo = m ? +m[1] : 1;
	let d = 15;
	if (/上旬/.test(s)) d = 5;
	else if (/中旬/.test(s)) d = 15;
	else if (/下旬/.test(s)) d = 25;
	else { const dm = s.match(/[\/\-日](\d{1,2})\s*$/); if (dm) d = +dm[1]; }
	return +y[1] * 10000 + mo * 100 + d;
}

/**
 * 给每个商品算排序键 _sd（推出日期），然后降序排。
 * - SP/AN：releaseDate 现成
 * - CP：有 anRelease 用之；没有的在「商店新着順的秩」上对锚点线性插值，
 *   首锚点之前外推（每天≈1位），末锚点之后钳到末锚点值（同值靠稳定排序保持新着順）
 */
function sortByRelease(list) {
	const cps = [];
	list.forEach((p, i) => { if (p.source === "cp") cps.push({ p, i }); });
	const pts = cps.filter(x => x.p.anRelease)
		.map(x => ({ r: x.i, v: parseDateNum(x.p.anRelease) }))
		.sort((a, b) => a.r - b.r);
	for (const { p, i } of cps) {
		let v = parseDateNum(p.anRelease);
		if (isNaN(v)) {
			if (!pts.length) v = -Infinity;
			else if (i <= pts[0].r) v = pts[0].v - (pts[0].r - i);
			else if (i >= pts[pts.length - 1].r) v = pts[pts.length - 1].v;
			else {
				let k = 0;
				while (pts[k + 1].r < i) k++;
				const a = pts[k], b = pts[k + 1];
				v = a.v + (b.v - a.v) * (i - a.r) / (b.r - a.r);
			}
		}
		p._sd = isNaN(v) ? -Infinity : v;
	}
	list.forEach(p => { if (p._sd === undefined) p._sd = parseDateNum(p.releaseDate) || -Infinity; });
	list.sort((a, b) => b._sd - a._sd);   // 稳定排序：同日期保持商店新着順
}

/* ---------- init ---------- */
init();
async function init() {
	let categoryConfig;
	[meta, products, categoryConfig] = await Promise.all([
		fetch("data/meta.json").then(r => r.json()),
		fetch("data/products.json").then(r => r.json()),
		fetch("/api/categories").then(r => r.ok ? r.json() : null).catch(() => null),
	]);
	const defaultCats = [...new Set(products.map(p => p.category))].sort((a, b) => a.localeCompare(b, "ja"));
	const available = new Set(defaultCats);
	cats = [];
	for (const item of categoryConfig?.categories || []) {
		if (!available.delete(item.name)) continue;
		if (item.visible) cats.push(item.name);
	}
	cats.push(...available);   // 静态站无 API，或后端还没见过的新分类，沿用数据默认顺序
	sortByRelease(products);
	const qs = new URLSearchParams(location.search);
	state.q = qs.get("q") || "";
	state.char = qs.get("char") || "";
	state.unit = qs.get("unit") || "";
	$("#updated").textContent = meta.updatedAt;
	renderHome(); renderSidebar(); fillSelects(); bindEvents();
	handleRoute();          // 解析 hash → 状态 → 首次渲染（含弹层直链）
	syncControls();
}

/* ---------- 路由 ---------- */
/** 当前导航基路径（不含商品段） */
function basePath() {
	if (state.cat) return `/${enc(state.cat)}`;
	if (state.all) return "/all";
	return "/";
}
function routeHash(product) {
	return "#" + basePath() + (product ? "/" + enc(product) : "");
}
function queryStr() {
	const p = new URLSearchParams();
	if (state.q) p.set("q", state.q);
	if (state.char) p.set("char", state.char);
	if (state.unit) p.set("unit", state.unit);
	const s = p.toString();
	return s ? `?${s}` : "";
}
function syncQueryURL() {
	// ⚠️ 只传 #fragment 会按相对 URL 规则保留旧查询串，必须显式写全 path
	history.replaceState(null, "", location.pathname + queryStr() + location.hash);
}
/** 导航：replace=true 时不产生历史记录（弹层翻页用） */
function go(path, { replace = false } = {}) {
	const h = "#" + path;
	if (replace) {
		history.replaceState(null, "", location.pathname + queryStr() + h);
		handleRoute();
	} else if (location.hash !== h) {
		location.hash = h;   // 触发 hashchange → handleRoute
	}
}
const isProductCode = (s) => /^(SK-|SP-|AN-)|^CPS\d/.test(s);

/** 解析 hash → {cat,all,product[,char]}。cat/all/product 总是返回（hash 是它们的唯一真源），
 *  char 仅在旧链接出现时返回（平时归查询串管，不能被 hash 清掉）。
 *  兼容旧链接：#/cp[/cat]/SK-x、#/sp[/kind]/…、#/an[…]、#/char/{code}[/product]、#/SK-x */
function parseHash() {
	const segs = location.hash.replace(/^#/, "").split("/").filter(Boolean).map(decodeURIComponent);
	const r = { cat: "", all: false, product: "" };
	let i = 0;
	if (segs[0] === "cp" || segs[0] === "sp" || segs[0] === "an") i = 1;   // 旧渠道段直接跳过
	else if (segs[0] === "char") {
		r.char = segs[1] || "";
		i = 2;
		if (segs[i] && isProductCode(segs[i])) r.product = segs[i];
		return r;
	}
	if (segs[i] && isProductCode(segs[i])) r.product = segs[i];
	else if (cats.includes(segs[i])) {
		r.cat = segs[i];
		if (segs[i + 1] && isProductCode(segs[i + 1])) r.product = segs[i + 1];
	} else {
		if (segs[i] || i > 0) r.all = true;   // #/all、未知段、旧渠道根 → 全部商品
		if (segs[i + 1] && isProductCode(segs[i + 1])) r.product = segs[i + 1];   // 旧链接：未知段后跟商品
	}
	return r;
}

/** hash → 状态 → 全量同步（hashchange 与初次载入共用入口） */
function handleRoute() {
	Object.assign(state, parseHash());
	syncControls();
	renderCrumbs(); markSidebarActive();
	const isHome = !state.all && !state.cat && !state.product && !state.q && !state.char && !state.unit;
	$("#home").hidden = !isHome;
	$(".toolbar").hidden = isHome;
	$(".grid-wrap").hidden = isHome;
	// 只开关弹层/翻商品时筛选条件没变 → 不重建网格，避免图片全部重载闪烁
	// 只开关弹层/翻商品时筛选条件没变 → 不重建网格，避免图片全部重载闪烁
	if (filterSig() !== lastFilterSig) applyFilters();
	if (isHome) { closeModal(true); return; }
	if (state.product) openModalByCode(state.product, { fromRoute: true });
	else closeModal(true);
}

/* ---------- 导航主界面 ---------- */
function renderHome() {
	const chars = [...meta.characterList].sort((a, b) => a.kana.localeCompare(b.kana, "ja"));
	$("#home").innerHTML = `
		<div class="home-hero">
			<div class="home-logo">カラパレ図鑑</div>
			<p>プロセカ公式グッズ・SEGA PLAZA 景品・アニメイト通販をまとめた非公式アーカイブ — ${products.length} 件収録</p>
		</div>
		<div class="home-section">ユニットから探す</div>
		<div class="home-chars">${meta.unitList.map(u =>
			`<a class="home-char" data-unit="${esc(u)}">${esc(u)}</a>`).join("")}</div>
		<div class="home-section">キャラから探す</div>
		<div class="home-chars">${chars.map(c =>
			`<a class="home-char" data-char="${enc(c.code)}" title="${esc(c.kana)}">${esc(c.name)}</a>`).join("")}</div>
		<div class="home-section">カテゴリから探す</div>
		<div class="home-chars">${cats.map(c =>
			`<a class="home-char" data-route="/${enc(c)}">${esc(c)}</a>`).join("")}</div>`;
}

/* ---------- 顶栏：面包屑（每级下拉切同级） ---------- */
function renderCrumbs() {
	const levels = [{ icon: true, route: "/" }];
	if (state.all || state.cat || state.product) {
		const l2items = [{ label: "すべて", route: "/all" },
			...cats.map(c => ({ label: c, route: `/${enc(c)}` }))];
		levels.push({
			label: state.cat || "すべて",
			route: state.cat ? `/${enc(state.cat)}` : "/all",
			items: l2items,
		});
	}
	if (state.product) {
		const p = products.find(x => x.code === state.product);
		levels.push({ label: p ? stripTitle(p.title) : state.product, route: null });
	}

	const host = $("#crumbs");
	host.innerHTML = "";
	levels.forEach((seg, i) => {
		if (i > 0) host.insertAdjacentHTML("beforeend", `<span class="crumb-sep" aria-hidden="true">/</span>`);
		const b = document.createElement("button");
		b.type = "button";
		b.className = "crumb" + (seg.icon ? " crumb-icon" : "") + (seg.route ? "" : " crumb-leaf");
		b.innerHTML = (seg.icon ? `<span class="bubble-logo" aria-hidden="true"></span>` :
			`<span class="crumb-label">${esc(seg.label)}</span>`) + (seg.items ? `<i class="chev">▾</i>` : "");
		b.title = seg.label || "ホーム";
		if (seg.items) b.addEventListener("click", (e) => { e.stopPropagation(); toggleCrumbMenu(b, seg.items); });
		else if (!seg.route) b.disabled = true;
		else b.addEventListener("click", () => go(seg.route));
		host.appendChild(b);
	});
}

/* ---------- 面包屑下拉菜单（单例浮层） ---------- */
function toggleCrumbMenu(btn, items) {
	const menu = $("#crumb-menu");
	if (!menu.hidden && menu.dataset.owner === String(btn.dataset.id ?? (btn.dataset.id = Math.random()))) {
		hideCrumbMenu(); return;
	}
	btn.dataset.id ??= Math.random();
	menu.dataset.owner = btn.dataset.id;
	menu.innerHTML = items.map(it =>
		`<button type="button" class="menu-item${it.route === basePath() ? " cur" : ""}"
		  data-route="${it.route}">${esc(it.label)}</button>`).join("");
	menu.hidden = false;
	const r = btn.getBoundingClientRect();
	menu.style.top = `${r.bottom + 8}px`;
	menu.style.left = `${Math.min(r.left, innerWidth - menu.offsetWidth - 12)}px`;
}
function hideCrumbMenu() { const m = $("#crumb-menu"); m.hidden = true; delete m.dataset.owner; }

/* ---------- 侧边栏 ---------- */
function renderSidebar() {
	const group = (g, head, items) => `
		<div class="nav-group" data-g="${g}">
			<button class="nav-head" type="button">${head}<i class="chev">▾</i></button>
			<div class="nav-sub">${items}</div>
		</div>`;
	$("#side-nav").innerHTML =
		`<a class="nav-item" data-route="/">🏠 ホーム</a>` +
		group("cat", "📂 カテゴリ",
			`<a class="nav-item" data-route="/all">すべての商品</a>` +
			cats.map(c => `<a class="nav-item" data-route="/${enc(c)}">${esc(c)}</a>`).join(""));
}
function markSidebarActive() {
	const base = basePath();
	$$("#side-nav [data-route]").forEach(a => a.classList.toggle("active", a.dataset.route === base));
	$$("#side-nav .nav-group").forEach(g => {
		const has = [...g.querySelectorAll("[data-route]")].some(a => a.dataset.route === base);
		g.classList.toggle("open", has);
	});
}

/* ---------- 控件同步 ---------- */
function fillSelects() {
	for (const u of meta.unitList)
		$("#f-unit").insertAdjacentHTML("beforeend", `<option value="${esc(u)}">${esc(u)}</option>`);
	const chars = [...meta.characterList].sort((a, b) => a.kana.localeCompare(b.kana, "ja"));
	for (const c of chars)
		$("#f-char").insertAdjacentHTML("beforeend", `<option value="${enc(c.code)}">${esc(c.name)}</option>`);
}
function syncControls() {
	$("#q").value = state.q;
	$("#f-unit").value = state.unit;
	$("#f-char").value = state.char;
}

/* ---------- 事件 ---------- */
function bindEvents() {
	// 搜索（防抖）
	let t;
	$("#q").addEventListener("input", () => {
		clearTimeout(t);
		t = setTimeout(() => { state.q = $("#q").value.trim(); syncQueryURL(); handleRoute(); }, 250);
	});
	$("#f-unit").addEventListener("change", () => { state.unit = $("#f-unit").value; syncQueryURL(); handleRoute(); });
	$("#f-char").addEventListener("change", () => { state.char = $("#f-char").value; syncQueryURL(); handleRoute(); });
	for (const b of $$(".js-reset")) b.addEventListener("click", resetAll);

	// 侧边栏
	$("#side-nav").addEventListener("click", (e) => {
		const head = e.target.closest(".nav-head");
		if (head) { head.parentElement.classList.toggle("open"); return; }
		const item = e.target.closest("[data-route]");
		if (item) { go(item.dataset.route); document.body.classList.remove("nav-open"); }
	});
	$("#nav-toggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
	$("#scrim").addEventListener("click", () => document.body.classList.remove("nav-open"));

	// 面包屑菜单：点击项导航，点击空白关闭
	$("#crumb-menu").addEventListener("click", (e) => {
		const it = e.target.closest(".menu-item");
		if (it) { hideCrumbMenu(); go(it.dataset.route); }
	});
	document.addEventListener("click", (e) => {
		if (!e.target.closest(".crumb") && !e.target.closest(".crumb-menu")) hideCrumbMenu();
	});

	// 导航主界面：路由跳转 / 团队·角色胶囊筛选
	$("#home").addEventListener("click", (e) => {
		const el = e.target.closest("[data-route],[data-unit],[data-char]");
		if (!el) return;
		if (el.dataset.unit) { state.unit = el.dataset.unit; syncQueryURL(); handleRoute(); return; }
		if (el.dataset.char) { state.char = el.dataset.char; syncQueryURL(); handleRoute(); return; }
		go(el.dataset.route);
	});

	// grid 交互
	$("#grid").addEventListener("click", (e) => {
		const card = e.target.closest(".card[data-code]");
		if (card) go(basePath() + "/" + enc(card.dataset.code));
	});
	$("#grid").addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		const card = e.target.closest(".card[data-code]");
		if (card && e.target === card) { e.preventDefault(); go(basePath() + "/" + enc(card.dataset.code)); }
	});
	new IntersectionObserver((es) => {
		if (es[0].isIntersecting && shown < filtered.length) renderMore();
	}).observe($("#sentinel"));
	$("#more").addEventListener("click", renderMore);

	// modal
	for (const el of document.querySelectorAll("[data-close]"))
		el.addEventListener("click", () => { hideCrumbMenu(); go(basePath()); });
	document.addEventListener("keydown", (e) => {
		if (e.key === "Tab") trapFocus(e);
		if (e.key === "Escape" && !$("#crumb-menu").hidden) { hideCrumbMenu(); return; }
		if ($("#modal").hidden) return;
		if (e.key === "Escape") go(basePath());
		else if (e.key === "ArrowLeft") pagerStep(-1);
		else if (e.key === "ArrowRight") pagerStep(1);
	});
	$("#m-prev-img").addEventListener("click", () => galleryStep(-1));
	$("#m-next-img").addEventListener("click", () => galleryStep(1));
	$("#m-prev").addEventListener("click", () => pagerStep(-1));
	$("#m-next").addEventListener("click", () => pagerStep(1));

	// hash 驱动（分享链接 / 前进后退）
	window.addEventListener("hashchange", handleRoute);
}

function resetAll() {
	state.q = ""; state.char = ""; state.unit = "";
	syncQueryURL();
	if (location.hash && location.hash !== "#/" && location.hash !== "#") location.hash = "/";
	else handleRoute();
	syncControls(); if (filterSig() !== lastFilterSig) applyFilters();
	$("#q").focus();
}

/* ---------- filter & grid ---------- */
let lastFilterSig = null;
const filterSig = () => JSON.stringify([state.q, state.cat, state.char, state.unit, state.all]);
function applyFilters() {
	lastFilterSig = filterSig();   // 记录签名：handleRoute 用它判断筛选是否真的变了
	filtered = products.filter((p) =>
		(!state.unit || p.units?.includes(state.unit)) &&
		(!state.char || p.characters.some(c => c.code === state.char)) &&
		(!state.cat || p.category === state.cat) &&
		(!state.q || p.searchText.includes(state.q.toLowerCase()))
	);
	shown = 0;
	$("#grid").innerHTML = "";
	$("#count").textContent = `該当 ${filtered.length} 件`;
	$("#empty").hidden = filtered.length > 0;
	renderMore();
}
function renderMore() {
	const slice = filtered.slice(shown, shown + BATCH);
	$("#grid").insertAdjacentHTML("beforeend",
		slice.map((p, i) => cardHTML(p, shown + i)).join(""));
	shown += slice.length;
	$("#more").hidden = shown >= filtered.length;
}

function badgeHTML(p) {
	return (p.vol ? `<span class="series-tag">${esc(p.vol)}</span>` : "") +
		(p.soldout ? `<span class="badge b-soldout">終売</span>` : "") +
		(p.tokutenChar ? `<span class="badge b-tokuten">BOX特典</span>` : "") +
		(p.releaseDate ? `<span class="date-tag">${esc(String(p.releaseDate))}</span>` :
			p.anRelease ? `<span class="date-tag">発売 ${esc(String(p.anRelease))}</span>` : "");
}

function cardHTML(p, i = 0) {
	const img0 = p.images[0];
	const t = stripTitle(p.title);   // 卡片标题同样不带【予約商品】
	return `<article class="card" data-code="${p.code}" tabindex="0" role="button"
    style="animation-delay:${Math.min(i * 35, 420)}ms"
    aria-label="${esc(t)}">
    <div class="card-img"><img loading="lazy" src="${resourceUrl(img0.thumb)}" alt=""
      onerror="this.onerror=null;this.src='${resourceUrl(img0.full)}'"></div>
    <div class="card-body">
      <div class="card-meta">${badgeHTML(p)}</div>
      <h3 class="card-name">${esc(t)}</h3>
      ${p.tokutenChar ? `<div class="tokuten">特典: ${esc(p.tokutenChar)}</div>` : ""}
    </div></article>`;
}

/* ---------- modal ---------- */
let mProduct = null, mImgIdx = 0, lastFocus = null;

function pagerList() { return filtered.length ? filtered : products; }

function openModalByCode(code, { fromRoute = false } = {}) {
	const p = products.find(x => x.code === code);
	if (!p) return false;
	openModal(p, { fromRoute });
	return true;
}

function openModal(p, { fromRoute = false } = {}) {
	mProduct = p; mImgIdx = 0;
	lastFocus ??= document.activeElement;
	if (!fromRoute && location.hash !== routeHash(p.code))
		history.pushState(null, "", queryStr() + routeHash(p.code));
	$("#m-badges").innerHTML = badgeHTML(p);
	$("#m-title").textContent = stripTitle(p.title);   // 去【予約商品】前缀：发售状态不展示
	const tk = $("#m-tokuten");
	tk.hidden = !p.tokutenChar;
	tk.textContent = p.tokutenChar ? `特典: ${p.tokutenChar}` : "";
	$("#m-chars").innerHTML =
		p.characters.map(c => `<span title="${esc(c.kana)}">${esc(c.name)}</span>`).join("");
	const rel = $("#m-release");
	const rd = p.releaseDate || p.anRelease;
	rel.hidden = !rd;
	rel.textContent = rd ? `${p.source === "sp" ? "登場日" : "発売日"}: ${rd}` : "";
	// 各渠道购买页链接合并展示（CP Store / SEGA PLAZA / アニメイト）
	const links = [];
	if (p.source === "cp")
		links.push({ href: `https://colorfulpalette-store.jp/v2/product/detail/${p.code}`, label: "CP Store で見る" });
	if (p.detailUrl)
		links.push({ href: p.detailUrl, label: /animate/.test(p.detailUrl) ? "アニメイトで見る" : "セガプラザで見る" });
	if (p.anUrl && p.anUrl !== p.detailUrl)
		links.push({ href: p.anUrl, label: "アニメイトで見る" + (p.anReissue ? "（再販）" : "") });
	const lk = $("#m-links");
	lk.hidden = !links.length;
	lk.innerHTML = links.map(l =>
		`<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join("");
	showGalleryImage();
	renderCrumbs();   // 面包屑追加商品段
	$("#modal").hidden = false;
	document.body.style.overflow = "hidden";
	$(".modal-panel").scrollTop = 0;
	$(".modal-close").focus({ preventScroll: true });
}

function showGalleryImage() {
	const imgs = mProduct.images.length ? mProduct.images : [{ thumb: "", full: "" }];
	const im = imgs[mImgIdx];
	const multi = imgs.length > 1;
	// 单图不显示方向键
	$("#m-prev-img").hidden = !multi;
	$("#m-next-img").hidden = !multi;
	const el = $("#m-img");
	el.onerror = null;
	el.onerror = () => { el.onerror = null; el.src = resourceUrl(im.thumb); };   // 大图坏了退回缩略图
	el.src = resourceUrl(im.full);
	$("#m-img-idx").textContent = multi ? `${mImgIdx + 1} / ${imgs.length}` : "";
	for (const d of [-1, 1]) {
		const nb = imgs[(mImgIdx + d + imgs.length) % imgs.length];
		if (nb?.full) new Image().src = resourceUrl(nb.full);
	}
}

/** 弹层开启时把 Tab 锁在面板内（focus trap） */
function trapFocus(e) {
	if ($("#modal").hidden) return;
	const panel = $(".modal-panel");
	const f = [...panel.querySelectorAll(
		"button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")]
		.filter(el => !el.disabled && el.offsetParent !== null);
	if (!f.length) return;
	const first = f[0], last = f[f.length - 1];
	const cur = document.activeElement;
	if (!panel.contains(cur) || (e.shiftKey && cur === first)) {
		e.preventDefault(); last.focus();
	} else if (!e.shiftKey && cur === last) {
		e.preventDefault(); first.focus();
	}
}

function galleryStep(d) {
	const n = mProduct.images.length; if (n < 2) return;
	mImgIdx = (mImgIdx + d + n) % n; showGalleryImage();
}

/** 关闭弹层：viaHash=true = 由 handleRoute 触发（不再动 history） */
function closeModal(viaHash = false) {
	if ($("#modal").hidden) return;
	$("#modal").hidden = true;
	document.body.style.overflow = "";
	if (!viaHash) go(basePath());   // push 历史 → 浏览器后退可重开弹层
	mProduct = null;
	renderCrumbs();
	lastFocus?.focus?.({ preventScroll: true });
	lastFocus = null;
}

function pagerStep(d) {
	const list = pagerList();
	const i = list.findIndex(p => p.code === mProduct.code);
	if (i < 0) return;
	const next = list[(i + d + list.length) % list.length];
	go(basePath() + "/" + enc(next.code), { replace: true });   // 翻页不灌爆历史
}

/* ---------- utils ---------- */
function stripTitle(t) { return t.replace(/^【予約商品】/, "").trim(); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
