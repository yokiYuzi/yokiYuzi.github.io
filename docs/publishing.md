# One Line 发布、迁移与恢复

网站固定为 [yokiyuzi.github.io](https://yokiyuzi.github.io/)，发布仓库为 [yokiYuzi/yokiYuzi.github.io](https://github.com/yokiYuzi/yokiYuzi.github.io) 的 `master` 分支。GitHub Pages 托管静态文章。Firebase Authentication 处理可选的 GitHub 登录，Cloud Functions 校验作者身份、读写 Realtime Database 和提交文章。读者无需登录即可留言。

**先在本地体验。** 第 2 节开始涉及云端操作、数据库权限和可能产生的费用。只想预览时完成第 1 节即可。

## 1. 本地预览与测试

在仓库根目录使用 Node.js 22、npm 和 Python 3.9 以上版本。以下命令适用于 macOS 和 Linux。

```sh
npm ci
npm --prefix functions ci
npm run preview
```

打开终端显示的地址，默认是 <http://127.0.0.1:4173/>。保留数字地址，预览只接受此回环主机。端口冲突时可用 `PORT=4174 npm run preview`。

- 不登录，分别打开两篇文章，确认留言各自独立。选择 Reader 验证署名、回复、编辑自己的留言和权限。选择 Author 试写博客、专栏、编辑旧文和管理留言。
- 预览使用临时文件副本、内存数据库和模拟登录。发布只重建本地副本。按 Ctrl+C 退出，测试数据和发布记录随进程结束而失效。预览跳过 Live Photo 转码，无法检验真实 OAuth、云端规则和 GitHub 权限。
- `npm run assets` 生成的 `vendor/` 可以重建。请勿直接把仓库根目录作为公开站点，尤其不要暴露 `functions/`、私钥或备份。

完整验证使用 Python 3.13、带 HEVC/x265 与 zscale 支持的 FFmpeg 和 ffprobe，与 [发布工作流](../.github/workflows/pages.yml) 对应。

```sh
npm run assets
npm test
npm --prefix functions test
python3.13 -m venv .venv-livephotos
source .venv-livephotos/bin/activate
python -m pip install -r tools/requirements-livephotos.txt
python -m unittest discover -s tests -v
python tools/build_site.py --output _site
```

输出目录须为空或尚不存在。下次构建可指定新的临时目录。只验证文章时，在安装网站依赖并生成资源后运行 `python3 tools/build_site.py --skip-livephotos --output .local-site`。生产工作流保留完整转码。

### 浏览器和数据规则测试

开启本地预览后，另开一个终端，在仓库根目录运行。测试将使用本机 Chrome 在临时副本内发文和留言。手动试用前重启预览可清空测试内容。

```sh
node scripts/check-comments.mjs
node scripts/check-publishing.mjs
```

使用本地 Firebase Realtime Database 模拟器可以另行核查访客写入权限、私有节点隔离、留言分页和草稿版本冲突。测试只接受 IPv4 回环地址。未启动模拟器时，默认的函数测试跳过这一项。

```sh
firebase emulators:start --only database --project demo-one-line
# 在另一终端中使用模拟器显示的端口
FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 node --test functions/test/rules-local.test.js
```

## 2. 核对云项目、费用与备份

1. 在 Firebase 控制台查明现有数据库所属项目和默认实例。当前访客地图、计数以及旧留言板指向 `private-cv-web-default-rtdb.firebaseio.com`。函数使用部署项目的默认数据库。更换项目需同时迁移数据，并更新 [访客统计](../js/visitor-tracker.js)、[地图](../visitors/index.html) 和 [旧留言板兼容代码](../guestbook/index.html)。
2. [部署 Cloud Functions 需要 Blaze 方案](https://firebase.google.com/docs/functions/get-started)。确认费用可接受后再关联结算账户。[设置预算提醒](https://firebase.google.com/docs/projects/billing/avoid-surprise-bills)，留意函数调用、数据库存储和下载、构建与密钥费用。提醒本身不会阻止继续计费。函数设置了最多 1 个实例，匿名流量仍会消耗资源。
3. 安装 [Firebase CLI](https://firebase.google.com/docs/cli)。仓库已有 [firebase.json](../firebase.json)，无需重新执行初始化。以下命令中的 `PROJECT_ID` 换成已验证的项目 ID。确认实例匹配后再备份。

```sh
npm install --global firebase-tools
firebase login
firebase projects:list
PROJECT_ID='替换为实际的项目ID'
firebase database:instances:list --project "$PROJECT_ID"
umask 077
BACKUP="$(mktemp -d "$HOME/one-line-backup.XXXXXX")"
firebase database:get / --project "$PROJECT_ID" > "$BACKUP/database-before.json"
python3 -m json.tool "$BACKUP/database-before.json" > /dev/null
git rev-parse HEAD > "$BACKUP/local-revision.txt"
```

4. 在 Realtime Database 的 Rules 页将**当前已发布规则**另存到备份目录，记下最近一次成功上线的 Pages 提交、函数版本与配置。检查完整导出能读到预期节点。加密保存备份，勿提交到 Git。也可启用 [Realtime Database 定期备份](https://firebase.google.com/docs/database/backups)。
5. 检查现有项目是否还有其他客户端、数据库路径或同名函数 `api`。CLI 部署会[覆盖现有数据库规则](https://firebase.google.com/docs/cli#partial_deploys)。如项目共用，先合并必要的其他路径规则，并检查根级授权不会放开私有数据。

## 3. 分开设置读者登录与作者发布

可以先开放匿名留言。此时只需 `COMMENT_SALT`、默认数据库、新规则和 `BLOG_API_URL`，无需 GitHub 凭据。等 GitHub 登录提供商和授权域配置完毕后，再添加 `FIREBASE_WEB_CONFIG` 并重建 Pages。作者发布还需要 GitHub App 和本人 UID。

| 用途 | 去哪里设置 | 授权范围 |
| --- | --- | --- |
| 读者与站长登录 | Firebase Authentication 的 GitHub provider 和对应 GitHub OAuth App | 识别登录用户，访客无需仓库写权限 |
| 站长发布 | 独立 GitHub App 与 Firebase Secret Manager | 仅安装到此仓库，允许提交文章并读取部署状态 |
| 站长身份 | 函数的 `OWNER_UID` | 仅匹配一个经 Firebase 验证的 GitHub 用户 UID |

### 登录

在同一 Firebase 项目添加 Web App。进入 Authentication 启用 GitHub，按 [Firebase GitHub 登录指南](https://firebase.google.com/docs/auth/web/github-auth) 注册 OAuth App，把 Firebase 显示的完整回调地址填入 Authorization callback URL，通常形如 `https://项目ID.firebaseapp.com/__/auth/handler`。把 OAuth Client ID 和 Client Secret 填回 Firebase，保存。在 Authentication 的 Authorized domains 加入 `yokiyuzi.github.io`。

### 发布

[注册 GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)，关闭不需要的 webhook。仓库权限只开 Contents 读写、[Actions 读取](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)及自动附带的 Metadata 读取。使用 [Install App](https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app) 只选择 `yokiYuzi.github.io`。记录 App ID 和 [Installation ID](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)，[生成 PEM 私钥](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps)保存在仓库外。

当前 [GitHub 客户端](../functions/src/github.js) 使用 [createCommitOnBranch](https://docs.github.com/en/graphql/reference/commits#createcommitonbranch) 向 `master` 提交。检查现有分支保护与仓库规则是否允许该 App 提交。若要求所有更改必须走 PR，现有发布接口会失败，需先解决授权或改用 PR 发布流程。不要为此关闭全仓保护。

## 4. 首次切换数据库与旧留言

**先完成备份，并安排一次短暂的留言维护窗口。** 新规则会停止浏览器直接读写留言。新函数上线前，原站点的留言板可能暂时不可用。先完成本节的旧数据清理，再允许新后端写入。已经切换到新版的站点请跳过旧数据清理。

[database.rules.json](../database.rules.json) 默认拒绝直接读写。仅旧版访客统计的 `locations`、`recents`、`total` 保留公开读取和受约束的写入。留言、审核、投票、限速、草稿与上传数据只能通过后端访问。先在控制台规则模拟器验证访客无法直读或改写这些私有路径。另检查它们是否存在旧版未知数据，尤其是 `drafts`、`uploads`、`comments`、`myComments`、`counts`、`limits` 和 `hidden`，防止把历史客户端写入的数据当作可信记录。

```sh
firebase deploy --only database --project "$PROJECT_ID"
firebase database:get /guestbook --project "$PROJECT_ID" > "$BACKUP/guestbook-final.json"
```

若没有历史留言，跳过下面两条迁移命令。若有历史留言，仅对刚导出的 `/guestbook` 节点运行[离线清理工具](../tools/sanitize_guestbook.py)。工具不会访问数据库或覆盖现有文件。

```sh
python3 tools/sanitize_guestbook.py "$BACKUP/guestbook-final.json" "$BACKUP/guestbook-clean.json"
```

逐条核对旧 ID、昵称、正文、时间、点赞总数与自愿分享的地点。工具丢弃 UID、投票者、回复关系、隐藏标记等浏览器曾可伪造的字段。旧留言不会获得站长徽标。若旧记录确实需要隐藏，请先在私有副本中单独留存并从待导入文件排除，避免重新公开。异常记录会让脚本停止，保留原件并在副本中核实修正。不要对新后端产生的留言运行这个脚本。

若清理前后的 JSON 内容、类型、记录 ID 完全一致，**跳过写回**。

**下一条命令会整体替换指定项目的 `/guestbook` 节点。** 仅在确认备份、目标实例、节点、输出内容和记录数正确，并且维护期间没有新留言写入后执行。核对 CLI 提示后再确认。

```sh
firebase database:set /guestbook "$BACKUP/guestbook-clean.json" --project "$PROJECT_ID"
```

## 5. 部署函数并配置网站

仅启用留言或读者登录时，省略以下三个变量和发布私钥。启用发布时，在 `functions/.env` 写入下列[非密钥参数](https://firebase.google.com/docs/functions/config-env)。两个数字 ID 必须同时提供。首次部署尚未取得站长 UID 时，可暂时省略 `OWNER_UID`，无人拥有作者权限。只有配置了发布应用并核实本人 UID 后，才能管理和发布文章。

```dotenv
OWNER_UID=替换为本人Firebase用户UID
GITHUB_APP_ID=替换为数字AppID
GITHUB_INSTALLATION_ID=替换为数字InstallationID
```

在仓库根目录执行以下命令。按提示为 `COMMENT_SALT` 设置由密码管理器生成的独立高强度随机值，用于匿名限速及投票标识。私钥文件路径按实际修改。密钥通过 [Secret Manager](https://firebase.google.com/docs/functions/config-env#secret_parameters) 绑定到函数，不放入网页、Git、Actions 变量或 `.env`。

```sh
# 仅启用发布时需要下行
firebase functions:secrets:set GITHUB_PRIVATE_KEY --data-file "$HOME/secure/publisher.pem" --project "$PROJECT_ID"
firebase functions:secrets:set COMMENT_SALT --project "$PROJECT_ID"
firebase deploy --only functions:api --project "$PROJECT_ID"
```

初次迁移可先设置 `PRIVATE_ROLLOUT=true`，部署私有 HTTPS 函数，在切换规则并校验旧数据后移除此设置，重新部署函数以允许公开调用。业务接口仍会校验身份。

函数配置见 [functions/src/index.js](../functions/src/index.js)。它运行在 `us-central1`，使用 Node.js 22，接受来自正式站点的跨域请求。匿名留言要求浏览器能够访问 HTTPS 入口，后台继续校验登录凭据和 UID。记录 [CLI 部署成功后输出的完整函数 URL](https://firebase.google.com/docs/functions/http-events)，无须另加 `/session` 等路径。

在 GitHub 仓库的 Settings → Secrets and variables → Actions → Variables 中[添加两个仓库变量](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)。两者会被写进公开的 `vendor/config.js`。

| 名称 | 内容 |
| --- | --- |
| `FIREBASE_WEB_CONFIG` | 从同一项目 [Web App 配置](https://firebase.google.com/docs/projects/learn-more#config-files-objects) 中提取的单行 JSON，例如 `{"apiKey":"…","authDomain":"项目ID.firebaseapp.com","projectId":"项目ID","appId":"…"}` |
| `BLOG_API_URL` | 上一步的 HTTPS 函数 URL，包含部署结果给出的完整路径 |

仅使用 [Firebase Web API key](https://firebase.google.com/docs/projects/api-keys) 和公开设置。只提供 `BLOG_API_URL` 时，文章和全站留言板均支持匿名留言，隐藏登录。仅提供 Web 配置而没有 API 地址会令构建失败。两项均为空时没有登录入口、文章留言不可用，旧留言板会尝试直接访问数据库。迁移后请保留 API 地址，切勿为恢复旧界面而开放数据库。

1. 在 Settings → Pages → Build and deployment → Source 选择 [GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。确认工作流和站点代码已合入 `master`。若变量在上次部署后才设置，进入 Actions → Build and deploy website → [Run workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)，选择 `master`。
2. 打开正式网站，以站长的 GitHub 账号登录。进入 Firebase Authentication → Users，核实该账号的 GitHub 提供方和身份，复制其 **Firebase UID**。不要依据昵称或第一条注册记录授权。将 `OWNER_UID` 设为这个值，重新执行 `firebase deploy --only functions:api --project "$PROJECT_ID"`，退出后重新登录。
3. 打开 `/articles.json` 和 `/revision.txt`，核对文章开关及上线提交。分别检查匿名读者、普通账号和作者权限。先用私有草稿验证保存与恢复，再发布可公开的内容。在 Actions 成功且线上版本对应后才算上线。文章清单在函数实例内缓存 30 秒，页面缓存还可能额外延迟。

## 6. 正常使用与故障恢复

- 作者从账户菜单进入 `/write/` 和 `/admin/`。新文保存到 `content/{blog|column}/{slug}/metadata.json` 与 `index.md`，旧文按原 HTML 内容块更新。HW10–12 的 Word 原件校验仍生效，正文更正放在报告外。未发布草稿和待用附件保存在数据库，发布后正文和引用的附件进入 Git。撤回只停止网站展示，Git 历史、已发布附件和数据库留言仍可能保留。不要给无关新文章复用旧路径。
- **登录后没有作者权限**。核对 Firebase 项目、GitHub provider、登录域名和 `OWNER_UID`，确认修改参数后已重新部署函数。若凭据泄露，先撤销对应 GitHub App 私钥或 OAuth 密钥，再更新 Secret Manager 或登录提供方配置。更新函数密钥后需要重新部署引用它的函数。
- **发布出现 409**。保留当前草稿，重新加载最新版，比较并合并修改。若提交超时或返回异常，先检查仓库提交记录和 Actions，再决定是否重试。不要强推覆盖他人修改。
- **Git 已有提交，网页尚未更新**。先检查工作流日志、分支、Pages 来源和部署环境审批。仅部署步骤失败可重跑。代码或内容有误时修复后提交，或对目标提交执行 `git revert <提交SHA>`，检查差异并按项目流程合入 `master`，随后核对 `/revision.txt`。回滚静态站点不会自动回滚数据库或函数。
- **后端或数据异常**。暂停写入，再备份故障现场。使用已验证版本的函数及相应依赖重新部署。规则回滚前检查旧规则不会公开新数据，并通过规则模拟器验证。恢复留言时先在隔离项目验证备份，按需恢复受影响节点和对应计数、用户索引，保留备份后新增的数据。不要用全库旧快照直接覆盖生产数据。

## 7. 写作与留言

- 在文章页点 Edit，或在 Posts 找到文章。新建文章默认采用 Vditor 即时渲染。工具栏可切到所见即所得、Markdown 源码和分屏。用 `$x^2$` 与 `$$...$$` 输入数学公式，Preview 使用与发布相同的渲染器。新文中的原始 HTML 按文字显示。
- 点击标题下的日期和分类行设置栏目、语言、分类、摘要、网址、日期和留言开关。日期用于文章展示和排序，按 Publish 即提交。网址发布后固定，已删除文章的网址也不能重新使用。
- 提交后 GitHub Pages 会重新构建网站，通常需要几分钟。编辑器核对线上目录和正文的更新时间后才显示 Published。离开编辑器后，可以到 Posts 查看。Awaiting deployment 表示公开目录尚未更新，等 Open 出现后即可查看，期间无需重复提交。若长时间没有变化，检查 [部署记录](https://github.com/yokiYuzi/yokiYuzi.github.io/actions)。本地预览只显示 Local preview updated。
- 旧专栏的小节标题改名后，原本同名的纯文字目录项会跟随更新。单独撰写的简称和带格式的目录项保持原样。
- 支持拖放、剪贴板和文件选择器。可上传 JPEG、PNG、WebP、GIF、PDF 与 DOCX，每个文件最多 7 MiB，一次发布最多 15 MiB 新附件。待发布文件保存在私有草稿区，只有文中引用的文件会提交到仓库。
- 停止输入约 1.2 秒自动保存，也可用 Command/Ctrl + S。出现 Saved 再关页。在 Posts → More → History 中选择旧版本，预览后再发布可创建恢复提交。旧文编辑器支持按节修改文字或 HTML，原有锚点、样式和图集受到保护。
- Withdraw 把文章移到 Withdrawn，Republish 可以恢复。删除源文件前需再次输入文章 ID。与 Word 原件同步的三篇报告支持撤回和勘误。
- 每条留言最多 1000 字符，可填写昵称或留空。署名用户可以在 My comments 找到讨论，在原文中编辑或删除自己的留言。匿名发布不关联账户。作者可在文章下隐藏留言，并在 Moderation 中恢复。评论接口按账户或网络标识限速，短期重复内容会被拒绝。全站留言簿的位置共享默认关闭，访客地图仍沿用独立的统计流程。
