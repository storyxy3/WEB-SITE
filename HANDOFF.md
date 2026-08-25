# Colorful Palette 图鉴项目 — 交接文档

> 更新：2025-08-24（第七轮：反馈小部件落地 + 5 条用户反馈整改完成）｜ 用途：新会话继续开发时的完整上下文

## 项目目标

建立一个**纯收录型**网站（图鉴/档案），收录 Colorful Palette Store
（https://colorfulpalette-store.jp/ ，プロジェクトセカイ 官方商店）售卖的商品。
**不做购买功能**（无价格、无购物车）。単品/random 商品不收录（只是 BOX 的单件购买页）。
**特典信息保留**（BOX特典、角色名是商品的一部分）。SAMPLE 水印不要保留。

## 关键资产位置

| 路径 | 内容 |
|---|---|
| `Z:\cp-catalog\index.html` | 网站初稿（单文件，已验收风格） |
| `Z:\cp-catalog-resources\` | 本地商品图片资源库（不进入 Git，站点经 `RESOURCE_BASE` 读取） |
| `Z:\cp-catalog-resources\draft-full.png` | 初稿整页截图（不进入 Git） |
| `/home/storyxy3/cp-analysis/` | 工作目录：抓取数据+测试脚本 |
| `cp-analysis/rendered.html` | 首页全渲染 DOM（1MB，Vue 渲染后） |
| `cp-analysis/list1.html` | 商品列表页第1页全渲染 DOM |
| `cp-analysis/cf_products.json` | 首页80个商品卡的 HTML 片段 |
| `cp-analysis/sample_products.json` | 16个商品样本（图URL+名称+价格） |
| `cp-analysis/frutiger-aero-patch.css` | 原站换肤补丁（副产品，已完成验证） |
| `/mnt/c/Users/Administrator/Desktop/A.md` | **Cloudflare 凭证**：第1行=Account ID，第2行=API Token（用完要提醒用户撤销） |

## Cloudflare Browser Run API（已验证可用）

```
POST https://api.cloudflare.com/client/v4/accounts/{ACC}/browser-rendering/{endpoint}
Header: Authorization: Bearer {TOK}
端点: /content /screenshot /markdown /scrape /links /pdf
- /content:  body={"url":"...","gotoOptions":{"waitUntil":"networkidle2","timeout":60000}}
- /scrape:   body={"url":"...","elements":[{"selector":".xxx"}]}  ← 字段名是 elements 不是 selectors
- /screenshot: fullPage 要包在 "screenshotOptions":{"fullPage":true}
- 限流：约每20秒1个请求，并发会撞 2001 Rate limit
- 本机有 chromium (/usr/bin/chromium) + puppeteer-core（装在 cp-analysis/），
  公开页面直接本地抓更快，不占 API 额度
```

## 目标站技术要点

- EC SaaS：official-goods-store.jp（RENI 系），shop_id=552
- 商品列表是 **Vue 3 客户端渲染**（RN-ui-* 组件），curl 裸抓拿不到，必须无头浏览器
- 列表分页：autopager，**共 42 页**（maxpage=42），下一页 URL 模式 `/v2/product/list/?p=N`
- 商品详情 URL 模式：`/v2/product/detail/SK-XXXXXXX`（BOX 带 `-NS` 后缀）
- 商品卡 class：`.RN-ui-product-list__item`，图在 `.RN-ui-gallery-inner-image`
- 商品图带 SAMPLE 斜向水印（官方预览图自带）→ 需要处理：找无水印变体或接受
- 列表页内嵌 API：`https://api.official-goods-store.jp/v2/products?shop_id=552&tag_codes=...`
  ← **重要线索：可能直接调这个 JSON API 就能拿全量数据，不用爬 HTML！优先试这条**

## 网站风格定案（已验收）

- **Frutiger Aero Light**：天空→水面渐变背景、玻璃拟态卡片、瓷釉高光、纯 CSS 气泡
- 深蓝已退场：文字 `#2e6577` 青绿，按钮 `#7dd8f8→#3cb4e4` 浅水渐变
- 字体：M PLUS 1（正文）+ Zen Maru Gothic（标题圆体）
- 徽章系统：vol 系列标签（水色）、予約（浅蓝）、BOX特典（薄荷绿+虚线特典卡显角色名）
- 页脚声明：非公式ファンメイドアーカイブ、无販売・購入機能

## 已完成（2025-08-24 更新）

1. ✅ **JSON API 直连成功，爬虫方案废弃**：
   `https://api.official-goods-store.jp/v2/products?shop_id=552&offset=N`
   - 分页参数是 **offset**（每页固定 20），curl 直接可用、无鉴权、无 CORS
   - 全量 501 个商品已抓取 → `cp-analysis/products-all.json`
2. ✅ 过滤単品/ランダム（183 个）→ 保留 318 个（BOX 204 + 通常 114）
   → `cp-analysis/catalog-keep.json`（字段：productId/code/title/price/isBox/
     labels/soldout/url/images/tags/comment）
3. ✅ pi Edge 浏览器扩展：`~/.pi/agent/extensions/edge-browser/`（8 个 edge_* 工具，
   CDP 经 Windows netsh portproxy 172.22.32.1:9222 桥接，专用 profile C:\cp-edge-profile）
4. 数据质量：全部有 tags（92 种，注意含「通常販売商品」等非角色标签，tag_code
   CPS-T-### 才是角色）、全部有图、0 售罄

## 设计文档

`Z:\cp-catalog\DESIGN.md` v1.0：信息架构、数据模型+派生字段、Frutiger Aero
tokens 冻结、页面规格、图片管线、里程碑 M1-M6。

## 已完成（2025-08-24 第二轮）

5. ✅ **图片全部落地**：1591 张 → `Z:\cp-catalog-resources\img\{code}\{n}.{jpg|png}`（172MB，零失败）；
   缩略图 480×480 webp → `Z:\cp-catalog-resources\img-thumb\`（45MB）。脚本：
   `cp-analysis/download-images.mjs` / `make-thumbs.mjs`（可重跑断点续传）
6. ✅ 网站设计文档 DESIGN.md 完成
7. 📌 **定位变更：目标受众是中文用户**，UI 将引入大量中文词汇（日文数据保留原文，
   中文作为辅助标签/翻译层），实现时在 DESIGN.md 基础上加 i18n 约定

## 已完成（2025-08-24 第三轮）

8. ✅ **M3 完成**：`build-data.mjs` → `data/products.json`(1.9MB) + `meta.json`
   - 修复 tokutenChar 正则 bug（原 `[］]]` 永不匹配）→ 规则改为「特典付き［X］」才提特典，
     其余括号内容存入新字段 `variant`（团体名/メインビジュアル等变体标注）
   - tokutenChar 112 个 / variant 182 个
   - 类别词表从 12 扩到 19 类，「その他」56→15（剩余为オードトワレ、うちわ等真杂项）
   - searchText 现含 category；meta.volList 按数字升序
   - 数据质量：318 条全部有本地图，225 条多 slide，0 缺图
9. 📌 **M5 取消**（用户决定）：SAMPLE 水印保留，不做无水印变体对比

## 已完成（2025-08-24 第四轮）— M4 框架完成

10. ✅ **数据层修复**（改了 `cp-analysis/build-data.mjs` 并重跑）：
    - JSON 保留逻辑路径 `img-thumb/{code}/{n}.webp`；前端由 `RESOURCE_BASE` 统一映射到同级资源目录
    - 角色列表去污染：只有 `CPS-T-001~099` 算角色（100+ 是缶バッジ等运营标签），现在正好 26 人
    - updatedAt 改取源文件 mtime
11. ✅ **app.js 重写**（`Z:\cp-catalog\assets\app.js`，约 280 行）：
    - 筛选状态唯一真源 `state`，UI/URL 双向同步：`?q=&cat=&vol=&char=&r=1&b=1&s=1`，刷新/分享不丢
    - 弹层 hash 同步：`#SK-XXXXXXX`，pushState 入栈，**浏览器后退可重开弹层**，Esc/遮罩关闭
    - 修了旧版 bug：弹层翻页 index 在 filtered/products 两个列表间错乱 → 改为按 code 查找
    - 修了经典坑：`addEventListener("click", closeModal)` 会把事件对象当 viaHash 参数（真值）导致关闭时不清 hash → 必须包箭头函数
    - 卡片 tabindex/role/aria-label、chip 键盘 Enter/空格、弹层焦点管理
12. ✅ Edge 实测全部通过：搜索/类别/角色/复选筛选、URL 恢复、hash 直链、后退重开、
    键盘 ←→ 翻商品、图廊切换、空结果占位、缩略图加载正常
13. 📌 **中文化暂缓**（用户决定）：`i18n-待填表.md` 保持待填状态，UI 暂时中日混排；
    数据字段不变，后续加 i18n 层即可（建议 assets/i18n.js + app.js 里 t() 辅助函数）

## 已完成（2025-08-24 第五轮完结）— SEGA PLAZA 入库

14. ✅ **M4 打磨**：
	- index.html：meta description + OG 全套 + theme-color + 🫧 SVG favicon；弹层 aria-labelledby
	- `cp-catalog-resources/og-cover.png`（1200×630，不进入 Git）。⚠️ 部署时 og:url/og:image 要换正式域名绝对地址（HTML 里有 TODO）
	- app.js：弹层 **focus trap**、卡片 **Enter/空格** 打开、图廊**预加载**相邻大图

15. ✅ **SEGA PLAZA 数据入库完成**（`cp-analysis/sp-build.mjs`，幂等可重跑）：
	- **CP 318 + SP 381（prize 124 + goods 257）= 699 件** → `data/products.json`
	- SP 图片全部落地：`cp-catalog-resources/img-sp/{code}/NN.webp`（64MB，1000px）+ `img-sp-thumb/`（9.8MB），0 失败
	- SP 字段：`source:"sp"` + 新增 `releaseDate`（登场日，db2 现成）+ `detailUrl`（segaplaza 详情页）
	- code 规则：`SP-{id}`（prize 自带字母前缀如 SP-B122245，goods 数字 id 如 SP-G…实际为 SP-120119）
	- 角色提取：db2 关键词 + 标题引号内世界观角色名（“ステージのセカイの鏡音リン”→鏡音リン），
	  归一到 CP 的 CPS-T 代码；**坑：作品名 feat. 初音ミク 会子串误匹配 → FR_RE 排除作品名关键词**
	- **角色代码是 CPS-T-007～032**（不是 001 起）；单元简称（レオニ/ビビバス等）归一到正式名
	- 分类扩到 24 类（新：カプセルトイ/キーホルダー/クッション/フィギュア/マスコット）；系列 246、vol 41
	- 无角色 SP 41 件（套装/联名等，正常）；6 个无图 prize 是未发售非プロセカ商品，无关
16. ✅ **UI 适配双源**：
	- filters-2 加「収録源」下拉（URL 参数 `src=cp|sp`）；卡片/弹层加 **PLAZA 徽章**（.b-sp 蓝色）
	- 「通常販売のみ」排除 SP（景品不销售）；弹层新增 **登場日** 行 + **セガプラザで見る↗** 外链
	- 裸 CDP 实测全过：点卡开弹层/大图加载(1000px)/缩略图 40/40/图廊翻页/商品翻页/Esc/hash 清理

### ⚠️ Edge 自动化大坑（下次会话必读）

**后台标签页会被 Edge 冻结**：visibilityState=hidden 的 tab 事件循环被暂停——同步 JS 照样能跑、
DOM 读写正常，但 **所有事件（含 addEventListener 后手动 dispatchEvent）不触发、setTimeout 永不回调**。
症状极具迷惑性（看起来像代码坏了，实际页面自己的点击也全部无效）。

- 诊断探针：`d=document.createElement('div');d.addEventListener('x',()=>f++);d.dispatchEvent(new Event('x'));f` → 0 = 冻结
- 解法：用裸 CDP `Target.createTarget` 开新 tab（新 tab 是活的）→ 在新 tab 上测试；
  或关掉冻结 tab。edge_* 工具可能仍挂在旧「active tab」上，用探针确认后再测
- 裸 CDP 模板见本会话用法：GET /json 拿 webSocketDebuggerUrl → Runtime.evaluate（node22 自带 WebSocket）

## 已完成（2025-08-24 第六轮）— 可视化反馈小部件

17. ✅ **用户可视化反馈方案完成**（`assets/feedback.js`，index.html 已引入）：
	- 用法：点右下角 🎯 → 反馈模式悬停高亮任意元素 → 点击写评论 → 清单面板「复制反馈」→ JSON 粘贴给助手
	- 每条记录：时间/page/viewport/中文位置描述/CSS 选择器/元素 HTML 片段/computed styles/rect/comment
	- 数据存 `localStorage('cp-feedback')` 刷新不丢；支持单条删除/清空/badge 计数/toast 提示；Esc 逐层退出
	- 选择器生成规则：优先 #id，过滤 `.fb-*` 自身类，nth-of-type 消歧，兜底 tagName
	- 调试接口：`window.__cpFeedback`（start/stop/list/clear/exportText）
	- ⚠️ 实现注意：所有 UI 都是 body 下**顶层元素**（.fb-ui 类），不要嵌套包装——否则会被自己的 hover 高亮逻辑选中

## 已完成（2025-08-24 第七轮）— 首批用户反馈整改

18. ✅ **反馈小部件收到 5 条反馈，全部落实**：
	- ① Header：最终形态 = 页面顶部**静态通栏**（非 sticky，下滑滚走即消失）；中间试过 sticky 胶囊/贴顶常驻均被否
	- ② Hero 卡整块删除（stats 面板随之移除，renderStats 只更新 footer 更新日）
	- ③ 类别筛选改为 `details#cat-drop` 下拉：summary 显示「カテゴリ: 当前值」，面板**在文档流内展开**把下方内容往下推（非悬浮）；选中后自动收起；syncControls 同步 #cat-current
	- ④ 筛选项大裁撤：予約のみ/収録源/通常販売のみ/BOX特典のみ 全部下架，只剩 シリーズ+キャラ 两个下拉；state 缩为 {q,cat,vol,char}，URL 参数只保留 q/cat/vol/char（src/r/s/b 已废弃）
	- ⑤ 弹层简介 #m-comment 删除（sanitize 函数一并移除），详情页后续改造
	- ⚠️ 被裁掉的筛选逻辑如需恢复：数据字段（isReserve/source/soldout/tokutenChar）都还在 products.json，只需加回 UI + state + applyFilters 条件
	- Edge 实测：类别选中收起/URL 同步/vol 组合筛选/搜索防抖/弹层开关 全部通过

## 已完成（2025-08-25 第十轮）— 三源合一 + 日期排序

26. ✅ **三渠道合并（CP/PLAZA/animate 不再分开）**：
	- 侧边栏只剩 ホーム + カテゴリ（三源类目并集，47 类，ja 排序）；SP 的 プライズ/グッズ 二级下架
	- 路由简化为 `#/{cat}/{product}`、`#/all`、`#/`（ホーム）；旧链接兼容：`#/cp|sp|an[/…]` 跳过渠道段、
	  `#/char/{code}` 转为 char 筛选、`#/SK-x` 裸 code 直开弹层
	- state 缩为 {q, char, unit, cat, all, product}；查询串 `?q=&char=&unit=`（vol/src/kind 废弃）
	- 首页重做：hero + ユニット/キャラ/カテゴリ 三组胶囊云（点胶囊直接出筛选结果）
	- 渠道徽章（.b-sp/.b-an）删除；弹层**商品コード行删除**（用户定：合并后商品ID无用）
	- 卡片新增 date-tag；弹层発売日行 = releaseDate || anRelease（SP 叫登場日）；外链按 URL 主机动态标「セガプラザ/アニメイトで見る」
27. ✅ **推出日期排序**（sortByRelease，app.js 内纯前端）：
	- SP/AN 用现成 releaseDate；CP 无日期 → 有 anRelease 用之（95件锚点），
	  其余按 CP 商店新着順（数组原序）在锚点秩之间**线性插值**出估算日期（首锚前外推、末锚后鈇定，
	  同值靠稳定排序保持新着順）；全列表降序 = 三源按日期交织，实测首尾正确
	- parseDateNum 兼容 `2024-09-13`/`2026-11 下旬`/`2026-9-下旬` 等写法（上/中/下旬→5/15/25）
	- ⚠️ 锚点与商店秩有 11% 逆序（再販分等），插值只是估算，弹层不展示推定日期（只展示有据可查的）
28. ✅ **vol（シリーズ）筛选删除**：工具栏改为 ユニット + キャラ 两个下拉（数据字段 vol/series 保留，卡片 series-tag 保留）
29. ⚠️ **大坑：replaceState/pushState 只传 `#fragment` 时会按相对 URL 规则保留旧查询串**——
	清空筛选后 `?q=...` 清不掉。修法：syncQueryURL/go(replace) 必须写全 `location.pathname + queryStr() + hash`
30. ⚠️ Edge 冻结 tab 大坑再次验证：edge_* 工具会挂在冻结 tab 上，裸 CDP `/json/new` 开的新 tab 才是活的；
	测试脚本 `cp-analysis/cdp-run.mjs`（Runtime.evaluate + awaitPromise 模板）

## 已完成（2025-08-25 第十一轮）— 相同物品合并

31. ✅ **SP↔AN 去重合并**（`cp-analysis/merge-dups.mjs`，幂等，原地写回 products.json + .bak 备份）：
	- 严格归一化标题匹配（NFKC + 去【】前缀/［］变体/予約/特典/還元版字样 + 去标点空白）→ 29 对全部 1:1，零多对一
	- 主条目 = SP（保 SEGA 官方图）；AN 侧只挂链接：alsoAt:["an"] + anUrl/anRelease/anPd，AN 条目删除
	- **总数 1612 → 1583**（CP 318 / SP 381 / AN 884）
	- 调查结论：CP↔SP 标题零重叠；CP 特典付き[-NS]↔無印是不同 BOX 字母（A/B/C），**无重复对**；
	  唯一假阳性家族 = CP BOX 整盒 vs AN 按单元拆卖（サンリオ クリアファイル），已排除不合并
	- 特典冲突规则（用户定）：保留有特典一方图 —— CP↔AN 挂载在 an-build 已优先 -NS 目标，本轮无需额外处理
32. ✅ **弹层多渠道链接合并展示**（#m-links 容器，替换原单 #m-link）：
	- CP 条目 → 「CP Store で見る」（URL 按 code 构造 /v2/product/detail/{code}）；
	  detailUrl → 「セガプラザで見る」；anUrl → 「アニメイトで見る（再販）」；全部并排 chip 样式
	- ⚠️ AN 独立条目的 detailUrl 也指 animate，label 必须按主机名判断（/animate/ 测试），且 anUrl 与 detailUrl 去重
	- ⚠️ python http.server 启发式缓存：改完 app.js 后浏览器可能不重新拉，测试时换 query 参数 cache-bust
	- 被合并掉的 AN code 直链不再可达（openModalByCode 静默返回 false，无报错）
	- 实测：SP挂载双链接/CP挂载双链接/AN独立单链接/SP独立单链接/回归（类目计数218、角色11件、排序、重置）全过

## 本地测试环境

- `cd /mnt/z && python3 -m http.server 8777` → http://localhost:8777/cp-catalog/（必须从共同父目录启动，才能读取同级资源库）
- Edge 调试：pi 的 edge_* 工具已接好；截图存 `cp-analysis/m4-home.png`

## 已完成（2025-08-24 第八轮）— Deep Lagoon 重设计 + 侧边栏/面包屑导航

19. ✅ **视觉 v3「Deep Lagoon × Frutiger Aero」**：蓝白渐变退场，改为水面亮青→深海蓝绿纵向渐变
	+ 光柱（god rays，body::before 多层 linear-gradient，screen 混合）+ 深处微光斑（.aurora）+ 气泡 + 噪点；
	顶栏/侧边栏/工具栏 = 深色玻璃浮岛（--dg-* token），商品卡/弹层 = 亮玻璃反衬
20. ✅ **IA 重构（参考 pjsk.moe）**：
	- **侧边栏**层级树：ホーム / CP Store（すべて+19类）/ SEGA PLAZA（すべて+プライズ+グッズ）/ キャラ（26人），
	  分组可折叠、active 自动展开高亮；移动端 ≤1080px 变抽屉（body.nav-open + .scrim）
	- **顶栏**：☰ + 面包屑 `{气泡图标}/xx/xx/xx` + 搜索（保留）；**每一级 crumb 都有下拉菜单切同级**
	  （单例浮层 #crumb-menu，fixed 定位在按钮下方，点空白/Esc 关）
	- **路由模型（hash）**：`#/{src}/{cat|kind}/{product}` 或 `#/char/{code}/{product}`，
	  弹层是路径最后一级（`#/cp/缶バッジ/SK-xxx`）；q/vol 仍走 `?q=&vol=`；旧 `#/SK-xxx` 兼容
	- SP 二级用 labels 字段（プライズ 124 / グッズ 257）
	- 弹层翻页 replaceState 不灌历史；关闭 pushState（后退可重开，行为保留）
21. ✅ 实测通过：直链/侧边栏联动/面包屑三级下拉/角色切换/弹层路径追加与回退/SP 过滤（381件）/缶バッジ（109件）
	- ⚠️ 曾有 bug：crumb-menu 菜单项未绑 click → 已修（#crumb-menu 委托监听）
	- ⚠️ eval 测试时 hashchange 是异步的，断言要等下一拍（真实点击无碍）

22. ✅ **反馈整改（第八轮追加）**：
	- 根气泡改为纯「回首页」按钮（无下拉；之前带 L1 下拉被否）；层级切换只靠各级 crumb 自己的下拉
	- **导航主界面**：路由 #/ 时显示（renderHome），替代商品网格——hero 玻璃面板 + CP/SP 两张入口大卡
	  （含件数/プライズ・グッズ细分）+ 26 角色胶囊云；toolbar/grid-wrap 在首页隐藏
	  （⚠️ hidden 属性会被 display:flex 覆盖，需 .toolbar[hidden]{display:none}）
	- ⚠️ edit 工具多段编辑是原子性的：一段 oldText 不匹配则全部不落盘

## 已完成（2025-08-25）— animate 数据掠夺

23. ✅ **animate-onlineshop.jp プロセカ页（aid=14501）全量抓取**：
	- 页面无反爬，curl 直出；分页参数必须带全套 `nd[]=7&ss=8&sl=0&pageno=N`（裸 pageno 无效）
	- ⚠️ 站点会间歇性断连（curl 000 / node fetch failed），重试+退避可兜底；
	  ⚠️ node fetch 需 `dns.setDefaultResultOrder("ipv4first")` 否则连接超时
	- **1009 件**（26 页，末页 9 件，0 重复）→ `cp-analysis/animate-items.json`
	  字段：pd/title/url/image/price/stock/category/release/flag
	- 标题自带分类前缀【グッズ-スタンドポップ】等，可直接映射 category
	- 与现有 CP/SP 目录标题零重叠 = 纯增量；78% 是 2026 年发售商品
	- 图片 1009/1009 零失败 → `cp-catalog-resources/img-an/{pd}.jpg`（231MB，原图）+ `img-an-thumb/{pd}.webp`（28MB，480px）
	- 脚本：`scrape-animate.mjs`（幂等可续跑）/ `download-animate-images.mjs`；页面缓存 `an-pages/`
24. 📌 待做：animate 作为第三数据源（source:"an"）接入 build-data + 站点
	（分类从【】前缀映射；stock 状态可映射徽章；price 不展示；需定 code 规则如 AN-{pd}）

25. ✅ **animate 入库 + 三源合并（第九轮）**：
	- `an-build.mjs`：animate 1009 件 → 严格归一化标题匹配 CP（不用模糊匹配，vol.30 会误配 vol.3）
	- **重合策略（自决）**：匹配上 → 挂到 CP 条目（alsoAt:["an"] + anUrl/anPd/anRelease/anReissue），
	  CP 特典付き[-NS] 优先作挂载目标（A店表记不含特典角色，CP 侧信息更全）；未匹配 → 新建 source:"an" / code:"AN-{pd}"
	- 结果：**96 条重合挂载（其中特典付き 34）+ 913 条 AN 新规 = 1612 件**（CP 318 / SP 381 / AN 913）
	- 分类从【】前缀 + 关键词双路映射（PREFIX_MAP 兑底），47 类；⚠️ CATEGORY_RULES 的そ の他 fallback 会短路前缀映射，
	  必须把 fallback 移出规则表在函数末尾处理；FR 正则要兼容半角 ！；Vol.1959 等商品编号需限 vol≤99
	- UI：アニメイト橙色徽章 .b-an、侧边栏/面包屑/首页三卡、弹层挂载提示「アニメイトでも販売」+ 外链
	- 路由 #/an[/分类][/商品]；applyFilters 的 src 判断已改为 p.source === state.src（旧三元会误过滤）
	- ⚠️ edit 工具多段编辑非原子：部分段落会静默落盘，改完必须 grep 验证
	- 库存/价格字段按用户要求不入库

## 已完成（2025-08-25 第十二轮）— 画廊补全 + 弹层丝滑 + 合并复核

33. ✅ **animate 画廊补全**：排查结论——CP/SP 图数与商店完全一致，缺口只在 AN 源：详情页有
	2~4 张图（a.swipe[rel=gallery]），当时只从列表页抓了第1张。已补齐：
	- 抓全部 1009 详情页（缓存 an-detail-pages/{pd}.html）→ an-gallery-map.json；多图商品 499 个
	- 新增下载 759 张 → `cp-catalog-resources/img-an/{pd}_{n}.jpg` + `img-an-thumb/{pd}_{n}.webp`（第1张仍是无后缀旧文件）
	- 回写 products.json：444 个条目补全，615 张新图入库；23 个无画廊数据的条目维持单图
	- 脚本：an-gallery-fast.mjs / an-img-fast.mjs（分片并发、秒级返回、断点续传）+ an-gallery-update.mjs（幂等回写）
34. ✅ **弹层开关不再重建网格**：app.js 加 filterSig() 签名比对，只有筛选条件真变才 applyFilters()
	重建网格；开关弹层/翻商品时 DOM 原地不动，无图片重载闪烁。裸 CDP 实测：开/关/翻页节点引用不变、筛选变化仍正确重建
35. ✅ **合并完整性复核**：verify-merge.mjs 全过；发现 9 组漏网真重复（同商品再販被收两条：
	SP ふわぷちマスコット 6 组 2024→2026 再贩 + AN アクリルスタンド 3 组）→ merge-residual.mjs 按「保留最新」合并
	**总数 1583 → 1574**（CP 318 / SP 375 / AN 881）。剩余 65 组归一化重复合部甄别为合法变体
	（BOX 字母/盤種/サイズ/ポイント還元版等），保留不动。⚠️ merge-residual.mjs 若未来重跑全管线需在最后执行
	- 备份链：products.json.bak（merge-dups）→ .bak2（merge-residual 前）→ .bak3（画廊回写前）
36. ⚠️ **经验**：长批量任务别硬等——拆成分片脚本（argv offset/count）并行发，秒级返回可随时重跑；
	animate 对 node fetch 偶发 terminated/fetch failed，curl 往往能成；并发写同一 JSON 有覆盖风险 →
	从缓存文件全量重建 map 更可靠

## 下一步（新会话从这继续）

1. **中文化**：按 `i18n-待填表.md` 补全翻译 → 建 i18n 层；商品标题保留日文原文
   - 补充候选：被合并删除的 SP/AN 再販旧条目在 `cp-catalog-resources/img-sp/`、`img-an/` 里留有孤儿图片（无害，部署前可清）；23 个 AN 条目详情页无画廊图维持单图
2. M6：部署（待服务器；源码 = cp-catalog，商品图片 = cp-catalog-resources；二者需保持同级目录；
   记得换 og:url/og:image 绝对地址）
3. 打磨候选：SP 的 プライズ/グッズ 区分若要恢复可走 labels 字段加回筛选；
   og-cover.png 还是旧版蓝白风，部署前重做；DESIGN.md 的 IA 章节已过时（第十轮合并后以 HANDOFF 为准）；
   merge-dups.mjs 若未来重跑全管线，需在 an-build.mjs 之后执行

## 已完成（2026-08-25）— 特供版后台

37. ✅ **资源与源码物理分离 + GitHub 双分支**：
	- 商品图片和 OG/预览图移动到同级 `/mnt/z/cp-catalog-resources/`（约 803MB，不进 Git）
	- 源码 `/mnt/z/cp-catalog/` 约 17MB；远端 `storyxy3/WEB-SITE`，特供分支 `special-edition`
	- 前端 `RESOURCE_BASE` 统一把 JSON 中的逻辑图片路径映射到同级资源目录
38. ✅ **i18n 商品分类补全**：`i18n-待填表.md` 已列出当前数据的全部 47 类，并与 `meta.json`/`products.json` 核对
39. ✅ **特供版管理后台**：`special-edition/`（Node.js 22 标准库 + `node:sqlite`，零第三方运行依赖）
	- 分类编排：47 类拖拽/上下移动/显隐/恢复默认/保存，前台通过可选 `/api/categories` 应用；静态站 API 404 时回退原排序
	- 审查报告：创建、列表、状态更新、删除；SQLite 文件 `special-edition/data/admin.db` 已忽略
	- Spec 中心：`special-edition/SPEC.md` 含功能规格、架构设计、数据库设计、API 接口设计、初始审查与验收标准
	- 启动：`cd /mnt/z/cp-catalog && node special-edition/server.mjs` → 图鉴 `http://127.0.0.1:8780/`，后台 `/admin/`
	- 自动化：`node --test special-edition/test.mjs`；覆盖分类保存/校验和审查报告 CRUD
40. ✅ **商品级可视化分类**：后台新增“商品分类”模块，1574 件商品均以图片卡片模块展示
	- 搜索商品名/代码；按分类、CP/SP/AN 来源、是否人工分类筛选；48 件分页
	- 每件商品可直接选择现有 47 类之一，显示原分类与“人工分类”状态，并可一键恢复
	- SQLite `product_category_overrides` 只保存差异；原 `products.json` 不改写
	- 特供服务器在 `/data/products.json` seam 合并覆盖，分类计数和图鉴前台实时使用有效分类；普通静态站仍读原始数据
41. ✅ **自定义多级分类与后台汉化**：分类配置由固定 47 类升级为可维护目录树
	- 可创建中文分类并选择任意合法上级；后台按层级缩进展示，支持改名、换父级、同级排序和显隐
	- 47 个原始日文分类保留为只读来源名，可直接修改中文显示名；商品前台使用完整分类路径
	- 分类树阻止循环和同级重名；原始分类不可删除，自定义分类有子项或在用商品时拒绝删除
	- 旧 `admin.db` 启动时自动迁移，保留已有顺序、显隐和商品覆盖
