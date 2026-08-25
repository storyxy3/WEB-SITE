/* ============================================================
 * カラパレ図鑑 — 站内反馈小部件（仅开发期使用）
 * 用法：点右下角 🎯 → 鼠标悬停高亮 → 点击不满意的部分 → 写评论
 *       收集完点「复制反馈」→ 粘贴给助手
 * 数据存 localStorage('cp-feedback')，刷新不丢
 * 注意：所有 UI 都是 body 下顶层元素（.fb-ui 类），不要嵌套包装！
 * ============================================================ */
(() => {
  if (window.__cpFeedback) return;

  const LS_KEY = 'cp-feedback';
  const TAG_CN = {
    DIV:'区块', SECTION:'区块', HEADER:'页头', FOOTER:'页脚', NAV:'导航',
    H1:'大标题', H2:'标题', H3:'小标题', H4:'小标题', P:'文字', SPAN:'文字',
    A:'链接', BUTTON:'按钮', INPUT:'输入框', SELECT:'下拉框', LABEL:'标签',
    IMG:'图片', UL:'列表', LI:'列表项', MAIN:'主体', ASIDE:'侧栏'
  };

  let items = [];
  try { items = JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) {}
  const save = () => localStorage.setItem(LS_KEY, JSON.stringify(items));

  /* ---------- 样式 ---------- */
  const css = `
.fb-ui { font-family:'M PLUS 1','Noto Sans SC',sans-serif; box-sizing:border-box; }
#fb-launcher {
  position:fixed; right:18px; bottom:18px; z-index:2147483000;
  width:52px; height:52px; border-radius:50%; border:none; cursor:pointer;
  background:linear-gradient(160deg,#7dd8f8,#3cb4e4); color:#fff; font-size:24px;
  box-shadow:0 4px 16px rgba(60,180,228,.45), inset 0 1px 0 rgba(255,255,255,.6);
}
#fb-launcher:hover { transform:scale(1.08); }
#fb-badge {
  position:absolute; top:-4px; right:-4px; min-width:20px; height:20px; padding:0 5px;
  border-radius:10px; background:#ff6b8a; color:#fff; font-size:12px; font-weight:700;
  line-height:20px; text-align:center;
}
#fb-banner {
  position:fixed; top:0; left:0; right:0; z-index:2147483000; display:none;
  padding:8px 16px; text-align:center; font-size:13px; color:#135e74;
  background:rgba(190,235,252,.92); backdrop-filter:blur(6px);
  border-bottom:1px solid rgba(60,180,228,.35);
}
#fb-hl {
  position:fixed; z-index:2147482999; display:none; pointer-events:none;
  outline:3px solid #ff6b8a; outline-offset:-1px;
  background:rgba(255,107,138,.12); border-radius:2px;
}
#fb-tip {
  position:fixed; z-index:2147483000; display:none; pointer-events:none;
  max-width:280px; padding:4px 10px; border-radius:8px; font-size:12px; color:#fff;
  background:rgba(46,101,119,.95);
}
#fb-mask {
  position:fixed; inset:0; z-index:2147483000; background:rgba(30,80,100,.35);
  display:flex; align-items:center; justify-content:center;
}
#fb-dialog {
  width:min(480px, calc(100vw - 40px)); background:#fdfefe; border-radius:16px;
  padding:20px 22px; box-shadow:0 12px 40px rgba(30,80,100,.35);
  border:1px solid rgba(125,216,248,.6);
}
#fb-dialog h3 { margin:0 0 4px; font-size:16px; color:#2e6577; }
#fb-target {
  font-size:12px; color:#5b8fa1; background:#eff9fd; border-radius:8px;
  padding:8px 10px; margin:10px 0; word-break:break-all;
}
#fb-target b { color:#2e6577; }
#fb-ta {
  width:100%; height:84px; resize:vertical; border:1.5px solid #bfe6f5;
  border-radius:10px; padding:10px; font-size:14px; color:#2e6577; outline:none;
}
#fb-ta:focus { border-color:#3cb4e4; }
#fb-hint { font-size:12px; color:#8ab6c6; margin:6px 0 12px; }
.fb-row { display:flex; gap:10px; justify-content:flex-end; }
.fb-btn {
  border:none; border-radius:999px; padding:8px 18px; font-size:13px;
  cursor:pointer; font-weight:700;
}
.fb-btn.primary { background:linear-gradient(160deg,#7dd8f8,#3cb4e4); color:#fff; }
.fb-btn.plain { background:#e8f5fb; color:#2e6577; }
.fb-btn.danger { background:#ffe9ee; color:#d4506e; }
#fb-panel {
  position:fixed; right:18px; bottom:82px; z-index:2147483000;
  width:min(400px, calc(100vw - 36px)); max-height:70vh; overflow:auto;
  background:#fdfefe; border-radius:16px; padding:16px;
  box-shadow:0 12px 40px rgba(30,80,100,.35); border:1px solid rgba(125,216,248,.6);
  display:none;
}
#fb-panel h3 { margin:0 0 10px; font-size:15px; color:#2e6577; }
.fb-item {
  border:1px solid #d9eef8; border-radius:10px; padding:8px 10px; margin-bottom:8px;
  font-size:13px; color:#2e6577; position:relative;
}
.fb-item .fb-no { color:#3cb4e4; font-weight:800; margin-right:6px; }
.fb-item .fb-sel { display:block; font-size:11px; color:#8ab6c6; margin-top:3px;
  word-break:break-all; }
.fb-item .fb-del {
  position:absolute; top:6px; right:8px; border:none; background:none;
  color:#d4506e; cursor:pointer; font-size:15px; line-height:1;
}
.fb-empty { font-size:13px; color:#8ab6c6; text-align:center; padding:16px 0; }
#fb-toast {
  position:fixed; left:50%; top:60px; transform:translateX(-50%); z-index:2147483000;
  padding:10px 22px; border-radius:999px; background:rgba(46,101,119,.94); color:#fff;
  font-size:14px; display:none; box-shadow:0 6px 20px rgba(30,80,100,.4);
}
`;
  const styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* ---------- DOM：全部是顶层单元素 ---------- */
  const fromHTML = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  };

  const launcher = fromHTML(`<button id="fb-launcher" class="fb-ui" title="标记不满意的部位">🎯<span id="fb-badge" hidden></span></button>`);
  const banner   = fromHTML(`<div id="fb-banner" class="fb-ui">🎯 反馈模式：把鼠标移到不满意的地方，<b>点击</b>它就能写评论；按 <b>Esc</b> 退出</div>`);
  const hl       = fromHTML(`<div id="fb-hl"></div>`);
  const tip      = fromHTML(`<div id="fb-tip"></div>`);
  const toast    = fromHTML(`<div id="fb-toast"></div>`);
  const panel    = fromHTML(`<div id="fb-panel" class="fb-ui"></div>`);
  document.body.append(launcher, banner, hl, tip, toast, panel);
  const badge = document.getElementById('fb-badge');

  function showToast(msg) {
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.style.display = 'none', 2200);
  }

  /* ---------- 描述与选择器 ---------- */
  function describe(el) {
    const tag = el.tagName.toUpperCase();
    const cn = TAG_CN[tag] || '元素';
    const txt = (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return `${cn}${txt ? `「${txt}」` : ''}`;
  }

  function selectorFor(el) {
    if (el.id && !/^\d/.test(el.id)) return '#' + el.id;
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.body) {
      let part = node.tagName.toLowerCase();
      if (node.id && !/^\d/.test(node.id)) { parts.unshift('#' + node.id); break; }
      const cls = [...node.classList].filter(c => !c.startsWith('fb-')).slice(0, 2);
      if (cls.length) part += '.' + cls.join('.');
      const parent = node.parentElement;
      if (parent) {
        const same = [...parent.children].filter(c => c.tagName === node.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      node = parent;
    }
    let sel = parts.join(' > ');
    try { if (!document.querySelector(sel)) sel = el.tagName.toLowerCase(); } catch (e) {}
    return sel || el.tagName.toLowerCase();
  }

  function outerSnippet(el) {
    const clone = el.cloneNode(false);
    clone.innerHTML = '';
    let html = clone.outerHTML;
    if (el.innerHTML.trim()) html = html.replace('</', '>…</');
    return html.slice(0, 200);
  }

  /* ---------- 点选模式 ---------- */
  let picking = false, current = null, maskEl = null;

  function setPicking(on) {
    picking = on;
    banner.style.display = on ? 'block' : 'none';
    if (!on) { hl.style.display = 'none'; tip.style.display = 'none'; }
    document.documentElement.style.cursor = on ? 'crosshair' : '';
  }

  document.addEventListener('mousemove', (e) => {
    if (!picking) return;
    if (e.target.closest('.fb-ui')) { hl.style.display = 'none'; tip.style.display = 'none'; return; }
    const r = e.target.getBoundingClientRect();
    hl.style.display = 'block';
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px';
    hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
    tip.style.display = 'block';
    tip.textContent = describe(e.target);
    tip.style.left = Math.min(r.left, innerWidth - 290) + 'px';
    tip.style.top = (r.bottom + 8 > innerHeight - 40 ? r.top - 32 : r.bottom + 8) + 'px';
    current = e.target;
  }, true);

  document.addEventListener('click', (e) => {
    if (!picking) return;
    if (e.target.closest('.fb-ui')) return;
    e.preventDefault(); e.stopPropagation();
    openDialog(e.target);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (maskEl) closeDialog(true);
    else if (picking) setPicking(false);
    else if (panel.style.display === 'block') panel.style.display = 'none';
  });

  /* ---------- 评论弹窗 ---------- */
  function openDialog(el) {
    setPicking(false);
    const sel = selectorFor(el);
    let cs = {};
    try {
      const s = getComputedStyle(el);
      cs = { fontSize:s.fontSize, color:s.color, background:s.backgroundColor,
             borderRadius:s.borderRadius };
    } catch (e) {}
    const r = el.getBoundingClientRect();

    maskEl = fromHTML(`
      <div id="fb-mask" class="fb-ui">
        <div id="fb-dialog">
          <h3>这里哪里不满意？</h3>
          <div id="fb-target"><b>${describe(el)}</b><br><code>${sel}</code></div>
          <textarea id="fb-ta" placeholder="用中文随便写，例如：&#10;· 这个按钮太小了不好点&#10;· 这行日文看不懂，想加中文&#10;· 颜色太浅看不清"></textarea>
          <div id="fb-hint">写完点「保存」，可继续标下一处；全部弄完点右下角 🎯 查看清单</div>
          <div class="fb-row">
            <button class="fb-btn plain" data-act="cancel">取消</button>
            <button class="fb-btn primary" data-act="save">保存这条</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(maskEl);
    const ta = document.getElementById('fb-ta');
    ta.focus();
    maskEl.addEventListener('click', (e) => { if (e.target === maskEl) closeDialog(true); });
    $('[data-act="cancel"]', maskEl).onclick = () => closeDialog(true);
    $('[data-act="save"]', maskEl).onclick = () => {
      const comment = ta.value.trim();
      if (!comment) { ta.focus(); ta.placeholder = '写点什么再保存吧～'; return; }
      items.push({
        time: new Date().toISOString().slice(0, 19).replace('T', ' '),
        page: location.pathname,
        viewport: `${innerWidth}×${innerHeight}`,
        target: describe(el),
        selector: sel,
        html: outerSnippet(el),
        styles: cs,
        rect: { x: Math.round(r.left), y: Math.round(r.top),
                w: Math.round(r.width), h: Math.round(r.height) },
        comment
      });
      save();
      closeDialog();
      renderPanel();
      panel.style.display = 'block';
      updateBadge();
      showToast(`已记录（第 ${items.length} 条），可继续点 🎯 继续标`);
    };
  }

  function $(sel, root) { return (root || document).querySelector(sel); }

  function closeDialog(resume) {
    if (!maskEl) return;
    maskEl.remove(); maskEl = null;
    if (resume) setPicking(true);
  }

  /* ---------- 清单面板 ---------- */
  function updateBadge() {
    badge.hidden = items.length === 0;
    badge.textContent = items.length;
  }

  function renderPanel() {
    const listHtml = items.length ? items.map((it, i) => `
      <div class="fb-item">
        <span class="fb-no">#${i + 1}</span>${it.comment}
        <span class="fb-sel">${it.target} · ${it.selector}</span>
        <button class="fb-del" data-i="${i}" title="删除">✕</button>
      </div>`).join('')
      : `<div class="fb-empty">还没有记录。点下方按钮开始标记～</div>`;
    panel.innerHTML = `
      <h3>📋 反馈清单（${items.length} 条）</h3>
      ${listHtml}
      <div class="fb-row" style="margin-top:12px">
        ${items.length
          ? `<button class="fb-btn danger" data-act="clear">清空</button>
             <button class="fb-btn primary" data-act="copy">复制反馈给助手</button>`
          : `<button class="fb-btn primary" data-act="pick">开始标记</button>`}
      </div>`;
    panel.querySelectorAll('.fb-del').forEach(b =>
      b.onclick = () => { items.splice(+b.dataset.i, 1); save(); renderPanel(); updateBadge(); });
    const clearBtn = $('[data-act="clear"]', panel);
    if (clearBtn) clearBtn.onclick = () => {
      if (confirm('确定清空所有反馈？')) { items = []; save(); renderPanel(); updateBadge(); }
    };
    const copyBtn = $('[data-act="copy"]', panel);
    if (copyBtn) copyBtn.onclick = copyAll;
    const pickBtn = $('[data-act="pick"]', panel);
    if (pickBtn) pickBtn.onclick = () => { panel.style.display = 'none'; setPicking(true); };
  }

  async function copyAll() {
    const report = [
      `以下是网页反馈（${items.length} 条），每条包含：位置描述、CSS 选择器、元素片段、我的意见。`,
      '```json',
      JSON.stringify(items, null, 2),
      '```'
    ].join('\n');
    let ok = false;
    try { await navigator.clipboard.writeText(report); ok = true; } catch (e) {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = report; ta.className = 'fb-ui';
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select(); ok = document.execCommand('copy'); ta.remove();
    }
    showToast(ok ? '✅ 已复制！回到对话里直接 Ctrl+V 粘贴即可'
                 : '复制失败 —— 请截图反馈面板发给我');
  }

  /* ---------- 入口 ---------- */
  launcher.addEventListener('click', () => {
    if (picking) { setPicking(false); renderPanel(); panel.style.display = 'block'; }
    else if (panel.style.display === 'block') { panel.style.display = 'none'; setPicking(true); }
    else { renderPanel(); panel.style.display = 'block'; }
  });

  updateBadge();
  window.__cpFeedback = {
    start: () => setPicking(true),
    stop: () => setPicking(false),
    list: () => items,
    clear: () => { items = []; save(); updateBadge(); },
    exportText: () => JSON.stringify(items, null, 2)
  };
})();
