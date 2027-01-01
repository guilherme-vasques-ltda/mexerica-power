import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Dirent } from 'node:fs'
import type { Plugin } from 'vite'

/** The logo files, from `brand/assets/logo/` to `logo/` under the public folder. */
const LOGOS: readonly (readonly [string, string])[] = [
  ['01-logo-mascote/png-medio-1200px/mexerica-logo-mascote-claro-medio.png', 'mascote-claro.png'],
  ['01-logo-mascote/png-medio-1200px/mexerica-logo-mascote-escuro-medio.png', 'mascote-escuro.png'],
  ['02-logo-plana/svg/mexerica-logo-claro.svg', 'mexerica-logo-claro.svg'],
  ['02-logo-plana/svg/mexerica-logo-escuro.svg', 'mexerica-logo-escuro.svg'],
  ['03-simbolo/svg/mexerica-simbolo.svg', 'mexerica-simbolo.svg'],
  ['05-icone-app/web-pwa/icone-web-512.png', 'mexerica-icone.png'],
]

/** The sign-in art, from `brand/assets/login/` to `login/`: the form illustration, the browser pages' Mexeriquinhas and the legs of the one that sits. */
const LOGIN_ART = [
  'ilustracao-entrada.png',
  'mexeriquinha-feliz.png',
  'mexeriquinha-pensativo.png',
  'mexeriquinha-pernas.webp',
  'mexeriquinha-preocupado.png',
]

/** The frame sizes each mexeriquinha set ships in. */
const SIZES = ['64', '128', '256']

/** Every file the Desktop shows: its path under the public folder, and the file in `brand/`. */
function brandFiles(assets: string): Map<string, string> {
  const files = new Map<string, string>()

  for (const [from, to] of LOGOS) files.set(path.join('logo', to), path.join(assets, 'logo', from))

  for (const art of LOGIN_ART) files.set(path.join('login', art), path.join(assets, 'login', art))

  const sets = path.join(assets, 'mexeriquinhas')

  for (const set of readdirSync(sets, { withFileTypes: true })) {
    if (!set.isDirectory()) continue
    for (const size of SIZES) {
      const source = path.join(sets, set.name, size)

      if (!existsSync(source)) continue
      for (const frame of readdirSync(source)) {
        if (!frame.endsWith('.webp')) continue
        files.set(path.join('mexeriquinhas', set.name, size, frame), path.join(source, frame))
      }
    }
  }

  const stickers = path.join(assets, 'figurinhas')

  for (const set of readdirSync(stickers, { withFileTypes: true })) {
    if (!set.isDirectory()) continue
    for (const sticker of readdirSync(path.join(stickers, set.name))) {
      if (!sticker.endsWith('.png')) continue
      files.set(path.join('figurinhas', set.name, sticker), path.join(stickers, set.name, sticker))
    }
  }

  return files
}

const hasCode = (err: unknown, ...codes: string[]) =>
  codes.includes((err as NodeJS.ErrnoException).code ?? '')

/** What is in `dir` now. A folder another copy removes meanwhile reads as empty. */
function entries(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch (err) {
    if (hasCode(err, 'ENOENT', 'ENOTDIR')) return []
    throw err
  }
}

/** Removes everything under `dir` that is not one of `files` or a folder leading to one. */
function clearLeftovers(dir: string, files: Map<string, string>): void {
  const folders = new Set<string>()

  for (const file of files.keys()) {
    for (let folder = path.dirname(file); folder !== '.'; folder = path.dirname(folder))
      folders.add(folder)
  }
  const visit = (folder: string) => {
    for (const entry of entries(path.join(dir, folder))) {
      const name = path.join(folder, entry.name)
      const target = path.join(dir, name)

      if (entry.isDirectory()) {
        visit(name)
        if (folders.has(name)) continue
        removeListed(target, true, false)
      } else if (!files.has(name)) removeListed(target, false, folders.has(name))
    }
  }

  visit('')
}

function removeListed(target: string, wasDirectory: boolean, expectsDirectory: boolean): void {
  try {
    if (wasDirectory) rmdirSync(target)
    else unlinkSync(target)
  } catch (err) {
    if (hasCode(err, 'ENOENT', 'ENOTDIR')) return
    if (expectsDirectory && statSync(target, { throwIfNoEntry: false })?.isDirectory()) return
    throw err
  }
}

const sameBytes = (file: string, source: string) => {
  try {
    return readFileSync(file).equals(readFileSync(source))
  } catch (err) {
    if (hasCode(err, 'ENOENT')) return false
    throw err
  }
}

/**
 * Copies the brand images the Desktop shows from `brand/` (the only source) into
 * `<publicDir>`: the logos into `logo/`, every mexeriquinha set's `.webp` frames into
 * `mexeriquinhas/<set>/<size>/`, and its stickers into `figurinhas/<set>/`. Anything else in `brand/` stays behind. `<publicDir>` ends up
 * with those files and nothing else, so art renamed or removed in `brand/` does not linger.
 *
 * Several processes may copy into the same `<publicDir>` at once (test files that each start a
 * Vite server do), and each reads the folder as soon as its own copy returns. So the folder is
 * updated in place and nothing that belongs there is ever taken away: a file that matches is
 * left alone, one that differs is written under `<stagingDir>` and renamed over the old one, and
 * only what is no longer in `brand/` is removed. `<stagingDir>` must be on the same disk as
 * `<publicDir>` and outside any folder Vite serves.
 */
export function copyBrandAssets(
  brandDir: string,
  publicDir: string,
  stagingDir = path.dirname(publicDir),
): void {
  const assets = path.join(brandDir, 'assets')

  if (!existsSync(assets)) {
    throw new Error(
      `brand/ not found at ${brandDir}: the Desktop build copies its logos and characters from it`,
    )
  }
  const files = brandFiles(assets)
  let staging = ''

  try {
    // First, so a folder left where a file belongs is out of the way before the file is written.
    clearLeftovers(publicDir, files)
    for (const [file, source] of files) {
      const target = path.join(publicDir, file)

      if (sameBytes(target, source)) continue
      if (!staging) {
        mkdirSync(stagingDir, { recursive: true })
        staging = mkdtempSync(path.join(stagingDir, '.mexerica-brand-'))
      }
      const written = path.join(staging, 'file')

      cpSync(source, written)
      mkdirSync(path.dirname(target), { recursive: true })
      renameSync(written, target)
    }
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true })
  }
}

/**
 * Copies the brand images into `public/mexerica/` when Vite starts, in `dev` and in `build`.
 * It runs once the config resolves, before Vite lists the public folder: copied any later, the
 * dev server would not serve the files until its watcher noticed them. Files are written in the
 * app folder, beside `public/`, before they are moved in, and never inside it: Vite lists
 * `public/` when it starts and fails on a folder that goes away meanwhile, and `vite build` ships
 * everything in it.
 */
export function mexericaBrandAssets(): Plugin {
  return {
    name: 'mexerica-brand-assets',
    configResolved() {
      copyBrandAssets(
        fileURLToPath(new URL('../../../brand', import.meta.url)),
        fileURLToPath(new URL('../public/mexerica', import.meta.url)),
        fileURLToPath(new URL('..', import.meta.url)),
      )
    },
  }
}
