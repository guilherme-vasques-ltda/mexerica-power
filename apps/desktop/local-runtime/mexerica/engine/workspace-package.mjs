import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdtemp, readFile, realpath, rename, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readerPackage } from '../../../electron/main/mexerica/engine/reader-inventory.ts'
import { verifySearchBinaries } from '../../../electron/main/mexerica/engine/search-binaries.ts'
import { workspacePackage } from '../../../electron/main/mexerica/engine/workspace-package.ts'

import { checked } from './archives.mjs'
import { prepareReader } from './prepare-reader.mjs'
import { compileStandalone, writeDistribution } from './prepare.mjs'
import { prepareSearch } from './search-prepare.mjs'

export async function compileWorkspace() {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'workspace-build-'))

  try {
    await prepareReader(root)
    for (const file of ['workspace-read.ts', 'workspace-read-scope.ts', 'workspace-native.ts'])
      await copyFile(
        new URL('../../../electron/main/mexerica/engine/' + file, import.meta.url),
        path.join(root, file),
      )
    const chunk = await compileStandalone(
      root,
      'workspace-entry.mjs',
      /^(?:node:|path$|util$|url$)/u,
    )

    return {
      bytes: Buffer.from(chunk.code),
      notices: checked(
        await readFile(path.join(root, readerPackage.notices)),
        readerPackage.noticesSha256,
      ),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

export async function stageWorkspace(directory, platform, arch, inputs) {
  const { bytes, notices } = await compileWorkspace()

  checked(bytes, workspacePackage.sha256)
  await prepareSearch(directory, platform, arch, inputs)
  await verifySearchBinaries(directory, platform, arch)
  await writeDistribution(directory, [
    [readerPackage.notices, notices],
    [workspacePackage.file, bytes],
  ])
}

export async function packageWorkspace(resources, platform, arch, inputs) {
  const { Arch } = createRequire(import.meta.url)('electron-builder')
  const temp = await mkdtemp(path.join(resources, 'workspace-package-'))

  try {
    await stageWorkspace(temp, platform, Arch[arch], inputs)
    for (const [file, hash] of [
      [workspacePackage.file, workspacePackage.sha256],
      [readerPackage.notices, readerPackage.noticesSha256],
    ]) {
      const target = path.join(temp, file)

      checked(await readFile(target), hash)
      await chmod(target, 0o444)
    }
    await chmod(temp, 0o755)
    await rename(temp, path.join(resources, 'mexerica-workspace'))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

if (process.argv[2] === '--workspace-fingerprint') {
  const { bytes } = await compileWorkspace()

  console.log(createHash('sha256').update(bytes).digest('hex'))
}
