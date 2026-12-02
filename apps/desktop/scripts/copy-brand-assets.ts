import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Plugin } from 'vite'

/** The logo files, from `brand/assets/logo/` to `logo/` under the public folder. */
const LOGOS: readonly (readonly [string, string])[] = [
  ['02-logo-plana/svg/mexerica-logo-claro.svg', 'mexerica-logo-claro.svg'],
  ['02-logo-plana/svg/mexerica-logo-escuro.svg', 'mexerica-logo-escuro.svg'],
  ['03-simbolo/svg/mexerica-simbolo.svg', 'mexerica-simbolo.svg'],
  ['05-icone-app/web-pwa/icone-web-512.png', 'mexerica-icone.png'],
]

/** The frame sizes each mexeriquinha set ships in. */
const SIZES = ['64', '128', '256']

/**
 * Copies the brand images the Desktop shows from `brand/` (the only source) into
 * `<publicDir>`: the logos into `logo/`, and every mexeriquinha set's `.webp` frames into
 * `mexeriquinhas/<set>/<size>/`. Anything else in `brand/` stays behind. `<publicDir>` is
 * emptied first, so art renamed or removed in `brand/` does not linger in the app.
 */
export function copyBrandAssets(brandDir: string, publicDir: string): void {
  const assets = path.join(brandDir, 'assets')

  if (!existsSync(assets)) {
    throw new Error(
      `brand/ not found at ${brandDir}: the Desktop build copies its logos and characters from it`,
    )
  }
  rmSync(publicDir, { recursive: true, force: true })
  const logoDir = path.join(publicDir, 'logo')

  mkdirSync(logoDir, { recursive: true })
  for (const [from, to] of LOGOS) cpSync(path.join(assets, 'logo', from), path.join(logoDir, to))

  const sets = path.join(assets, 'mexeriquinhas')

  for (const set of readdirSync(sets, { withFileTypes: true })) {
    if (!set.isDirectory()) continue
    for (const size of SIZES) {
      const source = path.join(sets, set.name, size)

      if (!existsSync(source)) continue
      const target = path.join(publicDir, 'mexeriquinhas', set.name, size)

      mkdirSync(target, { recursive: true })
      for (const frame of readdirSync(source)) {
        if (frame.endsWith('.webp')) cpSync(path.join(source, frame), path.join(target, frame))
      }
    }
  }
}

/**
 * Copies the brand images into `public/mexerica/` when Vite starts, in `dev` and in `build`.
 * It runs once the config resolves, before Vite lists the public folder: copied any later, the
 * dev server would not serve the files until its watcher noticed them.
 */
export function mexericaBrandAssets(): Plugin {
  return {
    name: 'mexerica-brand-assets',
    configResolved() {
      copyBrandAssets(
        fileURLToPath(new URL('../../../brand', import.meta.url)),
        fileURLToPath(new URL('../public/mexerica', import.meta.url)),
      )
    },
  }
}
