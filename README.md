# 家谱 · 本地离线族谱

纯前端、零依赖的家谱 / 族谱应用：录入、编辑、照片、导入导出全部在本机浏览器完成（IndexedDB，无账号、无后端）。可选把**脱敏副本**发布到自己的 GitHub 仓库 `data/published.json`，由 GitHub Pages 提供一条**固定的只读链接**。

- 只读脱敏页（固定链接）：`https://<用户名>.github.io/family-tree/published.html`
- 应用根入口：`https://<用户名>.github.io/family-tree/`（托管在 `*.github.io` 时自动跳转到只读页；在地址后加 `#edit` 可打开编辑端）

## 功能

| 模块 | 说明 |
| --- | --- |
| 世系图 | 围绕中心成员呈现上溯 / 下延世代，含配偶、分类着色与图例，可平移缩放、导出 SVG / PNG |
| 成员名录 | 成员档案、排行标注（长子 / 次女…）、搜索与筛选 |
| 家庭关系 | 以家庭组为单位展示婚姻、亲子关系，支持图谱核查与规范化 |
| 称谓查询 | 推算任意两位成员之间的亲属称谓与关系路径 |
| 层级录入 | 类思维导图的逐级录入，一次生成成员与关系 |
| 数据备份 | 完整 JSON、口令加密备份（PBKDF2 + AES-GCM）、GEDCOM 7.0 导入导出 |
| 脱敏与外传闸门 | 逐字段脱敏并预览，确认后才允许导出 |
| **保存与发布** | 「保存」只写本机；「保存并发布」先保存本机，再把脱敏副本写入 GitHub 仓库并更新固定链接 |

## 本地运行

Windows 下双击 `启动家谱.bat`（需要本机有 Python 3），或执行：

```bash
python start.py            # 默认 http://127.0.0.1:8765
python start.py 8765 --open
```

`start.py` 只监听 `127.0.0.1`，响应头带 `Cache-Control: no-store`；页面内置 Service Worker（联网优先 + 离线回退），在浏览器中可离线使用。

## 发布到 GitHub（一次性配置）

1. **推送代码**：双击 `推送到GitHub.bat`，按提示输入 GitHub 用户名；若仓库不存在，脚本会打开 GitHub 新建页面，确认仓库名为 `family-tree`、可见性 `Public`、不勾选 README，创建后回到脚本继续。首次推送会通过 Git Credential Manager 弹出浏览器登录。
2. **启用 GitHub Pages**：在应用内「数据备份 → 保存与发布 → 发布设置」中点击「启用 GitHub Pages」，或手动在仓库 `Settings → Pages → Build and deployment` 选择 `Deploy from a branch`，分支 `main`、目录 `/ (root)`。
3. **填写发布设置**：在应用内填入仓库所有者、仓库名、分支与 GitHub 访问令牌（Fine-grained PAT，Repository access 只选该仓库，Permissions → Contents 为 `Read and write`，如需在应用内启用 Pages 再加 Pages 的 `Read and write`）。
4. **保存并发布**：核对脱敏结果后确认，应用会把脱敏副本写入 `data/published.json`，固定链接随即更新。GitHub Pages 首次部署约需 1–2 分钟。

之后每次修改数据，顶栏「保存并发布」按钮上的金色圆点表示「有未发布的本地修改」；点击并确认即可更新线上只读页。

## 脱敏规则（公开副本）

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
- 发布令牌仅存于本机浏览器 `localStorage`（`ft.publish.config`），只发往 `api.github.com`，不进入仓库、不进入导出文件；公共电脑上使用后可在「发布设置」中「清除令牌」。
- 本机数据存于 IndexedDB（库名 `family-tree-local`）；「保存」动作额外记录一次手动保存时间与修订记录，便于追溯。

## 目录结构

```
index.html            编辑端入口
published.html        公开只读脱敏页
manifest.webmanifest  PWA 清单
sw.js                 Service Worker（缓存 family-tree-local-v12，联网优先 + 离线回退）
css/style.css         视觉系统与全部样式
js/db.js              IndexedDB 封装与示例数据
js/gedcom.js          JSON / GEDCOM / 加密 / 脱敏
js/tree-style.js      世系图布局计算
js/render.js          卡片、连线、图例渲染（含只读卡片模式）
js/tree-canvas.js     画布平移缩放
js/tree-editor.js     画布内快捷编辑
js/tree-export.js     SVG / PNG 导出
js/editors.js         成员 / 关系 / 确认等弹窗
js/publish.js         脱敏发布引擎 + GitHub Contents API + 发布界面
js/published.js       公开只读页渲染
js/app.js             编辑端主逻辑
js/mindmap.js         层级录入
data/published.json   最近一次发布的脱敏副本（公开只读页的数据源）
start.py              仅监听 127.0.0.1 的本地静态服务
启动家谱.bat          双击启动本地服务并打开浏览器
推送到GitHub.bat      一键把项目推送到你的 GitHub 仓库
```
