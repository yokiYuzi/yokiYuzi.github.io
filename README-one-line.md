# 一线 · One Line

## 写作、留言和管理

[部署与恢复指南](docs/publishing.md) 包含预览命令、Firebase 权限、GitHub App 配置和历史留言迁移。Node.js 22 与 Python 3.9 以上环境可运行下列命令。

```sh
npm ci
npm --prefix functions ci
npm run preview
```

打开 [本地写作页](http://127.0.0.1:4173/write/)，选择 Local sign in → Author。预览在隔离副本中运行，停止后清空。正式站点启用 GitHub 登录后，作者可以从账户菜单进入 /admin/ 管理文章、草稿和留言。文章页由构建脚本生成留言区，预览和上线均应使用构建结果。

## 简历与论文页

首页 [Selected research](http://127.0.0.1:4173/#research) 展示三项研究，选文和顺序在 `index.html` 的 `home-research-list` 中维护。每个问题直达论文页，All papers 打开 [Publications](http://127.0.0.1:4173/resume/#publications)。宽屏下悬停或聚焦简历中的论文标题可切换右侧预览。标有 Schematic 的图形是原理示意。JBHI 页的交互图使用原稿表 IV、X 的归一化归因值，数据与绘图在 `js/paper-attribution.js`。

- `resume/index.html` 保留论文顺序、作者、题名、出处、状态和 DOI。标题链接为 `/resume/papers/<slug>/`，新增时沿用相邻条目的标记。
- `content/papers.json` 用同一 slug 补充书目信息。用 `question` 和 `stakes` 交代问题与影响，`claim` 和 `summary` 解释贡献，`conclusion` 用一句通俗的话回答开头的问题。更新录用或发表状态时，同步检查简历条目。
- `evidence` 记录同一条件下的结果表、读法、局限与出处。用 `metric` 和 `label` 突出定量结果，定性对照图在 `js/paper-insets.js` 注册。可选的 `algorithm.steps` 逐行配对伪代码和解释。核对版本和表号，公开前检查在审稿件的可披露范围。
- 首屏动图在 `js/paper-plates.js` 与 `js/paper-physics.js` 中，输入为 0 到 1 的播放进度。
- `tools/build_site.py` 调用 `scripts/papers.mjs` 生成静态子页和站点地图。修改后重启预览，另开终端执行 `node scripts/check-papers.mjs`，用本机 Chrome 检查宽屏、手机和禁用脚本的布局。两个终端使用相同的 `PORT`，默认 4173。

## 首页设计

纯白页面上只有一条 1.5px 的绿色曲线。滚动时它依次变成信号、波、似然曲线、开环、轨道，对应首屏和四个章节。曲线用 SVG 绘制，不需要 WebGL 和 three.js。

## 主要文件

| 文件 | 作用 |
|---|---|
| `index.html` | 新首页 |
| `css/base.css` | 颜色、字体、导航、页脚。内页改版时可以直接复用 |
| `css/home.css` | 首页版式和曲线舞台 |
| `js/nav.js` | 导航：Blog 多级菜单（开启延时、关闭延时、安全三角区）、手机全屏菜单 |
| `js/home.js` | 刷新最新三篇专栏，章节靠近时显示次要链接 |
| `js/home-line.js` | 曲线引擎 |
| `js/tractatus.js` | 只改了一行：首页识别加入 `.hero-quote`，长句仍然不上首屏 |
| `js/visitor-tracker.js` | 原文件，未改，首页继续记录访客 |
| `assets/fonts/geist/Geist-Variable.woff2`、`OFL.txt` | 自托管 Geist（SIL OFL 1.1），不请求外部字体，大陆访客也能正常加载 |
| `assets/svg/one-line.svg` | 新的 favicon：黑色轨道加绿色小珠 |

## 内页（已按同一套规范改版）

| 文件 | 作用 |
|---|---|
| `css/pages.css` | 所有内页共用：页头、目录行、文章排版、简历、专栏、访客地图、留言板。只用 `base.css` 的颜色和字号；旧模板里的 `--text`、`--muted`、`--line` 等变量名在文件顶部映射到新色板，文章内联样式无需修改 |
| `js/blog.js` | Blog 按主题、Archive 按年份，渲染成与首页相同的日期行，不再显示摘要和分类标签 |
| `js/column.js` | 专栏目录同样渲染成日期行 |
| `column/posts/gongben-lun/article.css` | 工本论的专用排版，改用新色板 |

- 所有内页使用与首页相同的导航（含 Blog 两级菜单与手机全屏菜单）和页脚，标题统一 18px，去掉了玉色插图、章节编号和昼夜切换。
- `base.css` 里线宽变量改名为 `--stroke`（原 `--line`），`--line` 留给内页的分隔线颜色；`.rows/.row` 移到 `base.css`，首页和内页共用。

## 已删除

jade 首页与内页的全部旧文件：`css/style.css`、`css/jade-pages.css`、`css/jade-veil.css`、`css/home-hero.css`、`css/blog-index.css`、`css/blog-post.css`、`css/column.css`、`css/column-post.css`、`js/theme.js`、`js/theme-init.js`、`js/jade-*.js`、`js/orbital-field.js`、`js/vendor/`、`assets/jade/`、`assets/art/`、`assets/svg/jade-orbit.svg`、`README-jade-veil.md`，以及只服务旧插图的 `tools/build_home_art.mjs`、`tools/export_home_preview.py`。`design/homepage/` 和 `design/interior/` 作为历史设计稿保留。

## 内页打磨（2026-12）

- 所有内页对齐首页 12 栏网格：左边缘与导航名字一致；列表页占 1–8 栏，文章正文占 1–8 栏且不超过 720px，留言板表单 1–4 栏、留言 6–12 栏。
- `js/post.js`（所有文章页加载）：给比正文还宽的行内公式加 `is-wide`；可横向滚动的公式和表格在被截断的一侧渐隐；≥1280px 时三个及以上 h2 的长文在 10–12 栏显示目录，读到正文才出现，并高亮当前小节。
- 导航标记把“一线”带进内页（`js/nav.js` 末尾）：Archives 信号、Resume 波、Blog 似然、Visitors/Guestbook 开环、Column 轨道；悬停变回轨道。
- 首页 ≥1200px：每章文字随曲线变形淡入、上移 16px；页脚叠在最后一屏底部，最后一章与轨道同一水平中线。
- ECG 762 作业的 HW 列表从标题下移到文末，前面加“上一篇 / 下一篇”。

## 暗色模式

- 默认跟随系统（`prefers-color-scheme`）。导航栏右侧的日/月按钮可以手动切换，选择存在 `localStorage`；切回与系统一致的那一侧时会清除选择，重新跟随系统。
- `js/theme.js` 在 `<head>` 里同步加载，首屏不会先闪白再变黑。
- 颜色全部是同名变量，在 `base.css`（以及 `pages.css` 的 `--hairline`、`--danger`、`--map-land`）里各写一份暗色值：底色 `#111111`，标题 `#EDEDED`（16.1:1），正文 `#A3A3A3`（7.5:1），填充 `#1C1C1C`，绿色提亮为 `#3FB36B`（7.1:1）。绿底按钮上的文字在暗色下是深色。
- 访客地图、留言头像、文章里的方框图都改用变量，随主题变化；文章里的 MATLAB/Python 图保持白底，保证数据可读。
- 打印总是浅色。favicon 内置暗色版本。
- `visitor-tracker.js` 不再记录 localhost / 127.0.0.1 上的访问，本地预览和测试不会写入访客统计。

## 可调参数（`js/home-line.js` 顶部）

- `EASE_RATE = 7`：曲线追上滚动位置的速度，越小惯性越大。
- `STAGGER = 0.45`：变形从左到右传过去的程度，0 表示整条线同时变。
- `DRIFT = 0.1`：首屏信号的漂移速度。
- `BEAD_SPEED = 1 / 36`：轨道上小珠的速度（圈/秒）。
- `shape()` 里每种形状的幅度：信号 `0.56`、波 `0.24`、似然宽度 `0.11`、开环半径 `0.36`、轨道 `0.46 / 0.36`。

## 菜单参数（`js/nav.js` 顶部）

`OPEN_DELAY = 150`、`CLOSE_DELAY = 300`、`SWITCH_DELAY = 80`、`AIM_TIMEOUT = 400`（毫秒）。地址后加 `?triangle` 可以看到安全三角区。

## 无障碍与性能

- `prefers-reduced-motion`：不描线、不漂移、无惯性，形状在两章中点直接切换。
- 没有 JavaScript 时，首屏显示一条静态信号，其余内容完整可读。
- 只在滚动、描线或首屏漂移时绘制；只剩漂移时降到约 30fps，标签页隐藏时停止。
- 打印时隐藏曲线和导航。
