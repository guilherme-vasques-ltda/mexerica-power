// What run-vault-entries.ts does on the Vault screen, and an entry another device seals.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import {
  newEntryKey,
  sealPart,
  unwrapEntryKey,
  wrapEntryKey,
} from '../../apps/desktop/electron/mexerica/vault-entries/seal.ts'
import { generateDeviceKey } from '../../apps/desktop/electron/vault/crypto.ts'

import { artifacts, spawn } from './processes.ts'

import type { Page } from 'playwright-core'

/** User settings, Vault; `fresh` reloads the window first, as opening the app again would. */
export async function openVault(page: Page, fresh = false) {
  if (fresh) await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Keys and passwords', exact: true }).click()
  await page.getByRole('button', { name: /^Vault/ }).click()
}

const picker = (page: Page) => page.getByRole('dialog', { name: 'What do you want to save?' })

/** Picks a category in "Add", and the second kind of it when `kind` names one. */
async function add(page: Page, category: string, kind?: string) {
  await picker(page)
    .getByRole('button', { name: new RegExp(`^${category}`) })
    .click()
  if (kind) await page.getByRole('radio', { name: kind }).click()
}

/** Opens the form of a key saved by name, which is the only form when the server keeps no entries. */
export async function addNamedKey(page: Page) {
  const name = page.getByRole('textbox', { name: 'Name', exact: true })

  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await picker(page).or(name).first().waitFor()
  if (await picker(page).isVisible())
    await add(page, 'Access keys', 'For programs and the terminal')
  await name.waitFor()
}

/** Where "Add" keeps each type: its category, and its kind when it is not the first. */
const PLACE: Record<string, [category: string, kind?: string]> = {
  'Website login': ['Passwords'],
  'Username and password': ['Passwords', 'App or device'],
  'API key': ['Access keys'],
  Document: ['Documents'],
  Identity: ['Personal data'],
  'Secure note': ['Notes'],
}

/** Opens the form for `type` and fills its title and the fields named by their labels. */
export async function create(
  page: Page,
  type: string,
  values: Record<string, string>,
  title: string,
) {
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await add(page, ...PLACE[type]!)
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
      await client.db(process.argv[4]).collection('vault_devices')
        .updateOne({ _id: process.argv[2] }, { $set: { name: process.argv[3] } })
      await client.close()`,
      mongoUri,
      id,
      name,
      db,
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
      // The Vault's own folder for document files, as the recipe's volume.
      MEXERICA_VAULT_FILES_DIR: resolve(artifacts, 'vault-files'),
    },
  })
}

type Ok = (method: string, path: string, body?: unknown) => Promise<Record<string, any>>

/** A second device, approved, and a new entry `title` wrapped for it and every other device. */
export async function shareWithNewDevice(ok: Ok, userId: string, title: string) {
  const studio = generateDeviceKey()
  const { device } = await ok('POST', '/vault/devices', {
    name: 'Studio Mac',
    publicKey: studio.publicKey.toString('base64'),
  })

  await ok('POST', `/vault/devices/${String(device.id)}/approve`, {})
  const { devices } = await ok('GET', '/vault/devices')
  const id = randomUUID()
  const bound = { userId, id }

  await ok('PUT', `/mexerica-vault/entries/${id}`, sealedForAll(bound, title, devices))

  return { id, bound, studio }
}

/** Whether `privateKey` unwraps `wrapped` for the entry `bound` names. */
export function unwraps(
  wrapped: string,
  bound: { userId: string; id: string },
  privateKey: Buffer,
) {
  try {
    unwrapEntryKey(wrapped, bound, privateKey)

    return true
  } catch {
    return false
  }
}
