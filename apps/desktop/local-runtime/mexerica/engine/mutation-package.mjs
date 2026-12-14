import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { mutationPackage } from '../../../electron/main/mexerica/engine/workspace-mutation-package.ts'

export async function stageMutation(directory) {
  const bytes = await readFile(new URL(mutationPackage.file, import.meta.url))

  if (createHash('sha256').update(bytes).digest('hex') !== mutationPackage.sha256)
    throw new Error('WORKSPACE_MUTATION_PACKAGE_MISMATCH')

  await writeFile(path.join(directory, mutationPackage.file), bytes, { flag: 'wx', mode: 0o444 })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2]) {
  await stageMutation(process.argv[2])
}
