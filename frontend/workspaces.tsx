import {useLayoutEffect, useRef, useState} from 'react'
import {createRoot, type Root} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {HashRouter, useLocation} from 'react-router-dom'

type Item={id:string,label:string,count?:number,select:()=>void}
function Editor({items,active,content}:{items:Item[],active:string,content:HTMLElement}){
  const slot=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    slot.current!.replaceChildren(content)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      content.animate([{opacity:.75,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:160})
  },[content])
  return <>
    <nav className="chips ed-nav" aria-label="写作后台导航">
      {items.map(item=><button type="button" key={item.id} className="chip" aria-pressed={active===item.id}
        onClick={item.select}>{item.label}{item.count!==undefined && <span className="count">{item.count}</span>}</button>)}
    </nav>
    <div className="ed-content" ref={slot}/>
  </>
}

let editor:Root
export function renderEditor(app:HTMLElement,items:Item[],active:string,content:HTMLElement){
  editor ??= createRoot(app)
  // Vditor and deep-link handlers expect a mounted host before render returns.
  flushSync(()=>editor.render(<Editor {...{items,active,content}}/>))
}

type Panel={id:string,label:string,nodes:Element[]}
function PanelSlot({panel,active}:{panel:Panel,active:boolean}){
  const slot=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{slot.current!.append(...panel.nodes)},[panel])
  return <div id={panel.id} hidden={!active} ref={slot}/>
}
function Console({panels}:{panels:Panel[]}){
  const {pathname}=useLocation()
  const current=panels.find(p=>p.id===pathname.slice(1))?.id || 'overview'
  const [reviews,setReviews]=useState(0)
  useLayoutEffect(()=>{
    const count=document.getElementById('review-count')!
    const sync=()=>setReviews(Number(count.textContent)||0)
    const observer=new MutationObserver(sync)
    observer.observe(count,{childList:true,subtree:true,characterData:true})
    sync()
    return ()=>observer.disconnect()
  },[])
  return <>
    <nav className="console-nav" aria-label="后台工作区">
      {panels.map(p=><a key={p.id} href={'#'+p.id} aria-current={current===p.id?'page':undefined}>
        {p.label}{p.id==='reviews' && reviews>0 ? ' · '+reviews : ''}
      </a>)}
      <a href="/editor/">内容管理 ↗</a>
    </nav>
    <div className="console-panels">{panels.map(p=><PanelSlot key={p.id} panel={p} active={p.id===current}/>)}</div>
  </>
}
export function mountAdmin(sections:string[][]){
  const panels=sections.map(([id,label,selector])=>({id,label,nodes:Array.from(document.querySelectorAll('#main > '+selector))}))
  const host=document.createElement('div')
  host.className='console-workspace'
  document.getElementById('main')!.append(host)
  flushSync(()=>createRoot(host).render(<HashRouter><Console panels={panels}/></HashRouter>))
}
