import { copyFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { build } from 'vite'

const desktop = path.resolve(import.meta.dirname, '..')
const source = path.join(desktop, 'chrome-extension')
const outDir = path.join(desktop, 'build', 'chrome-extension')

await mkdir(path.join(outDir, 'icons'), { recursive: true })
for (const name of ['manifest.json', 'popup.html', 'popup.css'])
  await copyFile(path.join(source, name), path.join(outDir, name))
await copyFile(path.join(desktop, 'build', 'icon.png'), path.join(outDir, 'icons', 'mexerica.png'))
await copyFile(
  path.resolve(desktop, '../../brand/assets/mexeriquinhas/berga/128/livre-1.webp'),
  path.join(outDir, 'icons', 'skyberga.webp'),
)

const pages = process.env.MEXERICA_SKYBERGA_CHROME_PAGES === '1'
const pageWrites = pages && process.env.MEXERICA_SKYBERGA_CHROME_WRITE === '1'

if (!pages) await rm(path.join(outDir, 'page-document.js'), { force: true })
for (const name of ['service-worker', 'content', 'popup', ...(pages ? ['page-document'] : [])]) {
  await build({
    configFile: false,
    publicDir: false,
    define: {
      __SKYBERGA_CHROME_PAGES__: JSON.stringify(pages),
      __SKYBERGA_CHROME_WRITE__: JSON.stringify(pageWrites),
    },
    build: {
      target: 'chrome120',
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      lib: {
        entry: path.join(source, `${name}.ts`),
        formats: [name === 'content' || name === 'page-document' ? 'iife' : 'es'],
        name: 'MexericaExtension',
      },
      rolldownOptions: { output: { entryFileNames: `${name}.js`, codeSplitting: false } },
    },
  })
}
