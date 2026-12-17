import { createHash } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { readerPackage } from '../../../electron/main/mexerica/engine/reader-inventory.ts'

import { checked, collectArchives, collectLicenses } from './archives.mjs'
import { compileStandalone, writeDistribution } from './prepare.mjs'
import { narrowReaderSources } from './reader-sources.mjs'

const allowedBuiltins = new Set(['path', 'url', 'util'])

async function buildReader() {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'mexerica-reader-'))

  try {
    const licenses = [
      'Mexerica Engine reader third-party notices',
      ...(await collectLicenses(readerPackage)),
      'Guilherme Vasques Ltda modified these Pi tools for injected operations only: removed the local filesystem and fd fallbacks, terminal renderers, home-directory lookup, shell hint, and image conversion/resize.',
      ...(await collectArchives(root, readerPackage.sources, { typebox: ['license'] })),
    ]

    await narrowReaderSources(root)
    const chunk = await compileStandalone(root, 'reader-entry.mjs', isBuiltin)

    if (
      [...chunk.imports, ...chunk.dynamicImports].some(
        (name) => !allowedBuiltins.has(name.replace(/^node:/u, '')),
      ) ||
      chunk.code.includes('sourceMappingURL') ||
      chunk.code.length > 256 * 1024
    )
      throw new Error('Unexpected Engine reader bundle footprint')

    const notice =
      '// Pi reader adapted by Guilherme Vasques Ltda for Mexerica. See READER-THIRD-PARTY-NOTICES.txt.'
    return {
      bytes: Buffer.from(notice + '\n' + chunk.code),
      notices: Buffer.from(licenses.join('\n\n') + '\n'),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

export async function prepareReader(directory) {
  const { bytes, notices } = await buildReader()

  await writeDistribution(directory, [
    [readerPackage.notices, checked(notices, readerPackage.noticesSha256)],
    [readerPackage.file, checked(bytes, readerPackage.sha256)],
  ])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [destination, ...extra] = process.argv.slice(2)

  if (!destination || extra.length) throw new Error('Pass an explicit reader output directory')
  if (destination === '--fingerprint') {
    const { bytes, notices } = await buildReader()
    const sha256 = (value) => createHash('sha256').update(value).digest('hex')

    console.log(
      JSON.stringify({
        bytes: bytes.length,
        sha256: sha256(bytes),
        noticesSha256: sha256(notices),
      }),
    )
  } else {
    await prepareReader(path.resolve(destination))
  }
}
