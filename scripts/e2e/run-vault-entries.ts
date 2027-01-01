// `bun run e2e:vault-entries`: typed Vault entries (MEP-561) on Desktop with a real backend:
// each type created, search, filter, reveal and hide, copy and clear, a blank masked field kept
// on edit, a delete, and an entry sealed again after a second device leaves.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { startDesktop } from './desktop.ts'
import { artifacts, freePorts, signInCode, stopAll, until } from './processes.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'
import {
  create,
  nameDevice,
  openVault,
  save,
  shareWithNewDevice,
  startBackend,
  unwraps,
} from './vault-entries-ui.ts'

import type { Desktop } from './desktop.ts'

type Json = Record<string, any>

const [mongoPort, backendPort] = await freePorts(2)
const mongoUri = startMongo(mongoPort!)
const apiUrl = `http://127.0.0.1:${String(backendPort)}`
const email = `vault-entries-${String(Date.now())}@example.com`
// Fictional values, built at run time.
const PASSWORD = ['fictional', 'site', 'pass', '42'].join('-')
const API_KEY = ['sk', 'fictional', 'e2e', 'value'].join('_')
// A fictional PNG the document picks (the harness skips the system dialog).
const PNG = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  Buffer.from('fictional document scan'),
])
const DOCUMENT = join(artifacts, 'rg-ficticio.png')

writeFileSync(DOCUMENT, PNG)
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

try {
  console.log(`Artifacts: ${artifacts}`)
  await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri))
  startBackend(String(backendPort), apiUrl, mongoUri)
  await until('the backend to be ready', async () => (await fetch(`${apiUrl}/health/ready`)).ok)
  await ok('POST', '/auth/email/request-code', { email })
  await until('the sign-in code', async () => signInCode(email))
  const first = signInCode(email)

  token = (await ok('POST', '/auth/email/verify-code', { email, code: first })).token
  await ok('POST', '/teams', { name: 'Vault Entries E2E' })
  const userId = (await ok('GET', '/auth/me')).id as string

  check(
    'the server says v2 entries are on',
    (await ok('GET', '/mexerica-vault/capabilities')).vaultEntries?.version === 2,
  )

  // A machine whose Electron cannot start a GPU process points this at a wrapper that adds
  // --disable-gpu; CI leaves it unset.
  const override = process.env.ELECTRON_OVERRIDE_DIST_PATH

  desktop = await startDesktop(apiUrl, {
    env: {
      NUPHOS_E2E_VAULT_FILE: DOCUMENT,
      ...(override ? { ELECTRON_OVERRIDE_DIST_PATH: override } : {}),
    },
  })
  const { page } = desktop

  page.setDefaultTimeout(30_000)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.locator('input[type=email]').fill(email)
  await pause(61_000)
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByText('Enter the 6-digit code').waitFor()
  await until('a second sign-in code', async () => signInCode(email) !== first)
  await page.locator('input[placeholder="000000"]').fill(signInCode(email) ?? '')
  await openVault(page)
  await page.getByRole('button', { name: 'Add this computer' }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor()
  const mine = ((await ok('GET', '/vault/devices')).devices as Json[])[0]!.id as string

  nameDevice(mongoUri, 'nuphos_e2e_vault_entries', mine, 'This Mac (Desktop)')

  // Read the vault again, so the screenshots show the fixed name and never the host's.
  await openVault(page, true)
  await page.getByRole('button', { name: /^Devices and security/ }).click()
  await page.getByText('This Mac (Desktop)').first().waitFor()

  // One entry of each type the screens offer.
  await create(
    page,
    'Website login',
    { Website: 'https://banco.example/entrar', Login: 'maria.souza', Password: PASSWORD },
    'Banco X',
  )
  await page.getByLabel(/^Name for Agents/).fill('Banco X')
  await shot('01-novo-login-de-site')
  await save(page, 'Banco X')
  await create(page, 'API key', { Key: API_KEY }, 'Pagamentos · testes')
  await save(page, 'Pagamentos · testes')
  await create(
    page,
    'Username and password',
    { Username: 'admin.equipe', Password: PASSWORD },
    'Painel da equipe',
  )
  await save(page, 'Painel da equipe')
  await create(
    page,
    'Identity',
    {
      'Full name': 'Maria Exemplo Souza',
      'Main phone': '+55 11 90000-0000',
      'Home address': 'Rua Exemplo, 100',
    },
    'Perfil pessoal',
  )
  await shot('02-nova-identidade')
  await save(page, 'Perfil pessoal')
  await create(
    page,
    'Secure note',
    { Text: 'Passo 1: ligar para o suporte.\nPasso 2: pedir o código.' },
    'Instruções de recuperação',
  )
  await save(page, 'Instruções de recuperação')
  await create(page, 'Document', { Category: 'RG', Number: '00.000.000-0' }, 'RG da Maria')
  await page.getByRole('button', { name: 'Choose a file…' }).click()
  await page.getByText('rg-ficticio.png').waitFor()
  await shot('02b-novo-documento')
  await save(page, 'RG da Maria')
  check('six entries are saved', (await entries()).length === 6)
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
  await page.getByRole('searchbox', { name: 'Search the Vault' }).fill('banco')
  await page.getByText('Pagamentos · testes', { exact: true }).waitFor({ state: 'hidden' })
  check(
    'search keeps the matching entry',
    await page.getByText('Banco X', { exact: true }).isVisible(),
  )
  await shot('04-busca')
  await page.getByRole('searchbox', { name: 'Search the Vault' }).fill('')
  const filters = page.getByRole('group', { name: 'Filter by type' })

  await filters.getByRole('button', { name: /^Personal data/ }).click()
  await page.getByText('Banco X', { exact: true }).waitFor({ state: 'hidden' })
  check(
    'the type filter keeps the identity only',
    await page.getByText('Perfil pessoal', { exact: true }).isVisible(),
  )
  await shot('05-filtro-identidade')
  await filters.getByRole('button', { name: /^All/ }).click()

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

  // Edit, leaving the password blank: it keeps its value, and the entry stays open.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel(/^Title/).fill('Banco X (conta PJ)')
  await shot('08-editar-senha-em-branco')
  await save(page, 'Banco X (conta PJ)')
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
  await until('the delete', async () => (await entries()).length === 5)

  // The document's file comes back whole only as a copy the person saves.
  await page.getByRole('button', { name: /RG da Maria/ }).click()
  await page.getByText('rg-ficticio.png').waitFor()
  await page.getByRole('button', { name: 'Save a copy…' }).click()
  await page.getByText('Copy saved.').first().waitFor()
  await shot('08b-documento-copia')
  const copy = readFileSync(join(artifacts, 'saved', 'rg-ficticio.png'))

  check('the saved copy of the document file is the file picked', copy.equals(PNG))

  // A second device, approved, shares one entry; removing it has the app seal that entry again.
  const { id, bound, studio } = await shareWithNewDevice(ok, userId, 'Chave compartilhada')

  await openVault(page, true)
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
  check(
    'the departed device cannot unwrap the new key',
    !unwraps((after.keys as Json[])[0]!.wrapped as string, bound, studio.privateKey),
  )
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
