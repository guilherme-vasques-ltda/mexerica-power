// A program staged beside the agents needs every file it imports. The list is read from the imports
// themselves, as one kept by hand left the Pi sign-in without a file it had just started to import.
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

const IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)'(\.{1,2}\/[^']+\.mjs)'/gu

/** `entry` and the files under `root` it imports, directly or not, as paths from `root`. */
export function moduleFiles(root, entry, found = new Set()) {
  if (found.has(entry)) return found
  found.add(entry)
  for (const [, file] of readFileSync(posix.join(root, entry), 'utf8').matchAll(IMPORT))
    moduleFiles(root, posix.join(posix.dirname(entry), file), found)

  return found
}
