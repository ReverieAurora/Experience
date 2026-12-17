import { archive, loadIndex } from '../docs/assets/js/archive.js';
import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { loadSite, refreshSite } from '../docs/assets/js/core.js'
import { initShell } from '../docs/assets/js/shell.js'
import { mount as home } from '../docs/assets/js/pages/home.js'
import { mount as experience } from '../docs/assets/js/pages/experience.js'
import { mount as collection } from '../docs/assets/js/pages/collection.js'
import { mount as record } from '../docs/assets/js/pages/record.js'
import { Layout } from './controls'
import { createPortal } from 'react-dom'

const views = {index:home, experience, projects:collection, resources:collection, record}
type Page = keyof typeof views
declare const __PAGES__:Record<Page,{main:string,title:string,description:string}>
const templates = __PAGES__
const pathName = (path:string) => (path === '/' ? 'index' : path.slice(1).replace(/\.html$/,'')) as Page
type Snapshot = {top?:number, search?:string, filters?:unknown, drawer?:number, open?:boolean}
const positions = new Map<string,Snapshot>()
const recent = new Map<Page,string>()
const main = document.querySelector('main')!
const progress = document.querySelector('.reading-progress') || document.createElement('div')
progress.className='reading-progress'
progress.setAttribute('aria-hidden','true')
document.body.prepend(progress)
history.scrollRestoration = 'manual'

function Browse() {
  const route = useLocation()
  const action = useNavigationType()
  const navigate = useNavigate()
  const page = pathName(route.pathname)
  const [retry, setRetry] = useState(0)
  const [layout,setLayout] = useState<HTMLElement|null>(null)
  const first = useRef(true)
  useLayoutEffect(()=>{
    function click(e:MouseEvent) {
      if(e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const a = (e.target as Element)?.closest<HTMLAnchorElement>('a[href]')
      if(!a || a.target && a.target !== '_self' || a.hasAttribute('download') || a.origin!==location.origin ||
        !/^\/(?:index\.html|experience\.html|resources\.html|projects\.html|record\.html)?$/.test(a.pathname) ||
        a.hash && a.pathname===location.pathname && a.search===location.search) return
      e.preventDefault()
      a.closest('dialog')?.close()
      const dest = pathName(a.pathname)
      const last = recent.get(dest)
      const returning = page==='record' && a.closest('.aside-actions') && (dest==='experience'||dest==='projects')
      const restore = last && (returning || a.closest('.site-nav') && page!==dest)
      const search = restore ? positions.get(last)?.search ?? a.search : a.search
      if(a.pathname===location.pathname && search===location.search && !a.hash) {
        scrollTo({top:0,behavior:'instant'});return
      }
      navigate(a.pathname+search+a.hash,{state:{restore:restore ? last : null}})
    }
    document.addEventListener('click',click)
    return ()=>document.removeEventListener('click',click)
  },[navigate,page])

  useLayoutEffect(()=>{
    const controller = new AbortController()
    const {signal} = controller
    const key = action==='POP' || positions.has(route.key) ? route.key : route.state?.restore
    const saved = {...positions.get(key),search:location.search,push:(url:string)=>{
      const next=new URL(url,location.href)
      navigate(next.pathname+next.search,{state:{restore:route.key,filter:true}})
    }}
    const template = templates[page]
    const initial = first.current
    first.current=false
    setLayout(null)
    main.className = page==='index' ? '' : 'wrap'
    main.tabIndex=-1
    main.innerHTML=template.main
    document.title=template.title
    document.querySelector('meta[name=description]')?.setAttribute('content',template.description)
    document.body.dataset.collection=page
    progress.toggleAttribute('hidden',page!=='record')
    document.body.classList.toggle('in-app',!initial)
    const reload = async()=>{setRetry(n=>n+1);return ''}
    initShell(page==='index'?'home':page,reload)
    if(!initial) main.focus({preventScroll:true})
    scrollTo({top:0,behavior:'instant'})
    main.setAttribute('aria-busy','true')
    const run = async()=>{
      try {
        const index=await loadIndex()
        if(signal.aborted) return
        await views[page]({signal,index,saved})
        if(signal.aborted) return
        setLayout(document.getElementById('layout'))
        if(saved.top && !location.hash) scrollTo({top:saved.top,behavior:'instant'})
        if(route.state?.filter && saved.open) document.querySelector<HTMLButtonElement>('.filters-toggle')?.click()
        const drawer=document.getElementById('filter-body')
        if(drawer && saved.drawer) drawer.scrollTop=saved.drawer
        if(location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()
      } catch {
        if(signal.aborted) return
        main.innerHTML='<div class="state" role="alert"><strong>暂时无法读取内容</strong><button class="btn" type="button">重新加载</button></div>'
        main.querySelector('button')!.onclick=reload
      } finally {
        if(!signal.aborted) main.removeAttribute('aria-busy')
      }
    }
    void run()
    return ()=>{
      controller.abort()
      positions.set(route.key,{top:scrollY,search:saved.search,open:document.getElementById("filters")?.dataset.open==="true",filters:saved.filters,drawer:document.getElementById('filter-body')?.scrollTop})
      recent.set(page,route.key)
      if(positions.size>70) positions.delete(positions.keys().next().value!)
    }
  },[route.key,retry])
  return layout ? createPortal(<Layout key={route.key}/>,layout) : null
}

const host=document.createElement('div')
document.body.append(host)
createRoot(host).render(<QueryClientProvider client={archive}><BrowserRouter><Browse/></BrowserRouter></QueryClientProvider>)

const identity=(s:{user?:{username:string,mustChangePassword?:boolean},admin?:{login:string}})=>JSON.stringify([s.user?.username,s.user?.mustChangePassword,s.admin?.login])
async function checkSession(){
  if(document.hidden) return
  try {
    const [before,after]=await Promise.all([loadSite(),refreshSite()])
    if(identity(before)!==identity(after)){
      archive.clear()
      sessionStorage.removeItem('rfn.site')
      location.reload()
    }
  } catch { /* Temporary disconnection. Protected requests are authenticated server-side. */ }
}
document.addEventListener('visibilitychange',checkSession)
addEventListener('storage',e=>{if(e.key==='rfn.session') void checkSession()})
