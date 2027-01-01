// The brand images the first screens show, as WebP copies in the page's build only.
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import sharp from 'sharp'

const IMAGES = [
  'mexerica/login/ilustracao-entrada.png',
  'mexerica/login/mexeriquinha-feliz.png',
  'mexerica/logo/mexerica-icone.png',
]
const webp = (file) => file.replace(/\.png$/, '.webp')

export function webImages() {
  let outDir = ''

  return {
    name: 'web-images',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    transform(code, id) {
      if (!id.includes('/src/')) return null
      const next = IMAGES.reduce(
        (text, image) => text.replaceAll(`/${image}`, `/${webp(image)}`),
        code,
      )

      return next === code ? null : { code: next, map: null }
    },
    async closeBundle() {
      for (const image of IMAGES) {
        const from = join(outDir, image)

        await sharp(readFileSync(from)).webp({ quality: 85 }).toFile(webp(from))
        rmSync(from)
      }
    },
  }
}
