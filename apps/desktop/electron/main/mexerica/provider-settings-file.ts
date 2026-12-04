// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  credentialRef,
  isCompatibleConnection,
  withCredentialRef,
} from './compatible-connection.ts'

import type { CustomProviderAgent, StoredCustomProvider } from './compatible-connection.ts'

type Records = Partial<Record<CustomProviderAgent, StoredCustomProvider>>
const FILE = 'custom-providers.json'

export function readProviderSettings(
  userDir: string,
  parse: (agent: string, value: unknown) => StoredCustomProvider | undefined,
): Records {
  try {
    const saved = JSON.parse(readFileSync(path.join(userDir, FILE), 'utf8')) as Record<
      string,
      unknown
    >

    return Object.fromEntries(
      Object.entries(saved).flatMap(([agent, value]) => {
        try {
          const parsed = parse(agent, value)

          if (!parsed) return []
          const ref = isCompatibleConnection(parsed)
            ? (value as { credentialRef?: unknown }).credentialRef
            : undefined

          return [[agent, withCredentialRef(parsed, ref)]]
        } catch {
          return []
        }
      }),
    )
  } catch {
    return {}
  }
}

export function writeProviderSettings(userDir: string, settings: Records) {
  mkdirSync(userDir, { recursive: true, mode: 0o700 })
  const entries = Object.fromEntries(
    Object.entries(settings).map(([agent, entry]) => [
      agent,
      { ...entry, credentialRef: entry[credentialRef] },
    ]),
  )
  const temp = path.join(userDir, `${FILE}.${randomUUID()}.tmp`)

  try {
    writeFileSync(temp, `${JSON.stringify(entries, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    renameSync(temp, path.join(userDir, FILE))
  } finally {
    rmSync(temp, { force: true })
  }
}
