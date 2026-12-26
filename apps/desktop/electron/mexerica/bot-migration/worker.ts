import { parentPort, workerData } from 'node:worker_threads'

import { convertMigration } from './convert.ts'
import { selectMigration } from './selection.ts'
import { MigrationZipLimitError, readMigrationZip, writeMigrationZip } from './zip.ts'

import type {
  MigrationFailure,
  MigrationPick,
  MigrationPreview,
} from '../../../shared/mexerica/bot-migration.ts'

export type WorkerAnswer = Omit<MigrationPreview, 'id'> | MigrationFailure | Uint8Array

function failure(error: unknown): MigrationFailure {
  return { error: error instanceof MigrationZipLimitError ? 'limit' : 'invalid' }
}

// One worker per open picker. Never extract to disk or expose attachment bytes to the page.
function inspect(bytes: Uint8Array) {
  const archive = convertMigration(readMigrationZip(bytes))

  if (!archive) {
    parentPort!.postMessage({ error: 'unsupported' })

    return
  }
  const { manifest, notes, files } = archive

  parentPort!.postMessage({ manifest, notes })
  parentPort!.on('message', (pick: MigrationPick) => {
    try {
      const zip = writeMigrationZip(selectMigration(manifest, pick), files)

      parentPort!.postMessage(zip, [zip.buffer as ArrayBuffer])
    } catch (error) {
      parentPort!.postMessage(failure(error))
    }
  })
}

try {
  inspect(workerData as Uint8Array)
} catch (error) {
  parentPort!.postMessage(failure(error))
}
