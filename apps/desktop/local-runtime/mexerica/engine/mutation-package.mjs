import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { mutationPackage } from '../../../electron/main/mexerica/engine/workspace-mutation-package.ts'

export async function stageMutation(directory) {
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new Error('WORKSPACE_MUTATION_UNSUPPORTED_PLATFORM')
  const native = mutationPackage.native
  const checked = async (file, hash) => {
    const bytes = await readFile(file)

    if (createHash('sha256').update(bytes).digest('hex') !== hash)
      throw new Error('WORKSPACE_MUTATION_PACKAGE_MISMATCH')
    return bytes
  }
  const worker = await checked(
    new URL(mutationPackage.file, import.meta.url),
    mutationPackage.sha256,
  )
  const build = await mkdtemp(path.join(tmpdir(), 'mutation-build-'))

  try {
    const output = path.join(build, native.file)
    const headers = path.resolve(process.execPath, '../../include/node')
    const script = fileURLToPath(new URL('./mutation-native-build.sh', import.meta.url))

    execFileSync('/bin/sh', [script, headers, output], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C' },
    })
    const addon = await checked(output, native.sha256)
    const options = { flag: 'wx', mode: 0o444 }

    await writeFile(path.join(directory, native.file), addon, options)
    await writeFile(path.join(directory, mutationPackage.file), worker, options)
  } finally {
    await rm(build, { recursive: true, force: true })
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2]) {
  await stageMutation(process.argv[2])
}
