// What run-vault-entries.ts does on the Vault screen, and an entry another device seals.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import {
  newEntryKey,
  sealPart,
  wrapEntryKey,
} from '../../apps/desktop/electron/mexerica/vault-entries/seal.ts'

import { spawn } from './processes.ts'

import type { Page } from 'playwright-core'

/** User settings, Vault; `fresh` reloads the window first, as opening the app again would. */
export async function openVault(page: Page, fresh = false) {
  if (fresh) await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Vault', exact: true }).click()
}

/** Opens the form for `type` and fills its title and the fields named by their labels. */
export async function create(
  page: Page,
  type: string,
  values: Record<string, string>,
  title: string,
) {
  await page.getByRole('button', { name: 'New entry', exact: true }).click()
  await page
    .getByRole('group', { name: 'New entry' })
    .getByRole('button', { name: type, exact: true })
    .click()
  await page.getByLabel(/^Title/).fill(title)
  for (const [label, value] of Object.entries(values))
    await page.getByLabel(new RegExp(`^${label}`)).fill(value)
}

export async function save(page: Page, title: string) {
  await page
    .locator('form')
    .filter({ hasText: 'Shown only on your devices.' })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await page.getByText(`Saved ${title}`).first().waitFor()
}

/** A new API key entry as another device writes it, wrapped for every device given. */
export function sealedForAll(
  bound: { userId: string; id: string },
  title: string,
  devices: { id: string; publicKey: string }[],
) {
  const key = newEntryKey()
  const entry = { v: 2, type: 'api_key', title, fields: { key: 'shared-fictional-key' } }
  const summary = Buffer.from(JSON.stringify({ v: 2, type: entry.type, title }).padEnd(1024))

  return {
    summary: sealPart(key, 'summary', bound, 1, summary),
    body: sealPart(key, 'body', bound, 1, Buffer.from(JSON.stringify(entry))),
    keys: devices.map((d) => ({
      deviceId: d.id,
      wrapped: wrapEntryKey(key, bound, Buffer.from(d.publicKey, 'base64')),
    })),
    revision: null,
  }
}

/** A fixed name for a device, so the screenshots never show the host's. */
export function nameDevice(mongoUri: string, db: string, id: string, name: string) {
  execFileSync(
    'bun',
    [
      '-e',
      `import { MongoClient } from 'mongodb'
      const client = await new MongoClient(process.argv[1]).connect()
      await client.db(process.argv[2]).collection('vault_devices')
        .updateOne({ _id: process.argv[3] }, { $set: { name: process.argv[4] } })
      await client.close()`,
      mongoUri,
      db,
      id,
      name,
    ],
    { cwd: resolve(import.meta.dirname, '../../apps/backend'), timeout: 10_000 },
  )
}

/** The backend on `port`, with typed entries on. */
export function startBackend(port: string, apiUrl: string, mongoUri: string) {
  spawn('backend', ['bun', 'run', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '../../apps/backend'),
    env: {
      NODE_ENV: 'development',
      PORT: port,
      NUPHOS_JWT_SECRET: 'local-e2e-jwt-secret-not-a-production-credential',
      MONGODB_URI: mongoUri,
      MONGODB_DB: 'nuphos_e2e_vault_entries',
      ATLAS_REDIS_ENABLED: 'false',
      NUPHOS_DEV_EMAIL_OTP_LOG: 'true',
      NUPHOS_LOCAL_STACK: 'true',
      NUPHOS_BACKEND_URL: apiUrl,
      MEXERICA_VAULT_ENTRIES: 'true',
    },
  })
}
