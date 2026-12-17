import { createHash } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { terminalPackage } from '../../../electron/main/mexerica/engine/terminal-inventory.ts'

import { checked, collectArchives, collectLicenses } from './archives.mjs'
import { compileStandalone, writeDistribution } from './prepare.mjs'
import { narrowTerminalSources } from './terminal-sources.mjs'

async function buildTerminal() {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'mexerica-terminal-'))

  try {
    const licenses = [
      'Mexerica Engine terminal third-party notices',
      ...(await collectLicenses(terminalPackage)),
      'Guilherme Vasques Ltda modified these Pi tools for single-request IPC operations: removed local shell and environment discovery, terminal renderers, session prompt guidelines, and output files.',
      ...(await collectArchives(root, terminalPackage.sources, { typebox: ['license'] })),
    ]

    await narrowTerminalSources(root)
    const chunk = await compileStandalone(root, 'terminal-entry.mjs', isBuiltin)
    if (
      chunk.imports.length ||
      chunk.dynamicImports.length ||
      chunk.exports.length ||
      /sourceMappingURL|import\s*\(|\brequire\s*\(|\b(?:eval|Function)\s*\(/u.test(chunk.code) ||
      Buffer.byteLength(chunk.code) > 256 * 1024
    )
      throw new Error('Unexpected Engine terminal bundle footprint')

    const notice =
      '// Pi terminal adapted by Guilherme Vasques Ltda for Mexerica. See TERMINAL-THIRD-PARTY-NOTICES.txt.'
    return {
      bytes: Buffer.from(notice + '\n' + chunk.code),
      notices: Buffer.from(licenses.join('\n\n') + '\n'),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

export async function prepareTerminal(directory) {
  const { bytes, notices } = await buildTerminal()
  await writeDistribution(directory, [
    [terminalPackage.notices, checked(notices, terminalPackage.noticesSha256)],
    [terminalPackage.file, checked(bytes, terminalPackage.sha256)],
  ])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [destination, ...extra] = process.argv.slice(2)
  if (!destination || extra.length) throw new Error('Pass an explicit terminal output directory')
  if (destination === '--fingerprint') {
    const { bytes, notices } = await buildTerminal()
    const sha256 = (value) => createHash('sha256').update(value).digest('hex')
    console.log(JSON.stringify({ sha256: sha256(bytes), noticesSha256: sha256(notices) }))
  } else {
    await prepareTerminal(path.resolve(destination))
  }
}
