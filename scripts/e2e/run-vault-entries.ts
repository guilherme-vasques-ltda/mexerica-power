// `bun run e2e:vault-entries`: the Desktop app's typed Vault entries (MEP-561) against a real
// backend and MongoDB with MEXERICA_VAULT_ENTRIES on. It creates one entry of each type the
// screens offer, searches and filters, reveals a masked field and sees it hide again, copies one
// and sees the clipboard clear, edits leaving a masked field blank, deletes one, and checks that
// removing a second device has the app seal again what that device could open.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import { generateDeviceKey } from '../../apps/desktop/electron/vault/crypto.ts'
import {
  newEntryKey,
  sealPart,
  unwrapEntryKey,
  wrapEntryKey,
} from '../../apps/desktop/electron/mexerica/vault-entries/seal.ts'

import { startDesktop } from './desktop.ts'
import { artifacts, freePorts, signInCode, spawn, stopAll, until } from './processes.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'

import type { Desktop } from './desktop.ts'

type Json = Record<string, any>

const [mongoPort, backendPort] = await freePorts(2)
const mongoUri = startMongo(mongoPort!)
const apiUrl = `http://127.0.0.1:${String(backendPort)}`
const email = `vault-entries-${String(Date.now())}@example.com`
// Fictional values, built at run time.
const PASSWORD = ['fictional', 'site', 'pass', '42'].join('-')
const API_KEY = ['sk', 'fictional', 'e2e', 'value'].join('_')
let token = ''
let desktop: Desktop | undefined
let failed = false

const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(apiUrl + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return { status: response.status, body: (await response.json().catch(() => ({}))) as Json }
}
const ok = async (method: string, path: string, body?: unknown) => {
  const { status, body: json } = await call(method, path, body)

  if (status >= 400) throw new Error(`${method} ${path} answered ${String(status)}`)

  return json
}
const check = (label: string, pass: boolean) => {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`)
  if (!pass) failed = true
}
const entries = async () => (await ok('GET', '/mexerica-vault/entries')).entries as Json[]
const shot = (name: string) => desktop!.page.screenshot({ path: `${artifacts}/${name}.png` })
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function openVault(fresh = false) {
  const { page } = desktop!

  if (fresh) await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Vault', exact: true }).click()
}

async function create(type: string, values: Record<string, string>, title: string) {
  const { page } = desktop!

  await page.getByRole('button', { name: 'New entry', exact: true }).click()
  await page
    .getByRole('group', { name: 'New entry' })
    .getByRole('button', { name: type, exact: true })
    .click()
  await page.getByLabel(/^Title/).fill(title)
  for (const [label, value] of Object.entries(values))
    await page.getByLabel(new RegExp(`^${label}`)).fill(value)
}

async function save(title: string) {
  const { page } = desktop!

  await page
    .locator('form')
    .filter({ hasText: 'Shown only on your devices.' })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await page.getByText(`Saved ${title}`).first().waitFor()
}

try {
  console.log(`Artifacts: ${artifacts}`)
  await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri))
  spawn('backend', ['bun', 'run', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '../../apps/backend'),
    env: {
      NODE_ENV: 'development',
      PORT: String(backendPort),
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
  await until('the backend to be ready', async () => (await fetch(`${apiUrl}/health/ready`)).ok)
  await ok('POST', '/auth/email/request-code', { email })
  await until('the sign-in code', async () => signInCode(email))
  const first = signInCode(email)

  token = (await ok('POST', '/auth/email/verify-code', { email, code: first })).token
  await ok('POST', '/teams', { name: 'Vault Entries E2E' })
  const me = await ok('GET', '/auth/me')
  const userId = ((me.user as Json | undefined)?.id ?? me.id) as string

  check(
    'the server says v2 entries are on',
    (await ok('GET', '/mexerica-vault/capabilities')).vaultEntries?.version === 2,
  )

  // A machine whose Electron cannot start a GPU process points this at a wrapper that adds
  // --disable-gpu; CI leaves it unset.
  const override = process.env.ELECTRON_OVERRIDE_DIST_PATH

  desktop = await startDesktop(
    apiUrl,
    override ? { env: { ELECTRON_OVERRIDE_DIST_PATH: override } } : {},
  )
  const { page } = desktop

  page.setDefaultTimeout(30_000)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.locator('input[type=email]').fill(email)
  await pause(61_000)
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByText('Enter the 6-digit code').waitFor()
  await until('a second sign-in code', async () => signInCode(email) !== first)
  await page.locator('input[placeholder="000000"]').fill(signInCode(email) ?? '')
  await openVault()
  await page.getByRole('button', { name: 'Add this computer' }).click()
  await page.getByRole('heading', { name: 'Entries' }).waitFor()
  const mine = ((await ok('GET', '/vault/devices')).devices as Json[])[0]!.id as string

  execFileSync(
    'bun',
    [
      '-e',
      `import { MongoClient } from 'mongodb'
      const client = await new MongoClient(process.argv[1]).connect()
      await client.db('nuphos_e2e_vault_entries').collection('vault_devices')
        .updateOne({ _id: process.argv[2] }, { $set: { name: 'This Mac (Desktop)' } })
      await client.close()`,
      mongoUri,
      mine,
    ],
    { cwd: resolve(import.meta.dirname, '../../apps/backend'), timeout: 10_000 },
  )

  // Read the vault again, so the screenshots show the fixed name and never the host's.
  await openVault(true)
  await page.getByText('This Mac (Desktop)').first().waitFor()

  // One entry of each type the screens offer.
  await create(
    'Website login',
    { Website: 'https://banco.example/entrar', Login: 'maria.souza', Password: PASSWORD },
    'Banco X',
  )
  await page.getByLabel(/^Name for Bots/).fill('Banco X')
  await shot('01-novo-login-de-site')
  await save('Banco X')
  await create('API key', { Key: API_KEY }, 'Pagamentos · testes')
  await save('Pagamentos · testes')
  await create(
    'Username and password',
    { Username: 'admin.equipe', Password: PASSWORD },
    'Painel da equipe',
  )
  await save('Painel da equipe')
  await create(
    'Identity',
    {
      'Full name': 'Maria Exemplo Souza',
      'Main phone': '+55 11 90000-0000',
      'Home address': 'Rua Exemplo, 100',
    },
    'Perfil pessoal',
  )
  await shot('02-nova-identidade')
  await save('Perfil pessoal')
  await create(
    'Secure note',
    { Text: 'Passo 1: ligar para o suporte.\nPasso 2: pedir o código.' },
    'Instruções de recuperação',
  )
  await save('Instruções de recuperação')
  check('five entries are saved', (await entries()).length === 5)
  const stored = JSON.stringify(await entries())

  check(
    'the server holds no title, type or value in the clear',
    ![
      'Banco X',
      'banco.example',
      'maria.souza',
      PASSWORD,
      API_KEY,
      'Maria Exemplo',
      'site',
      'identity',
    ].some((s) => stored.includes(s)),
  )
  await shot('03-lista')

  // Search and filter.
  await page.getByRole('textbox', { name: 'Search by title' }).fill('banco')
  await page.getByText('Pagamentos · testes', { exact: true }).waitFor({ state: 'hidden' })
  check(
    'search keeps the matching entry',
    await page.getByText('Banco X', { exact: true }).isVisible(),
  )
  await shot('04-busca')
  await page.getByRole('textbox', { name: 'Search by title' }).fill('')
  await page.getByRole('combobox', { name: 'Filter by type' }).click()
  await page.getByRole('option', { name: 'Identity' }).click()
  await page.getByText('Banco X', { exact: true }).waitFor({ state: 'hidden' })
  check(
    'the type filter keeps the identity only',
    await page.getByText('Perfil pessoal', { exact: true }).isVisible(),
  )
  await shot('05-filtro-identidade')
  await page.getByRole('combobox', { name: 'Filter by type' }).click()
  await page.getByRole('option', { name: 'All types' }).click()

  // Reveal a masked field, and see it hide again after 20 s.
  await page.getByRole('button', { name: /Banco X/ }).click()
  await page.getByText('maria.souza').waitFor()
  check('the password starts hidden', !(await page.getByText(PASSWORD).isVisible()))
  await shot('06-ficha-site')
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await page.getByText(PASSWORD).waitFor()
  await shot('07-senha-revelada')
  await pause(21_000)
  check(
    'the revealed password hides again after 20 s',
    !(await page.getByText(PASSWORD).isVisible()),
  )

  // Copy the password, and see the clipboard clear after 30 s.
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())

  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'])
    .catch(() => {})
  const copyButtons = page.getByRole('button', { name: 'Copy', exact: true })

  await copyButtons.nth(2).click()
  await page.getByText('Copied. The clipboard clears in 30 seconds.').first().waitFor()
  check('copying puts the password on the clipboard', (await clipboard()) === PASSWORD)
  await pause(31_000)
  check('the clipboard is cleared after 30 s', (await clipboard()) === '')

  // Edit, leaving the password blank: it keeps its value.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel(/^Title/).fill('Banco X (conta PJ)')
  await shot('08-editar-senha-em-branco')
  await save('Banco X (conta PJ)')
  // A saved entry stays open.
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  check(
    'an edit with the password left blank keeps it',
    await page
      .getByText(PASSWORD)
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false),
  )
  await page.getByRole('button', { name: 'Hide', exact: true }).click()

  // Delete the note.
  await page.getByRole('button', { name: /Instruções de recuperação/ }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await until('the delete', async () => (await entries()).length === 4)
  check('deleting removes the entry', (await entries()).length === 4)

  // A second device, approved, shares one entry; removing it has the app seal that entry again.
  const studio = generateDeviceKey()
  const added = (
    await ok('POST', '/vault/devices', {
      name: 'Studio Mac',
      publicKey: studio.publicKey.toString('base64'),
    })
  ).device as Json

  await ok('POST', `/vault/devices/${String(added.id)}/approve`, {})
  const devices = (await ok('GET', '/vault/devices')).devices as Json[]
  const id = randomUUID()
  const bound = { userId, id }
  const key = newEntryKey()
  const entry = {
    v: 2,
    type: 'api_key',
    title: 'Chave compartilhada',
    fields: { key: 'shared-fictional-key' },
  }
  const summary = Buffer.from(
    JSON.stringify({ v: 2, type: entry.type, title: entry.title }).padEnd(1024),
  )

  await ok('PUT', `/mexerica-vault/entries/${id}`, {
    summary: sealPart(key, 'summary', bound, 1, summary),
    body: sealPart(key, 'body', bound, 1, Buffer.from(JSON.stringify(entry))),
    keys: devices.map((d) => ({
      deviceId: d.id,
      wrapped: wrapEntryKey(key, bound, Buffer.from(d.publicKey as string, 'base64')),
    })),
    revision: null,
  })
  await openVault(true)
  await page.getByText('Chave compartilhada').waitFor()
  await shot('09-ficha-compartilhada-com-studio')
  await page.getByRole('button', { name: 'Remove', exact: true }).nth(1).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await until(
    'the entry sealed again',
    async () => {
      const found = (await entries()).find((e) => e.id === id)

      return found?.revision === 2 && found.rekey === false
    },
    60_000,
  )
  const after = (await entries()).find((e) => e.id === id)!

  check(
    'after the device left, the entry is sealed again by the app',
    after.revision === 2 && !after.rekey,
  )
  check(
    'the entry is wrapped only for this computer',
    (after.keys as Json[]).map((k) => k.deviceId).join() === mine,
  )
  let oldKeyOpens = true

  try {
    unwrapEntryKey((after.keys as Json[])[0]!.wrapped as string, bound, studio.privateKey)
  } catch {
    oldKeyOpens = false
  }
  check('the departed device cannot unwrap the new key', !oldKeyOpens)
  await shot('10-depois-de-remover-o-studio')
} catch (error) {
  failed = true
  console.error(error)
  await desktop?.page.screenshot({ path: `${artifacts}/vault-entries-failed.png` }).catch(() => {})
} finally {
  await desktop?.close(failed)
  await stopAll()
}
console.log(failed ? `FAIL: see ${artifacts}` : 'PASS the typed vault entries flow')
process.exit(failed ? 1 : 0)
