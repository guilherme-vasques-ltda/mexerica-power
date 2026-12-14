import { createHash } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { editPackage } from '../../../electron/main/mexerica/engine/edit-inventory.ts'

import { checked, collectArchives, collectLicenses } from './archives.mjs'
import { narrowEditorSources } from './edit-sources.mjs'
import { compileStandalone, writeDistribution } from './prepare.mjs'

async function buildEditor() {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'mexerica-edit-'))

  try {
    const licenses = [
      'Mexerica Engine editor third-party notices',
      ...(await collectLicenses(editPackage)),
      'Guilherme Vasques Ltda modified these Pi tools for single-request virtual operations: removed the local filesystem operations and path probes, mutation queue, terminal renderers, and diff presentation.',
      ...(await collectArchives(root, editPackage.sources, { typebox: ['license'] })),
    ]

    await narrowEditorSources(root)
    const chunk = await compileStandalone(root, 'edit-entry.mjs', isBuiltin)

    if (
      chunk.imports.some((name) => !['path', 'node:path'].includes(name)) ||
      chunk.dynamicImports.length ||
      chunk.exports.length ||
      chunk.code.includes('sourceMappingURL') ||
      Buffer.byteLength(chunk.code) > 256 * 1024
    )
      throw new Error('Unexpected Engine editor bundle footprint')

    const notice =
      '// Pi editor adapted by Guilherme Vasques Ltda for Mexerica. See EDIT-THIRD-PARTY-NOTICES.txt.'
    return {
      bytes: Buffer.from(notice + '\n' + chunk.code),
      notices: Buffer.from(licenses.join('\n\n') + '\n'),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

export async function prepareEditor(directory) {
  const { bytes, notices } = await buildEditor()

  await writeDistribution(directory, [
    [editPackage.notices, checked(notices, editPackage.noticesSha256)],
    [editPackage.file, checked(bytes, editPackage.sha256)],
  ])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [destination, ...extra] = process.argv.slice(2)

  if (!destination || extra.length) throw new Error('Pass an explicit editor output directory')
  if (destination === '--fingerprint') {
    const { bytes, notices } = await buildEditor()
    const sha256 = (value) => createHash('sha256').update(value).digest('hex')

    console.log(JSON.stringify({ sha256: sha256(bytes), noticesSha256: sha256(notices) }))
  } else {
    await prepareEditor(path.resolve(destination))
  }
}
