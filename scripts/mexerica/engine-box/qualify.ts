import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isolatedImage } from '../../../apps/backend/src/config/box'
import * as policy from '../../../apps/backend/src/mexerica/engine/box-isolation-policy'
import { WORK_BACKING } from '../../../apps/backend/src/mexerica/engine/box-proof-backing'
import {
  LAB_CHECKS,
  LAB_PHASES,
  VOLUME_POLICY,
} from '../../../apps/backend/src/mexerica/engine/box-proof-storage'
import { publishVolumeProof } from '../../../apps/backend/src/mexerica/engine/box-qualification'

function main() {
  const [command, folder, ...extra] = process.argv.slice(2)

  if (command === 'policy' && !folder) {
    console.log(
      JSON.stringify({
        DATA: policy.DATA,
        WORK: policy.WORK,
        WORK_HOME: policy.WORK_HOME,
        WORK_UNIT: policy.WORK_UNIT,
        HOST_UNIT: policy.HOST_UNIT,
        WORK_BACKING,
        BLOCKS: policy.BLOCKS,
        INODES: policy.INODES,
        TEMP_LIMITS: policy.TEMP_LIMITS,
        JOURNAL_NAMESPACE: policy.JOURNAL_NAMESPACE,
        JOURNAL_LIMITS: policy.JOURNAL_LIMITS,
        RUN_USER_BYTES: policy.RUNTIME_BYTES,
        phases: LAB_PHASES,
        checks: LAB_CHECKS,
        policy: VOLUME_POLICY,
      }),
    )

    return
  }
  if (command !== 'receipt' || !folder || extra.length)
    throw new Error('Expected a receipt directory')
  const read = (name: string) => readFileSync(join(folder, name), 'utf8').trim()
  const manifest = isolatedImage(read('manifest.txt'))
  const measured: unknown = JSON.parse(read('measured.json'))
  const evidence = read('evidence.jsonl')
    .split(/\r?\n/u)
    .map((line): unknown => JSON.parse(line))

  if (!manifest || read('policy.sha256') !== VOLUME_POLICY)
    throw new Error('Unexpected image policy')
  publishVolumeProof(join(folder, 'volume-proof.json'), manifest.artifacts, measured, evidence)
}

try {
  main()
} catch {
  console.error('Box volume qualification failed; no new receipt was installed.')
  process.exitCode = 1
}
