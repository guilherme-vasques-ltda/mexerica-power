import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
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

/** Every file the Desktop shows: its path under the public folder, and the file in `brand/`. */
function brandFiles(assets: string): Map<string, string> {
  const files = new Map<string, string>()

  for (const [from, to] of LOGOS) files.set(path.join('logo', to), path.join(assets, 'logo', from))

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

  return files
}

/** Whether `dir` holds exactly `files`, byte for byte, and no other file or folder. */
function holds(dir: string, files: Map<string, string>): boolean {
  const expected = new Set<string>()

  for (const file of files.keys()) {
    for (let entry = file; entry !== '.'; entry = path.dirname(entry)) expected.add(entry)
  }
  try {
    const found = readdirSync(dir, { recursive: true }) as string[]

    if (found.length !== expected.size || !found.every((entry) => expected.has(entry))) return false
    for (const [file, source] of files) {
      if (!readFileSync(path.join(dir, file)).equals(readFileSync(source))) return false
    }

    return true
  } catch {
    // Missing, or being replaced by another copy right now.
    return false
  }
}

const hasCode = (err: unknown, ...codes: string[]) =>
  codes.includes((err as NodeJS.ErrnoException).code ?? '')

/**
 * Copies the brand images the Desktop shows from `brand/` (the only source) into
 * `<publicDir>`: the logos into `logo/`, and every mexeriquinha set's `.webp` frames into
 * `mexeriquinhas/<set>/<size>/`. Anything else in `brand/` stays behind. `<publicDir>` ends up
 * with those files and nothing else, so art renamed or removed in `brand/` does not linger in
 * the app.
 *
 * Several processes may copy into the same `<publicDir>` at once (test files that each start a
 * Vite server do). So `<publicDir>` is never emptied or filled in place: a copy that already
 * matches is left alone, and otherwise a complete one is built in a folder of its own under
 * `<stagingDir>` and renamed into place. `<stagingDir>` must be on the same disk as
 * `<publicDir>` and outside any folder Vite serves, or another server would list the half-built
 * copy.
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

  if (holds(publicDir, files)) return

  mkdirSync(stagingDir, { recursive: true })
  mkdirSync(path.dirname(publicDir), { recursive: true })
  const staging = mkdtempSync(path.join(stagingDir, '.mexerica-brand-'))
  const retired = `${staging}-old`

  try {
    for (const [file, source] of files) {
      mkdirSync(path.dirname(path.join(staging, file)), { recursive: true })
      cpSync(source, path.join(staging, file))
    }
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(staging, publicDir)

        return
      } catch (err) {
        // `<publicDir>` is there and not empty. Any other failure is a real one.
        if (attempt === 5 || !hasCode(err, 'ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES')) throw err
      }
      // Another copy finished first, with the same files.
      if (holds(publicDir, files)) return
      try {
        renameSync(publicDir, retired)
      } catch (err) {
        // Another copy moved the old folder away first.
        if (!hasCode(err, 'ENOENT')) throw err
      }
      rmSync(retired, { recursive: true, force: true })
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
    rmSync(retired, { recursive: true, force: true })
  }
}

/**
 * Copies the brand images into `public/mexerica/` when Vite starts, in `dev` and in `build`.
 * It runs once the config resolves, before Vite lists the public folder: copied any later, the
 * dev server would not serve the files until its watcher noticed them. The copy is built in the
 * app folder, beside `public/`, and never inside it: Vite lists `public/` when it starts and
 * fails on a folder that goes away meanwhile, and `vite build` ships everything in it.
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
