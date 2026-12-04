// Sveltia CMS configuration, generated from site.json and content/taxonomy.json so that the
// editing forms always match the categories and functions the site filters on.
(async () => {
  'use strict';
  const load = async (path) => {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  const [site, taxonomy, index] = await Promise.all([
    load('/site.node.js'), load('../content/taxonomy.json'), load('../data/index.json').catch(() => null),
  ]);
  const base = site.basePath || '/';
  const siteUrl = new URL(base, location.origin).href.replace(/\/$/, '');
  const evidenceOptions = taxonomy.evidence.map(({ id, name }) => ({ label: name, value: id }));
  const httpsPattern = ['^$|^https://', '请填写以 https:// 开头的公开地址'];
  const bodyTemplate = ['## 需求与约束', '', '', '## 方案与理由', '', '', '## 不适用的情况', '', '', '## 验证记录', '', ''].join('\n');
  const slug = '{{year}}{{month}}{{day}}-{{uuid_shorter}}';
  const commonEntry = {
    format: 'json',
    create: true,
    delete: true,
    slug,
    identifier_field: 'title',
    summary: '{{title}}',
    sortable_fields: { fields: ['date', 'title'], default: { field: 'date', direction: 'descending' } },
    preview_path: 'record.html?id={{filename}}',
  };
  const tagsField = (hint) => ({
    name: 'tags', label: '关键词标签', widget: 'list', required: false, max: 8,
    hint: hint || '每行一个。',
  });
  // Experience tags: each one is either a plain tag or a numeric tag that readers can filter by range.
  const knownRanges = (index?.rangeTags || []).map((tag) => `${tag.name}（${tag.unit}）`);
  const experienceTagsField = (category) => {
    const presets = category.rangePresets || [];
    const notes = presets.filter((preset) => preset.hint).map((preset) => `${preset.name}：${preset.hint}`);
    return {
      name: 'tags', label: '标签', label_singular: '标签', widget: 'list', required: false, max: 16, collapsed: false,
      hint: [
        '点「添加」时选择标签类型：**普通标签**只用于按标签筛选；**数值标签**带一个数值和单位，读者选中它后可以按区间筛选。',
        knownRanges.length ? `已有数值标签：${knownRanges.join('、')}。同一个参数请使用相同的名称和单位。` : '',
        ...notes,
      ].filter(Boolean).join('\n'),
      types: [
        {
          name: 'tag', label: '普通标签', description: '只用于按标签筛选，例如型号、器件或方法名', summary: '{{name}}',
          fields: [{ name: 'name', label: '标签名', widget: 'string' }],
        },
        {
          name: 'range', label: '数值标签（支持范围筛选）', description: '带一个数值和单位，读者可以按区间筛选', summary: '{{name}} = {{value}} {{unit}}',
          fields: [
            { name: 'name', label: '标签名', widget: 'string', hint: '例如 Kv、输出轴持续扭矩' },
            { name: 'value', label: '数值', widget: 'number', value_type: 'float', required: false, step: -1, hint: '只填数字。暂时不知道可以留空，留空时不参与范围筛选。' },
            { name: 'unit', label: '单位', widget: 'string', hint: '例如 rpm/V、N·m、g。无单位的参数填「无」。' },
          ],
        },
      ],
      ...(presets.length ? { default: presets.map((preset) => ({ type: 'range', name: preset.name, value: null, unit: preset.unit })) } : {}),
    };
  };
  const dateField = { name: 'date', label: '发布日期', widget: 'datetime', default: '{{now}}', required: false };
  const sampleField = { name: 'sample', label: '演示数据', widget: 'boolean', default: false, required: false, hint: '打开后条目会标为「示例」，提醒读者内容未经实测。' };
  const pinnedField = { name: 'pinned', label: '置顶', widget: 'boolean', default: false, required: false, hint: '置顶的经验在列表最顶部显示，并带有置顶标记。' };

  const experienceCollections = taxonomy.categories.map((category) => {
    const fields = [
      { name: 'title', label: '标题', widget: 'string', hint: '用一句话说清楚结论或问题，例如「空间受限时，怎么比较丝杆和同步带升降」。' },
      { name: 'summary', label: '摘要', widget: 'text', required: false, hint: '一两句话，显示在列表里。留空时自动取正文开头。' },
      {
        name: 'function', label: category.functionLabel || '功能', widget: 'select',
        options: category.functions.map(({ id, name }) => ({ label: name, value: id })),
        default: category.functions.at(-1)?.id,
      },
      experienceTagsField(category),
      { name: 'evidence', label: '验证程度', widget: 'select', options: evidenceOptions, default: 'none' },
    ];
    fields.push(
      { name: 'body', label: '正文', widget: 'richtext', default: bodyTemplate, hint: '支持标题、列表、表格、代码和图片。可直接粘贴或拖入图片。' },
      {
        name: 'links', label: '相关链接', widget: 'list', required: false, summary: '{{label}}',
        fields: [
          { name: 'label', label: '名称', widget: 'string' },
          { name: 'url', label: '地址', widget: 'string', pattern: httpsPattern },
        ],
      },
      { name: 'author', label: '作者', widget: 'string', required: false },
      dateField,
      pinnedField,
      sampleField,
    );
    return {
      ...commonEntry,
      name: `experience-${category.id}`,
      label: `${category.group} · ${category.name}`,
      label_singular: `${category.name}经验`,
      description: `选型经验 / ${category.group} / ${category.name}`,
      icon: 'article',
      folder: `docs/content/experience/${category.id}`,
      fields,
    };
  });

  const projects = {
    ...commonEntry,
    name: 'projects',
    label: '项目记录',
    label_singular: '项目',
    description: '项目卡片只做索引。完整的开发和交接资料放在 GitBook 或 GitHub 仓库。',
    icon: 'deployed_code',
    folder: 'docs/content/projects',
    fields: [
      { name: 'title', label: '项目名称', widget: 'string' },
      { name: 'summary', label: '简介', widget: 'text', hint: '一两句话说明项目做什么。' },
      { name: 'season', label: '赛季', widget: 'string', required: false, hint: '例如 2026' },
      { name: 'area', label: '领域', widget: 'string', required: false, hint: '例如 电控 / 固件' },
      { name: 'status', label: '状态', widget: 'select', options: taxonomy.projectStatus, default: taxonomy.projectStatus[0] },
      { name: 'reuse', label: '可复用部分', widget: 'text', required: false },
      tagsField('每行一个。'),
      { name: 'docs', label: '项目文档（GitBook 等）', widget: 'string', required: false, pattern: httpsPattern },
      { name: 'repository', label: 'GitHub 仓库', widget: 'string', required: false, pattern: httpsPattern },
      { name: 'body', label: '补充说明', widget: 'richtext', required: false, hint: '可选。交接注意事项、已知问题等。' },
      dateField,
      sampleField,
    ],
  };

  const resources = {
    ...commonEntry,
    name: 'resources',
    label: '资料推荐',
    label_singular: '资料',
    icon: 'menu_book',
    folder: 'docs/content/resources',
    preview_path: undefined,
    fields: [
      { name: 'title', label: '名称', widget: 'string' },
      { name: 'area', label: '方向', widget: 'string', hint: '例如 机械、控制、硬件 / 电源' },
      { name: 'kind', label: '类型', widget: 'string', hint: '例如 教材与课程、开发文档、在线设计工具' },
      { name: 'publisher', label: '来源', widget: 'string', required: false },
      { name: 'summary', label: '推荐理由', widget: 'text' },
      { name: 'url', label: '地址', widget: 'string', pattern: ['^https://', '请填写以 https:// 开头的公开地址'] },
      dateField,
    ],
  };
  delete resources.preview_path;

  const settings = {
    name: 'settings',
    label: '站点设置',
    description: '修改后刷新后台即可看到新表单。已有的编号（id）会被已发布的经验和分享链接引用，请不要改动，只修改名称。',
    icon: 'tune',
    files: [{
      name: 'taxonomy',
      label: '分类与参数',
      file: 'docs/content/taxonomy.json',
      format: 'json',
      fields: [
        {
          name: 'categories', label: '经验分类', widget: 'list', summary: '{{group}} · {{name}}',
          fields: [
            { name: 'id', label: '编号', widget: 'string', pattern: ['^[a-z0-9-]+$', '小写字母、数字和 -'], hint: '同时是内容文件夹名。创建后不要修改。' },
            { name: 'name', label: '名称', widget: 'string' },
            { name: 'group', label: '所属方向', widget: 'string', hint: '例如 机械、控制、硬件。同一方向的分类会归在一起。' },
            { name: 'functionLabel', label: '功能筛选的名称', widget: 'string', hint: '例如 机构功能、控制目标' },
            {
              name: 'functions', label: '功能选项', widget: 'list', summary: '{{name}}',
              fields: [
                { name: 'id', label: '编号', widget: 'string', pattern: ['^[a-z0-9-]+$', '小写字母、数字和 -'] },
                { name: 'name', label: '名称', widget: 'string' },
              ],
            },
            {
              name: 'rangePresets', label: '新建时预填的数值标签', widget: 'list', required: false, summary: '{{name}}（{{unit}}）',
              hint: '在这个分类新建经验时，标签里会预先放好这些数值标签，作者只需填数值。',
              fields: [
                { name: 'name', label: '标签名', widget: 'string' },
                { name: 'unit', label: '单位', widget: 'string' },
                { name: 'hint', label: '填写说明', widget: 'string', required: false },
              ],
            },
          ],
        },
        {
          name: 'evidence', label: '验证程度', widget: 'list', summary: '{{name}}',
          hint: '按可信度从高到低排列。',
          fields: [
            { name: 'id', label: '编号', widget: 'string', pattern: ['^[a-z0-9-]+$', '小写字母、数字和 -'] },
            { name: 'name', label: '名称', widget: 'string' },
          ],
        },
        { name: 'projectStatus', label: '项目状态', widget: 'list' },
      ],
    }],
  };

  CMS.registerPreviewStyle('./preview.css');
  await CMS.init({
    config: {
      load_config_file: false,
      backend: {
        name: 'github', repo: site.repo, branch: site.branch || 'main',
        // The gateway (server/) handles "使用 GitHub 登录". Without it (site.oauth false), only
        // token sign-in is offered so a button that cannot work is not shown.
        ...(site.oauth ? { base_url: location.origin, auth_endpoint: 'oauth/cms/auth.node.js' } : { auth_methods: ['token'] }),
        // Route GitHub API calls through the gateway when api.github.com is hard to reach.
        ...(site.apiProxy ? { api_root: `${location.origin}/gh/api/v3`, graphql_api_root: `${location.origin}/gh/api/graphql` } : {}),
      },
      site_url: siteUrl,
      display_url: `${siteUrl}/`,
      logo: { src: `${base}assets/img/mark.svg` },
      media_folder: 'docs/media',
      public_folder: `${base}media`,
      collections: [...experienceCollections, projects, resources, settings],
    },
  });
})().catch((error) => {
  document.body.textContent = `后台配置读取失败：${error.message}`;
  console.error(error);
});
