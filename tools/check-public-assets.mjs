import assert from 'node:assert/strict';

const origin = new URL(process.env.SITE_ORIGIN);
const files = [
  ['/assets/js/reactions.js', 'rfn.throws.'],
  ['/assets/js/pitfall.js', 'lastLaunch'],
  ['/assets/js/pages/experience.js', 'loadCounts'],
  ['/editor/app.js', 'experience-dialog'],
  ['/editor/vendor/vditor/dist/js/i18n/zh_CN.js', 'VditorI18n'],
  ['/editor/editor.css', '.writing-head'],
  ['/assets/css/site.css', '.type-links'],
];

for (const [path, marker] of files) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(new URL(path,origin), { signal:AbortSignal.timeout(15000) });
      assert.equal(response.status,200,path + ' HTTP ' + response.status);
      const mime = response.headers.get('content-type') || '';
      assert.match(mime,path.endsWith('.css') ? /text\/css/i : /(?:java|ecma)script/i,path);
      assert.ok((await response.text()).includes(marker),path + ' did not serve the expected version');
      console.log('Verified',path);
      break;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise(resolve => setTimeout(resolve,3000 * attempt));
    }
  }
}
