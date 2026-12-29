# 家谱 · 本地离线族谱 + 登录保护的在线固定链接

纯前端、零依赖的家谱 / 族谱应用：录入、编辑、照片、导入导出在本机浏览器完成（IndexedDB）。可把完整家谱**加密后**发布到自己的 GitHub 仓库，由 GitHub Pages 提供固定链接：打开链接先看到**登录界面**，输入访问账号与密码后才能看到真实家谱并继续在线编辑、保存与发布。

- **固定链接（登录后查看 / 编辑）**：`https://<用户名>.github.io/family-tree/`
- **访客只读脱敏页（可选公开）**：`https://<用户名>.github.io/family-tree/published.html`
- **仓库**：`https://github.com/<用户名>/family-tree`

## 在线访问与发布的数据流

| 文件 | 内容 | 谁能看到 |
| --- | --- | --- |
| `data/secure.json` | 完整真实家谱（含姓名、照片、备注、生平、精确日期）经 **PBKDF2-SHA256（21 万次）+ AES-GCM-256** 加密后的密文；不保存账号与密码明文 | 任何人都能下载密文，但只有知道**访问账号 + 密码**的人能解密 |
| `data/published.json` | 固定使用最强脱敏的只读副本（化名编号、性别、十年段年份） | 公开，供 `published.html` 只读展示 |

- 打开固定链接 → 显示登录门；**未登录时页面不渲染任何家谱数据**。
- 登录成功后，在浏览器内解密并载入编辑器；可直接修改成员、关系等，点顶栏 **保存**（仅本机）或 **保存并发布**。
- **记住账号与密码**：勾选后凭据保存在本机浏览器，下次打开自动登录；不勾选仅在当前标签页会话保存。侧栏「退出登录」可清除。
- 「保存并发布」用当前访问账号与密码重新加密完整家谱并上传，同时更新脱敏副本；固定链接随即更新（GitHub Pages 约 1–2 分钟生效）。
- 在线端首次发布需要在「发布设置」中粘贴一次 GitHub 令牌（仅保存在该浏览器 localStorage）。
- 「发布设置 → 修改账号 / 密码」会立即用新密钥重新加密并发布 `data/secure.json`，旧账号密码随即失效。

> ⚠️ 初始加密数据只包含示例家谱。首次登录后请尽快修改访问账号与密码，再发布你的真实数据；密码不会写入仓库，遗忘后无法找回（只能清空 `data/secure.json` 后重新发布）。

## 功能

| 模块 | 说明 |
| --- | --- |
| 世系图 | 围绕中心成员呈现上溯 / 下延世代，含配偶、分类着色与图例，可平移缩放、导出 SVG / PNG；**男（蓝）/ 女（玫红）/ 未详（灰）/ 配偶（金色旗标 + 金边）** 固定分色，新增「性别」分类维度与身份图例；窄屏自动保留可读缩放并可左右拖动 |
| 成员资料 | 出生地 / 籍贯、逝世地支持**省 → 市 → 区县三级下拉**（内置全国 34 个省级、342 个地级、3056 个县级名称，完全离线）与**手动输入**两种方式，可随时切换且兼容旧数据；支持照片、字号、排行、职业、生平、备注与可信度 |
| 成员名录 | 成员档案、排行标注（长子 / 次女…）、搜索与筛选 |
| 家庭关系 | 以家庭组为单位展示婚姻、亲子关系，支持图谱核查与规范化 |
| 称谓查询 | 推算任意两位成员之间的亲属称谓与关系路径 |
| 层级录入 | 类思维导图的逐级录入，一次生成成员与关系 |
| 数据备份 | 完整 JSON、口令加密备份（PBKDF2 + AES-GCM）、GEDCOM 7.0 导入导出 |
| 脱敏与外传闸门 | 逐字段脱敏并预览，确认后才允许导出 |
| **保存与发布** | 「保存」写入本机；「保存并发布」加密真实家谱 + 更新脱敏副本并上传 GitHub，固定链接需登录访问 |
| **在线登录门** | 账号 + 密码解锁；可记住账号密码自动登录；退出登录清除本机凭据 |

## 本地运行

Windows 下双击 `启动家谱.bat`（需要本机有 Python 3），或执行：

```bash
python start.py            # 默认 http://127.0.0.1:8765
python start.py 8765 --open
```

`start.py` 只监听 `127.0.0.1`，响应头带 `Cache-Control: no-store`；页面内置 Service Worker（联网优先 + 离线回退），在浏览器中可离线使用。本地调试在线登录门可访问 `http://127.0.0.1:8765/index.html?online=1`。

## 发布到 GitHub（一次性配置）

1. **推送代码**：双击 `推送到GitHub.bat`（或由开发者通过 Git Data API 上传），仓库公开、`main` 分支、仓库根目录部署。
2. **启用 GitHub Pages**：仓库 `Settings → Pages → Build and deployment` 选择 `Deploy from a branch`，分支 `main`、目录 `/ (root)`；或在应用「发布设置」点「启用 GitHub Pages」。
3. **配置发布设置**：
   - 本地端（`http://127.0.0.1:8765`）：填写仓库所有者、仓库名、分支、Fine-grained PAT（仅授权该仓库，Contents 与 Pages 为 `Read and write`），以及**在线访问账号 / 密码**（用于登录固定链接并加密线上数据）。
   - 在线端（`https://<用户名>.github.io/family-tree/`）：登录后进入「数据备份 → 保存与发布 → 发布设置」，仓库主人 / 仓库 / 分支已按地址自动预填，只需粘贴一次令牌；访问账号密码沿用当前登录凭据。
4. **保存并发布**：核对脱敏结果后确认，应用先写 `data/secure.json`（密文），再写 `data/published.json`（脱敏副本）。GitHub Pages 首次部署约需 1–2 分钟。

之后每次修改，顶栏「保存并发布」上的金色圆点表示「有未发布的本地修改」。

## 脱敏规则（公开副本 `data/published.json`）

发布时固定使用最强脱敏，不可逐项关闭；输出采用**字段白名单**，不依赖原始对象的其余字段：

| 字段 | 公开副本中的处理 |
| --- | --- |
| 姓名 `name` | 替换为 `成员001`、`成员002`…（按成员顺序编号） |
| 字号 `courtesyName` | 清空 |
| 出生 / 逝世年份 | 向下归整至十年（如 1948 → 1940），删除月、日与日期形式 |
| 出生地 / 逝世地 / 籍贯 | 移除 |
| 职业、生平 `bio`、备注 `note` | 移除 |
| 子女排行 `birthRank`、标签 `tags` | 移除 |
| 照片 `photo` | 移除（公开副本不含任何图片数据） |
| 关系起止日期、地点、备注 | 移除 |
| 来源 `sources` | 不发布 |
| 保留字段 | 成员 `id`、化名、性别；关系 `id`、`type`、`from`、`to`、`subtype`、`confidence`；族谱标题、中心成员 `rootId`、发布时间、脱敏报告 |

公开页 `published.html` 只渲染上述数据：卡片不带编辑 / 删除 / 添加按钮，页面中不存在任何写入入口，CSP 为 `default-src 'none'; connect-src 'self'`。

## 隐私与安全

- 编辑端 CSP：`default-src 'none'; connect-src 'self' https://api.github.com`，仅允许在「保存并发布」时访问 GitHub REST API，未引用任何 CDN、字体、统计或第三方脚本。
- 加密：PBKDF2-SHA256（210000 次迭代，16 字节随机盐）+ AES-GCM-256（12 字节随机 IV）；账号与密码共同参与密钥派生，仓库不保存账号或密码。
- 发布令牌、访问账号密码、记住的登录凭据仅存于本机浏览器 `localStorage`（键名 `ft.publish.config`、`ft.online.cred`），不进入仓库、不进入导出文件；公共电脑上使用后请「退出登录」并「清除令牌」。
- 本机数据存于 IndexedDB（库名 `family-tree-local`）；「保存」动作额外记录一次手动保存时间与修订记录。

## 目录结构

```
index.html            编辑端入口（在线托管时显示登录门）
published.html        公开只读脱敏页
manifest.webmanifest  PWA 清单
sw.js                 Service Worker（缓存 family-tree-local-v14，联网优先 + 离线回退）
css/style.css         视觉系统与全部样式
js/db.js              IndexedDB 封装与示例数据
js/gedcom.js          JSON / GEDCOM / 加密 / 脱敏
js/secure.js          在线加密（PBKDF2 + AES-GCM）与登录门
js/place-data.js      省 / 市 / 区县名称数据（离线内嵌）
js/place.js           地点选择组件（三级下拉 + 手动输入）
js/tree-style.js      世系图布局计算（分类与性别身份配色）
js/render.js          卡片、连线、图例渲染（含只读卡片模式）
js/tree-canvas.js     画布平移缩放
js/tree-editor.js     画布内快捷编辑
js/tree-export.js     SVG / PNG 导出
js/editors.js         成员 / 关系 / 确认等弹窗
js/publish.js         加密发布引擎 + GitHub Contents API + 发布界面
js/published.js       公开只读页渲染
js/app.js             编辑端主逻辑
js/mindmap.js         层级录入
data/secure.json      加密后的完整家谱（需访问账号密码解密）
data/published.json   公开脱敏副本（公开只读页的数据源）
start.py              仅监听 127.0.0.1 的本地静态服务
启动家谱.bat          双击启动本地服务并打开浏览器
推送到GitHub.bat      一键把项目推送到你的 GitHub 仓库
```
