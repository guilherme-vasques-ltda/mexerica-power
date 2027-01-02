// Throwaway rehearsal, never merged. On the installed Desktop: a reopened mail draft survives the
// late confirmation of the first send, and the approved versions list follows folder and title.
// Only the mail provider is simulated.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { MongoClient } from '../../apps/backend/node_modules/mongodb/lib/index.js'
import { startMailServers } from '../../apps/backend/src/mexerica/mail/test-servers.ts'

import { must } from './binding-access-scenarios.ts'
import { launch, reload, shot, signIn } from './pi-installed-app.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({
  options: { app: { type: 'string' }, rounds: { type: 'string', default: '10' } },
})
const executable = resolve(values.app!)
const rounds = Number(values.rounds)
let app: Open | undefined
const { note, fail, check, failed } = report(() => app)
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

if (process.platform === 'win32')
  process.env.PATH = `C:\\Program Files\\Git\\usr\\bin;${process.env.PATH}`
// test-servers.ts is written for Bun; the one Bun call it makes is to openssl.
;(globalThis as Json).Bun ??= {
  spawnSync: ([command, ...args]: string[]) => {
    try {
      execFileSync(command!, args, { stdio: 'ignore' })

      return { success: true }
    } catch {
      return { success: false }
    }
  },
}

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const mail = await startMailServers()
  const server = await startServer({
    LINEAR_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
    MEXERICA_E2E_MAIL: JSON.stringify({
      imap: (await mail.dial({ host: 'mail.example.com', port: 993, security: 'tls' })).port,
      smtp: (await mail.dial({ host: 'mail.example.com', port: 465, security: 'tls' })).port,
      ca: mail.pair.cert,
    }),
  })
  const { stack, as } = server
  const made = async (path: string, body: unknown) => {
    const answer = await as('POST', path, body)

    must(answer.status < 300, `${path} to answer, got ${answer.status} ${answer.text}`)

    return answer.body as Json
  }

  await made(`/mexerica-mail/v1/${stack.teamId}/activate`, {})
  await made(`/mexerica-mail/v1/${stack.teamId}/accounts`, {
    address: 'ana@example.com',
    displayName: 'Ana',
    password: ['fictional', 'secret'].join('-'),
    imap: { host: 'mail.example.com', port: 993, security: 'tls' },
    smtp: { host: 'mail.example.com', port: 465, security: 'tls' },
  })
  const mongo = await new MongoClient(stack.mongoUri, { directConnection: true }).connect()
  const drafts = mongo.db('nuphos_e2e').collection('mexerica_mail_drafts')

  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(executable, stack.email, profile())
  await signIn(app)
  const { page } = app

  const team = `/teams/${stack.teamId}`
  const project = await made(`${team}/mexerica-projects`, { name: 'Safra' })
  const projectId = String((project.project ?? project.item ?? project).id)
  const deliverablesPath = `${team}/mexerica-project-deliverables/${projectId}`
  const deliverable = async (title: string, folder = '') => {
    const { item } = await made(deliverablesPath, { kind: 'plan', title, folder, content: 'v1' })

    return String((item as Json).id)
  }
  const approve = (id: string, revision: number) =>
    made(`${deliverablesPath}/${id}/versions/${String(revision)}/approval`, {
      expectedApproval: null,
    })
  const zeta = await deliverable('Zeta')
  const alfa = await deliverable('Alfa', 'Pasta')
  const plano = await deliverable('Plano')
  const second = await as('PATCH', `${deliverablesPath}/${plano}`, {
    expectedRevision: 1,
    content: 'v2',
  })

  must(second.status === 200, `the second version to be saved, got ${second.text}`)
  await approve(alfa, 1)
  await approve(zeta, 1)
  await approve(plano, 2)
  await approve(plano, 1)

  const openDrafts = async () => {
    await reload(page)
    await page.getByRole('button', { name: 'Email', exact: true }).click()
    await page
      .getByRole('button', { name: /^Drafts/ })
      .first()
      .click()
  }
  const openDraft = async (subject: string) => {
    await openDrafts()
    await page.getByRole('button', { name: new RegExp(subject) }).click()
  }
  const listed = (name: string) => page.getByText(name).filter({ visible: true }).first().waitFor()
  const attach = async (name: string) => {
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from(name),
      })
    await listed(name)
    await page.getByText('Draft saved', { exact: true }).first().waitFor()
  }
  const draftKept = async (round: number) => {
    const subject = `Round-${String(round).padStart(2, '0')}`
    const held = Promise.withResolvers<void>()

    mail.sending.taken = () => held.promise
    try {
      await reload(page)
      await page.getByRole('button', { name: 'Email', exact: true }).click()
      await page.getByRole('button', { name: 'New email' }).first().click()
      await page.getByRole('textbox', { name: 'To', exact: true }).fill('bia@example.com')
      await page.getByRole('textbox', { name: 'Subject', exact: true }).fill(subject)
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello')
      await attach(`first-${subject}.txt`)
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await until('the message to reach the provider', async () => mail.received.length === round)
      // The provider has taken too long to confirm: the server no longer counts on an answer.
      const aged = await drafts.updateMany(
        { state: 'sending' },
        { $set: { sendingSince: new Date(0) } },
      )

      must(aged.modifiedCount === 1, `one draft to be waiting, got ${String(aged.modifiedCount)}`)
      await openDraft(subject)
      await page.getByRole('button', { name: 'Try again', exact: true }).click()
      await attach(`second-${subject}.txt`)
    } finally {
      held.resolve()
    }
    // The first send is confirmed only now; the server acts on it before the screen is read again.
    await pause(8000)
    await openDraft(subject)
    await listed(`first-${subject}.txt`)
    await listed(`second-${subject}.txt`)
    await shot(page, `draft-${subject}`)
    must(mail.received.length === round, 'the message to have gone out once')
  }
  const expected = ['Plano · v1', 'Plano · v2', 'Zeta · v1', 'Pasta / Alfa · v1'].map(
    (name) => `Select ${name}`,
  )
  const approvedList = async (round: number) => {
    const gone = await deliverable(`Temp ${String(round)}`)

    await approve(gone, 1)
    await reload(page)
    await page.getByRole('button', { name: 'See the work in Safra' }).first().dispatchEvent('click')
    await page
      .getByRole('button', { name: 'Project settings', exact: true })
      .first()
      .dispatchEvent('click')
    await page
      .getByRole('button', { name: 'Deliverables', exact: true })
      .filter({ visible: true })
      .first()
      .click()
    const open = page.getByRole('button', { name: 'Download approved versions', exact: true })
    const dialog = page.getByRole('dialog', { name: 'Download approved versions' })
    const names = async () => {
      await dialog.getByRole('checkbox').first().waitFor()

      return dialog
        .getByRole('checkbox')
        .evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')))
    }
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

    await open.click()
    const before = await names()
    const withTemp = [
      ...expected.slice(0, 2),
      `Select Temp ${String(round)} · v1`,
      ...expected.slice(2),
    ]

    must(same(before, withTemp), `the approved versions in order, got ${JSON.stringify(before)}`)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    const trashed = await as('DELETE', `${deliverablesPath}/${gone}?expectedRevision=1`)

    must(trashed.status === 204, `the item to go to the trash, got ${trashed.text}`)
    await open.click()
    await until('the item in the trash to leave the list', async () =>
      same(await names(), expected),
    )
    await shot(page, `approved-${String(round)}`)
  }

  for (let round = 1; round <= rounds; round++)
    await check(`round ${String(round)}: a reopened draft survives the late confirmation`, () =>
      draftKept(round),
    )
  for (let round = 1; round <= rounds; round++)
    await check(
      `round ${String(round)}: approved versions in order, without the trashed item`,
      () => approvedList(round),
    )
  await mongo.close()
  mail.close()
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app)
  await stopAll()
  endStores()
}
process.exit(failed() ? 1 : 0)
