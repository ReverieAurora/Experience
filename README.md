# 机你太美 · 机器人战队经验库

静态网站，部署在 GitHub Pages。队员在网页后台（Sveltia CMS）写经验、改经验，保存后会自动提交到仓库，并在约一分钟后发布。网站本身没有运行时依赖，也没有构建框架。只有一个零依赖的 Node 脚本，负责生成检索索引。

内含 7 条示例经验、2 个示例项目和 5 条资料。示例不代表真实赛季成果、器件参数或实机验证，正式使用前可在后台删除。

## 写经验（队员）

1. 让维护者把你加为仓库协作者（Settings → Collaborators，需要 Write 权限）。
2. 打开网站右上角「写经验」，进入 `/admin/`，选择「使用访问令牌登录」。按提示在 GitHub 生成令牌并粘贴，浏览器会记住它。「使用 GitHub 登录」需要另外部署 OAuth 服务，目前没有配置。
3. 左侧选择分类，点「新建」。表单会带出该分类的功能选项和数值参数，正文已预置「需求与约束 / 方案与理由 / 不适用的情况 / 验证记录」四个小标题。图片可以直接粘贴或拖进正文。
4. 保存后自动提交并发布。要修改时，在网站文章页点「编辑这篇」，就会直接打开后台里的这篇。

每次保存都是一次 Git 提交，写错了可以在仓库历史里回退。没有编辑权限的人可以用 Issue 模板「投稿」，由维护者录入。

## 文件结构

| 位置 | 内容 |
| --- | --- |
| `docs/content/experience/<分类>/*.json` | 选型经验，一篇一个文件，文件名就是编号 |
| `docs/content/projects/*.json` | 项目记录（只做索引，完整资料放 GitBook 或 GitHub 仓库） |
| `docs/content/resources/*.json` | 资料推荐 |
| `docs/content/taxonomy.json` | 分类、功能选项、数值参数、验证程度、项目状态。网站筛选和后台表单都从这里读取，后台「站点设置」里也可以修改 |
| `docs/media/` | 后台上传的图片 |
| `docs/site.json` | 仓库名、分支和 Pages 路径（`/Experience/`）。改仓库名或绑定自定义域名时要同步修改 |
| `docs/admin/` | 编辑后台。`cms.js` 根据 `taxonomy.json` 生成后台表单 |
| `docs/assets/` | 样式、脚本、字体、图片，以及随站保存的 Markdown 解析库（marked、DOMPurify） |
| `tools/build.mjs` | 生成 `docs/data/index.json`（不提交，部署时生成） |
| `tools/serve.mjs` | 本地预览服务器 |
| `.github/workflows/pages.yml` | 推送到 `main` 后生成索引并部署 |

**新增数值参数或分类**：在后台「站点设置 → 分类与参数」里添加，刷新后台后表单里就会出现新字段。已有的 `id` 和 `key` 会被文章和分享链接引用，请不要修改。电机的数值记录的是**所选方案的实际参数**（输出轴持续扭矩、单套电机加减速器的体积和重量、标称 Kv），读者按自己的需求区间来筛选。

构建时如果某篇文章的 JSON 损坏或缺少标题，这篇会被跳过并在 Actions 日志里给出警告，其余内容照常发布。

## 本地预览

```powershell
cd D:\经验分享
node tools/serve.mjs
```

打开 `http://127.0.0.1:8080/Experience/`。这个服务器每次请求都会重新生成索引。在 Chrome 或 Edge 中打开 `/Experience/admin/`，选择「使用本地仓库」并选中本目录，就能直接编辑本地文件，刷新网站即可看到效果。

## 首次发布

1. 推送到 `ReverieAurora/Experience` 的 `main` 分支。
2. 在 GitHub **Settings → Pages → Build and deployment** 中，把 Source 设为 **GitHub Actions**。
3. 第一次的 Actions 运行完成后，网站地址为 `https://reverieaurora.github.io/Experience/`。

网站和仓库都是公开的，保存的内容会立即公开。不要写入未公开的赛季方案、私有链接或个人信息。

## 兼容旧链接

旧版的 `record.html?id=E-01`、`experience.html?category=motor&kvMin=…`、`direction=mechanical` 仍然有效。列表的网格／列表选择和深浅色偏好沿用原来的存储键。
