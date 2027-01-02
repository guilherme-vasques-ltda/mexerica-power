// The two files that start the driver behind the destination lock (MEP-1818): the apps it may
// reach and the rule every action follows. They live as long as that driver.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { lockManifest, lockPolicy } from '../../mexerica/cua-lock.ts'

import type { AppGrant } from '../../mexerica/cua-lock.ts'

export function lockFiles(
  grants: AppGrant[],
  files: string[],
  platform: NodeJS.Platform,
): { env: Record<string, string>; remove: () => void } {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mexerica-hands-'))
  const manifest = path.join(folder, 'apps.yaml')
  const policy = path.join(folder, 'rule.yaml')

  writeFileSync(manifest, lockManifest(grants, files), { mode: 0o600 })
  writeFileSync(policy, lockPolicy(platform === 'win32'), { mode: 0o600 })

  return {
    env: {
      CUA_DRIVER_PERMISSION_MODE: 'bounded',
      CUA_DRIVER_CAPABILITY_MANIFEST_FILE: manifest,
      CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED: '1',
      CUA_DRIVER_POLICY_FILE: policy,
    },
    remove: () => rmSync(folder, { recursive: true, force: true }),
  }
}
