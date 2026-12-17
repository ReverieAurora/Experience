import assert from 'node:assert/strict';

const origin = new URL(process.env.SITE_ORIGIN);
const files = [
  ['/assets/js/reactions.js', 'rfn.throws.'],
  ['/assets/js/pitfall.js', 'lastLaunch'],
  ['/assets/browse.js', 'rfn.throws.'],
  ['/editor/app.js', 'experience-dialog'],
  ['/editor/vendor/vditor/dist/js/i18n/zh_CN.js', 'VditorI18n'],
  ['/editor/editor.css', '.writing-head'],
  ['/assets/css/site.css', '.type-links'],
];

async function verify(files, origin) {
  const errors = [];
  for (const [path, marker] of files) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(new URL(path,origin), { signal:AbortSignal.timeout(15000) });
        const mime = response.headers.get('content-type') || '';
        if (response.status !== 200) throw Error('HTTP ' + response.status);
        if (!(path.endsWith('.css') ? mime.includes('text/css') : mime.includes('script'))) throw Error('unexpected MIME ' + mime);
        if (!(await response.text()).includes(marker)) throw Error('unexpected version');
        break;
      } catch (error) {
        if (attempt === 2) errors.push(path+' '+error.message);
        else await new Promise(resolve => setTimeout(resolve,2000*(attempt+1)));
      }
    }
  }
  return errors;
}

try {
  const errors = process.argv.includes('--chrome')
    ? await checkBrowser()
    : await verify(files,origin.href);
  for (const message of errors) console.error('::error::'+message);
  assert.deepEqual(errors,[]);
  console.log('Verified public assets',files.map(([file])=>file));
} catch (err) {
  console.error('::error::'+err.message.split('\\n')[0]);
  throw err;
}

// Load resources from the same origin and document context as real readers.
// Chrome is preinstalled on the hosted runner. No accounts or cookies are required.
async function checkBrowser() {
  const {spawn} = await import('node:child_process');
  const {mkdtemp} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const {tmpdir} = await import('node:os');
  const {once} = await import('node:events');
  const profile = await mkdtemp(join(tmpdir(),'experience-assets-'));
  const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', [
    '--headless=new','--no-first-run','--disable-gpu','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank',
  ],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  let socket;
  const timeout = setTimeout(()=>chrome.kill(),180000);
  try {
    const endpoint = await new Promise((resolve,reject)=>{
      chrome.once('error',reject);
      chrome.once('exit',()=>reject(Error('Chrome stopped before startup')));
      chrome.stderr.on('data',chunk=>{
        const host = String(chunk).match(/DevTools listening on ws:\/\/([^/]+)/);
        if (host) resolve('http://'+host[1]);
      });
    });
    const targets = await (await fetch(endpoint+'/json')).json();
    socket = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    await once(socket,'open');
    let id = 0;
    const pending = new Map();
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id) pending.get(msg.id)?.(msg);
    };
    socket.onclose = () => pending.forEach(resolve=>resolve({error:{message:'Chrome closed'}}));
    async function command(method,params={}) {
      const seq = ++id;
      const msg = await new Promise(resolve=>{
        pending.set(seq,resolve);
        socket.send(JSON.stringify({id:seq,method,params}));
      });
      pending.delete(seq);
      if (msg.error) throw Error(msg.error.message);
      return msg.result;
    }
    await command('Page.enable');
    const page = await command('Page.navigate',{url:new URL('/login.html',origin).href});
    if (page.errorText) throw Error(page.errorText);
    for (let i=0;i<100;i++) {
      const ready = await command('Runtime.evaluate',{expression:"!!document.querySelector('#password-login-form')"});
      if (ready.result?.value) break;
      if (i===99) throw Error('Login document did not load');
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const result = await command('Runtime.evaluate',{
      expression:'('+verify.toString()+')('+JSON.stringify(files)+',location.origin)',
      awaitPromise:true,returnByValue:true
    });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    // Only run workspace checks in the disposable local preview.
    if (origin.hostname === '127.0.0.1') {
      for (const [path,selector] of [
        ['/','#tiles .tile'], ['/experience.html','#results .entry, #results .state'],
        ['/projects.html','#project-list .card, #project-list .state'],
        ['/resources.html','#resource-list .card, #resource-list .state'],
        ['/editor/','.library'], ['/editor/?new=experience&type=pitfall&category=motor','.library'], ['/admin/','.console-panels #stats-panel .status-list'],
      ]) {
        const nav = await command('Page.navigate',{url:new URL(path,origin).href});
        assert.ok(!nav.errorText,path+' '+nav.errorText);
        const expression = '!!document.querySelector('+JSON.stringify(selector)+')';
        for (let i=0;i<100;i++) {
          const ready = await command('Runtime.evaluate',{expression});
          if (ready.result?.value) break;
          if (i===99) throw Error(path+' missing '+selector);
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        const timing = await command('Runtime.evaluate',{expression:'JSON.stringify({readyMs:Math.round(performance.now()),requests:performance.getEntriesByType("resource").length,indexRequests:performance.getEntriesByType("resource").filter(r=>r.name.includes("/data/index.node.js")).length})'});
        console.log(path,timing.result.value);
        const glass = await command('Runtime.evaluate',{expression:`(()=>{
          const theme = document.querySelector('.theme-btn svg path');
          const selected = document.querySelector('.ed-nav [aria-pressed=true],.cat-nav [aria-current],.console-nav [aria-current],#layout [aria-pressed=true]');
          const dim = getComputedStyle(document.documentElement).getPropertyValue('--lg-dim');
          if (!theme || !dim) return false;
          if (!selected) return true;
          const probe = document.createElement('span');
          probe.style.backgroundColor = dim;
          document.body.append(probe);
          const matches = getComputedStyle(selected).backgroundColor === getComputedStyle(probe).backgroundColor;
          probe.remove();
          return matches;
        })()`});
        assert.equal(glass.result?.value,true,path+' should use the catalog theme and tab surface');
        const refresh = await command('Runtime.evaluate',{expression:"document.querySelectorAll('.site-header button.page-refresh').length"});
        assert.equal(refresh.result.value,1,path+' should have one page refresh button');
        if (['/','/experience.html','/projects.html','/resources.html'].includes(path)) {
          const updated = await command('Runtime.evaluate',{awaitPromise:true,expression:`(async()=>{
            const button = document.querySelector('.page-refresh');
            await button.onclick();
            const message = document.querySelector('.refresh-status')?.textContent;
            return button === document.querySelector('.page-refresh') && !!message && !message.includes('失败');
          })()`});
          assert.equal(updated.result?.value,true,path+' refresh should update in place');
        }
        if (path === '/experience.html') {
          const expanded = await command('Runtime.evaluate',{expression:`(()=>{
            const toggle = document.querySelector('.cat-expand[aria-expanded=false]');
            const before = location.href;
            toggle.click();
            const panel = document.getElementById(toggle.getAttribute('aria-controls'));
            return location.href === before && toggle.getAttribute('aria-expanded') === 'true' && !panel.hidden;
          })()`});
          assert.equal(expanded.result?.value,true,'expanding a category should preserve selection');
        }
        if (['/experience.html','/projects.html','/resources.html'].includes(path)) {
          const fullWidth = await command('Runtime.evaluate',{expression:'(' + function checkRows() {
            const list = document.querySelector('.browse [data-layout=list]');
            if (!list) return false;
            const bounds = list.getBoundingClientRect();
            return [...list.querySelectorAll(':scope > .entry, :scope > .card')].every(row => {
              const rect = row.getBoundingClientRect();
              const layer = getComputedStyle(row,'::before');
              return Math.abs(bounds.left - rect.left) < 1 && Math.abs(bounds.right - rect.right) < 1 &&
                layer.content !== 'none' && layer.left === '0px' && layer.right === '0px';
            });
          }.toString() + ')()'});
          assert.equal(fullWidth.result?.value,true,path+' list hover layer must span the whole row');
        }
        if (path === '/' || path === '/experience.html') {
          const links = await command('Runtime.evaluate',{expression:"[...document.querySelectorAll('a[href*=editor]')].every(a=>!new URL(a.href).searchParams.has('new'))"});
          assert.equal(links.result.value,true,'Workspace link requests a new article');
        }
        if (path.startsWith('/editor/')) {
          const check = await command('Runtime.evaluate',{expression:"!document.querySelector('.experience-dialog[open]')"});
          assert.equal(check.result.value,true,'Unexpected new experience dialog');
          const opened = await command('Runtime.evaluate',{expression:"document.querySelector('.ed-head button:last-child').click(); !!document.querySelector('.experience-dialog[open]')"});
          assert.equal(opened.result.value,true,'New button did not open dialog');
        }
        if (path === '/editor/') {
          const templates = await command('Runtime.evaluate',{expression: '(' + function verifyTemplates() {
            const q = selector => document.querySelector(selector);
            q('.experience-dialog[open]').close();
            q('.ed-nav button:nth-child(2)').click();
            q('.ed-head button:last-child').click();
            const active = () => q('.template-dialog[open] [aria-pressed=true]').dataset.tpl;
            if (active() !== 'projects') return 'incorrect default';
            q('[data-tpl=resource]').click();
            if (active() !== 'resource') return 'selection failed';
            q('.template-dialog .template-picker button').click();
            q('.template-form input').value = 'Test template';
            q('.template-form textarea').value = 'Reusable summary';
            q('.template-form form').requestSubmit();
            const name = () => q('.template-dialog select').selectedOptions[0].textContent;
            if (name() !== 'Test template') return 'save failed';
            q('[data-tpl=projects]').click();
            if (q('.template-dialog select').options.length !== 1) return 'wrong template type';
            q('[data-tpl=resource]').click();
            return q('.template-dialog select').options[1].textContent;
          }.toString() + ')()'});
          assert.equal(templates.result?.value,'Test template',templates.exceptionDetails?.exception?.description);
        }
        if (path === '/resources.html') {
          const navigation = await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:'(' + async function checkNavigation() {
            const header=document.querySelector('.site-header .header-inner');
            const requests=()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/data/index.node.js')).length;
            const before=requests();
            for (const name of ['projects','experience','resources']) {
              document.querySelector('.site-nav a[href="/'+name+'.html"]').click();
              for (let i=0;i<120;i++) {
                if (document.body.dataset.page===name && document.querySelector('#layout [role=radio]') && !document.querySelector('#main[aria-busy]')) break;
                await new Promise(resolve=>setTimeout(resolve,30));
              }
              if (document.body.dataset.page!==name || !header.isConnected) return 'navigation failed: '+name;
              if (document.querySelectorAll('.search-dialog').length!==1) return 'duplicate search';
            }
            const grid=document.querySelector('#layout [aria-label="网格"]');
            grid.click();
            await new Promise(resolve=>setTimeout(resolve,100));
            if (!document.querySelector('#resource-list[data-layout=grid]')) return 'grid toggle failed';
            const list=document.querySelector('#layout [aria-label="列表"]');
            list.click();
            await new Promise(resolve=>setTimeout(resolve,300));
            const pill=document.querySelector('#layout .selected-lens');
            if (!pill || pill.getAnimations().length || list.getAttribute('aria-checked')!=='true') return 'layout selection did not settle';
            const bounds=pill.getBoundingClientRect(), target=list.getBoundingClientRect();
            if (Math.abs(bounds.left-target.left)>1 || Math.abs(bounds.width-target.width)>1) return 'misaligned layout selection';
            return requests()-before;
          }.toString() + ')()'});
          assert.equal(navigation.result?.value,0,navigation.exceptionDetails?.exception?.description || 'section switches should reuse the index');
        }
        if (path === '/admin/') {
          const check = await command('Runtime.evaluate',{expression:"['overview','reviews','members','content','sync'].every(id=>document.querySelector('#'+id+' .panel, #'+id+' .console-form'))"});
          assert.equal(check.result.value,true,'Missing dashboard section');
        }
      }
    }
    return result.result.value;
  } finally {
    clearTimeout(timeout);
    socket?.close();
    chrome.kill();
  }
}
