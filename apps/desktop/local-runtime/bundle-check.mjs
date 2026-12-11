import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep, win32 } from 'node:path'

/** Whether `target` lies inside `root`, component-wise and across Windows drives. */
export function isInside(root, target, paths = { relative, isAbsolute, sep }) {
  const rel = paths.relative(root, target)

  return !(paths.isAbsolute(rel) || rel === '..' || rel.startsWith(`..${paths.sep}`))
}

export const windowsPaths = {
  relative: win32.relative,
  isAbsolute: win32.isAbsolute,
  sep: win32.sep,
}

/**
 * Every symlink in a staged bundle must resolve inside the bundle: a dangling
 * or escaping link breaks electron-builder and the signed app.
 */
export function findBrokenLinks(root) {
  const bundleRoot = realpathSync(root)
  const broken = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)

      if (entry.isSymbolicLink()) {
        let target

        try {
          target = realpathSync(path)
        } catch {
          broken.push(relative(root, path))
          continue
        }
        if (!isInside(bundleRoot, target)) broken.push(relative(root, path))
      } else if (entry.isDirectory() && !lstatSync(path).isSymbolicLink()) walk(path)
    }
  }

  walk(root)

  return broken
}

/**
 * The apps/runtime/image pieces every local shell depends on for a fresh
 * conversation token. runtime-guard.sh ships as a file; session-home.mjs and
 * Codex's session-config.mjs are inlined by the adapter patches, or copied
 * beside a shim. Returns what a staged bundle at `root` lacks.
 */
export function findMissingShared(root, adapters) {
  const required = [
    ['runtime-guard.sh', 'OPENAB_CREDENTIALS_DIR'],
    ...Object.entries(adapters).flatMap(([provider, adapter]) => {
      const file = join(
        'adapters',
        provider,
        adapter.shim ? 'session-home.mjs' : adapter.patchTarget,
      )

      return [
        [file, 'function nuphosSessionHomeEnv'],
        ...(provider === 'codex' ? [[file, 'function nuphosCodexSessionConfig']] : []),
      ]
    }),
  ]
  const has = (file, text) => {
    try {
      return readFileSync(join(root, file), 'utf8').includes(text)
    } catch {
      return false
    }
  }

  const missing = required
    .filter(([file, text]) => !has(file, text))
    .map(([file, text]) => `${file}: ${text}`)

  // A shim file whose relative import was not staged dies on its first turn, not at staging:
  // every module beside a shim entry must resolve inside the staged adapter.
  for (const [provider, adapter] of Object.entries(adapters)) {
    if (!adapter.shim) continue

    const dir = join(root, 'adapters', provider)
    const walk = (current) => {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const path = join(current, entry.name)

        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules') walk(path)
        } else if (entry.name.endsWith('.mjs')) {
          for (const [, spec] of readFileSync(path, 'utf8').matchAll(
            /(?:from|import|export)[\s(]*['"](\.[^'"]+)['"]/gu,
          )) {
            const target = (candidate) => existsSync(join(dirname(path), candidate))

            if (!target(spec) && !target(`${spec}.mjs`))
              missing.push(`${relative(root, path)}: import ${spec}`)
          }
        }
      }
    }

    if (existsSync(dir)) walk(dir)
  }

  return missing
}
