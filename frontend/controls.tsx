import { useState } from 'react'
import { GlassTabs } from './glass/glass-tabs'
import { readPreference,savePreference,reducedMotion } from '../docs/assets/js/core.js'
import css from './controls.css?inline'

const style = document.createElement('style')
style.textContent=css
document.head.append(style)

const options = [
  {value:'grid', label:'', 'aria-label':'网格', icon:<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z"/></svg>},
  {value:'list', label:'', 'aria-label':'列表', icon:<svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M2 3h12M2 8h12M2 13h12"/></svg>}
]
export function Layout(){
  const collection = document.querySelector<HTMLElement>('#results,#project-list,#resource-list')!
  const [view,setView]=useState(collection.dataset.layout || 'list')
  return <GlassTabs aria-label="排列方式" value={view} options={options} className="layout-tabs"
    highlightClassName="selected-lens" onValueChange={next=>{
      collection.dataset.layout=next
      setView(next)
      savePreference('robotics-field-notes.layout.'+collection.id,next)
      if(!reducedMotion.matches) collection.animate([{opacity:.6,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:180})
    }}/>
}
export function initLayout(collection:HTMLElement) {
  collection.dataset.layout=readPreference('robotics-field-notes.layout.'+collection.id)==='grid'?'grid':'list'
}
