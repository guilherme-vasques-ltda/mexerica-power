import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('..', import.meta.url))
const SOLID_IMPORT = /['"]@fortawesome\/free-solid-svg-icons['"]/

export function solidIconFiles(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return solidIconFiles(path)
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return []

    return SOLID_IMPORT.test(readFileSync(path, 'utf8'))
      ? [relative(SRC, path).replaceAll('\\', '/')]
      : []
  })
}
