import { build } from 'vite'
import tailwind from '@tailwindcss/vite'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// Retiehe rewrites each resource to a different CDN URL. Each workspace
// must run from one self-contained script without relative chunk requests.
export async function frontend() {
  const pages = {}
  for (const name of ['index','experience','projects','resources','record']) {
    const html = await readFile(resolve('docs', name+'.html'),'utf8')
    pages[name] = {
      title: html.match(/<title>(.*?)<\/title>/)[1],
      description: html.match(/name="description" content="([^"]*)"/)[1],
      main: html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)[1],
    }
  }
  const scripts = new Map()
  for (const [file,entry] of [['assets/browse.js','frontend/browse.tsx'], ['editor/app.js','docs/editor/app.js'], ['admin/admin-bundle.node.js','docs/admin/admin.js']]) {
    const [result] = await build({
      configFile:false, publicDir:false, logLevel:'error',
      plugins:[tailwind()],
      esbuild:{jsx:'automatic'},
      define:{'process.env.NODE_ENV':'"production"', __PAGES__:JSON.stringify(pages)},
      build:{write:false, target:'es2022', lib:{entry:resolve(entry),name:'FieldNotes',formats:['iife']},
        rollupOptions:{output:{inlineDynamicImports:true}}},
    })
    scripts.set(file,result.output[0].code)
  }
  return scripts
}
