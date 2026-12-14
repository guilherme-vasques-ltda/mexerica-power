import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdtemp, readFile, realpath, rename, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readerPackage } from '../../../electron/main/mexerica/engine/reader-inventory.ts'
import { helperNames, macPins } from '../../../electron/main/mexerica/engine/mac-workspace-pins.ts'
import { screenPins } from '../../../electron/main/mexerica/engine/screen-pins.ts'
import { macMutationWorker } from '../../../electron/main/mexerica/engine/mac-workspace-mutation.ts'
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

export async function stageEditor(directory, platform, arch, inputs) {
  if (!['darwin', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch))
    throw new Error('Unsupported editor target')
  const { prepareEditor } = await import('./edit-prepare.mjs')
  const { stageMutation } = await import('./mutation-package.mjs')
  const { editPackage } = await import('../../../electron/main/mexerica/engine/edit-inventory.ts')

  await prepareEditor(directory)
  if (platform === 'darwin') {
    const local = path.join(path.dirname(inputs), 'mac-workspace')
    const pins = macPins(JSON.parse(await readFile(path.join(local, 'pins.json'), 'utf8')))
    if (process.env.MEXERICA_SCREEN_TEST_BUILD === '1') {
      const expected = screenPins(
        JSON.parse(await readFile(path.join(local, 'screen.json'), 'utf8')),
      )
      const name = 'mac-window.node'
      await writeDistribution(directory, [
        [name, checked(await readFile(path.join(local, name)), expected[name])],
      ])
      await chmod(path.join(directory, name), 0o444)
    }

    for (const name of helperNames) {
      const file = path.join(directory, name)

      await writeDistribution(directory, [
        [name, checked(await readFile(path.join(local, name)), pins[name])],
      ])
      await chmod(file, name === 'mac-command' ? 0o555 : 0o444)
    }
    const code = await readFile(new URL(macMutationWorker.file, import.meta.url))

    await writeDistribution(directory, [
      [macMutationWorker.file, checked(code, macMutationWorker.sha256)],
    ])
    await chmod(path.join(directory, macMutationWorker.file), 0o444)
  } else await stageMutation(directory)
  for (const file of [editPackage.file, editPackage.notices])
    await chmod(path.join(directory, file), 0o444)
}

export async function packageWorkspace(
  resources,
  platform,
  arch,
  inputs,
  editor = false,
  terminal = false,
) {
  const { Arch } = createRequire(import.meta.url)('electron-builder')
  const temp = await mkdtemp(path.join(resources, 'workspace-package-'))

  try {
    await stageWorkspace(temp, platform, Arch[arch], inputs)
    if (editor) await stageEditor(temp, platform, Arch[arch], inputs)
    if (terminal) {
      if (!editor) throw new Error('Terminal requires the workspace editor')
      const { prepareTerminal } = await import('./terminal-prepare.mjs')
      const { terminalPackage } =
        await import('../../../electron/main/mexerica/engine/terminal-inventory.ts')

      await prepareTerminal(temp)
      for (const file of [terminalPackage.file, terminalPackage.notices])
        await chmod(path.join(temp, file), 0o444)
    }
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
