import { el } from '../assets/js/core.js';

const types = {
  section:['章节','默认段落，可留空'], text:['填写项','填写提示，例如记录设备型号'],
  single:['单选','每行一个选项'], multiple:['多选','每行一个选项'],
  checklist:['清单','每行一个待办事项'], table:['表格','每行一行表格，列用 | 分隔，首行为表头'],
  code:['代码块','粘贴示例代码'], markdown:['自由 Markdown','可插入引用、图片、公式、链接等'],
};
const lines = value => value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
const button = (label,onclick) => el('button',{type:'button',class:'chip',onclick},label);

export function blockEditor(initial = []) {
  const blocks = initial.map(block => ({...block}));
  const list = el('div',{class:'block-list'});
  function draw(focus) {
    list.replaceChildren(...blocks.map((block,i)=>{
      const move = delta => {
        if (i+delta < 0 || i+delta >= blocks.length) return;
        blocks.splice(i,1);
        blocks.splice(i+delta,0,block);
        draw(i+delta);
      };
      const title = el('input',{class:'input',placeholder:'标题（选填）','aria-label':'区块标题',
        oninput:e=>block.label=e.target.value});
      title.value = block.label;
      const content = el('textarea',{class:'input',rows:3,placeholder:types[block.kind][1],
        'aria-label':types[block.kind][1],oninput:e=>block.content=e.target.value});
      content.value = block.content;
      const up = button('上移',()=>move(-1)), down = button('下移',()=>move(1));
      up.disabled = i === 0;
      down.disabled = i === blocks.length-1;
      return el('section',{class:'template-block'},
        el('div',{class:'chips'},el('strong',{},(i+1)+' · '+types[block.kind][0]),up,down,
          button('复制',()=>{ blocks.splice(i+1,0,{...block}); draw(i+1); }),
          button('删除',()=>{ blocks.splice(i,1); draw(); })),
        title,el('small',{},types[block.kind][1]),content);
    }));
    if (focus !== undefined) list.children[focus].querySelector('input').focus();
  }
  draw();
  const add = el('div',{class:'chips'},Object.entries(types).map(([kind,[name]])=>button('+ '+name,()=>{
    blocks.push({kind,label:'',content:''});
    draw(blocks.length-1);
  })));
  return {blocks,node:el('div',{class:'block-editor'},el('strong',{},'正文区块'),list,add)};
}

function blockInput({kind,label,content}) {
  const title = label.trim();
  const heading = title ? '## '+title+'\n\n' : '';
  const options = lines(content);
  let value = content;
  if (kind === 'checklist') value = options.map(s=>'- [ ] '+s).join('\n');
  if (kind === 'table' && options.length) {
    const rows = options.map(s=>s.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()));
    const width = rows[0].length;
    rows.splice(1,0,Array(width).fill('---'));
    if (rows.length === 2) rows.push(Array(width).fill(''));
    value = rows.map(row=>'| '+row.join(' | ')+' |').join('\n');
  }
  if (kind === 'code') {
    const marker = String.fromCharCode(96);
    const fence = marker.repeat(Math.max(3,...(content.match(new RegExp(marker+'+','g')) || []).map(s=>s.length+1)));
    value = fence+'\n'+content+'\n'+fence;
  }
  if (!['single','multiple','text'].includes(kind)) return {read:()=>heading+value};
  const name = title || types[kind][0];
  const input = kind === 'text' ? el('textarea',{class:'input',rows:2,placeholder:content,'aria-label':name})
    : kind === 'single' ? el('select',{class:'select','aria-label':name},el('option',{value:''},'请选择'),options.map(s=>el('option',{value:s},s)))
    : el('div',{class:'chips'},options.map(s=>el('label',{},el('input',{type:'checkbox',value:s}), ' '+s)));
  return {node:el('div',{class:'ed-field'},el('span',{},name),input),
    read:()=>heading+(kind === 'multiple' ? [...input.querySelectorAll(':checked')].map(c=>c.value).join('、') : input.value)};
}

export function composeTemplate(item, preview = false) {
  if (!item.blocks?.length && !preview) return Promise.resolve(item.body || '');
  const parts = item.blocks?.map(blockInput) || [];
  const read = () => [item.body,...parts.map(p=>p.read())].filter(Boolean).join('\n\n');
  if (!preview && !parts.some(p=>p.node)) return Promise.resolve(read());
  return new Promise(resolve=>{
    const modal = el('dialog',{class:'experience-dialog template-form','aria-label':'模板预览'});
    const output = el('pre',{class:'template-output'},read());
    const update = () => { output.textContent = read(); };
    modal.oninput = modal.onchange = update;
    modal.append(el('h2',{},preview ? '预览模板' : '填写模板'),...parts.map(p=>p.node).filter(Boolean),
      el('small',{},'生成的 Markdown 正文'),output,
      el('div',{class:'tpl-actions'},button('返回',()=>modal.close()),
        ...(preview ? [] : [el('button',{class:'btn',onclick:()=>modal.close('use')},'使用模板')])));
    modal.onclose = () => { modal.remove(); resolve(modal.returnValue === 'use' ? read() : null); };
    document.body.append(modal);
    modal.showModal();
  });
}
