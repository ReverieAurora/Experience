# 经验库前端

本地开发使用 Node 22 与 npm ci，运行 npm run preview。预览和热铁盒部署均使用 tools/frontend.mjs 生成三个独立入口。修改前端源码后重新启动预览。npm run build 生成索引并检查类型，npm run test:retiehe 验证部署产物和本地工作流。可通过 CHROME_PATH 指定浏览器后运行 node tools/test-review-preview.mjs --chrome 验证真实页面。

- 浏览入口 browse.tsx 用 React Router 管理五个旧地址，保留页面外壳。构建时提取各 HTML 的 main、标题与摘要，首次打开仍能使用原地址。站内切换无需获取另一份 HTML。页面模块在 mount 内绑定交互，离开时用 signal 释放监听器并阻止迟到的异步结果写入当前页面。
- 写作和管理入口通过 workspaces.tsx 管理栏目和面板。Vditor、草稿、模板和后台表单保留已有 DOM 逻辑。管理面板切换时一直挂载，避免丢失文件选择。
- docs/assets/js/archive.js 用 TanStack Query 在当前文档内去重并缓存索引和文章 60 秒。原有登录校验和服务端权限检查保留。其他标签页只收到缓存失效通知。仓库发布到站点有部署延迟，必要时用页头刷新。
- 热铁盒会重写静态资源地址。各入口独立打包，保持编辑器资源与普通阅读分离。直接用静态文件服务器打开 docs 不能运行此分支。

## 交互约定

沿用站点的黑白灰、队徽和现有排版。借鉴 [Oil UX](https://github.com/oil-oil/oil-ui/tree/main/skills/oil-ux) 的中断恢复原则，栏目切换保留筛选，阅读返回恢复位置，读取失败可原位重试。选中反馈在控件上完成，正文不再重复整页淡入。

列表与网格使用 [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass/tree/eb79ea775ff7f099145a2731c4468dc756337fbf/src/components/liquid-glass) 的 GlassTabs 和关联源码，许可见 glass/LICENSE。引擎创建 WebGL2 上下文时要求无明显性能风险，减少动态效果或强制色彩模式下禁用透镜。半透明选中色与轨道底色混合后传入着色器，动画结束隐藏画布。Tailwind 只扫描该组件，不引入全局重置。其他玻璃表面继续使用 tools/glass 中的现有适配。
