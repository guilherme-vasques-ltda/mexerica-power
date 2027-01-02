// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { open, writeFile } from 'node:fs/promises'

import { dialog } from 'electron'

import { brandText } from '../../src/mexerica/brand.ts'
import { accountSignal, stillCurrent } from '../account-request.ts'

import { t } from '../main/i18n.ts'
import { botTemplateBundle } from './bot-templates.ts'
import { agentAccount, callJson } from './http.ts'

import type {
  BotImportPreview,
  BotImportSelection,
  BotImportStart,
  BotImportTarget,
  BotTemplateChoice,
} from '../../src/api/bot-import-types.ts'

const limit = 100_000_000
const query = (target: BotImportStart) => `?${new URLSearchParams(target).toString()}`

export async function chosenBytes(migration = false) {
  const chosen = await dialog.showOpenDialog({
    ...(!migration ? { title: 'Choose a Grok Bot export' } : {}),
    properties: ['openFile'],
    filters: [{ name: migration ? 'ZIP' : brandText('Nuphos Bot bundle'), extensions: ['zip'] }],
  })
  const path = chosen.filePaths[0]

  if (chosen.canceled || !path) return null
  const handle = await open(path, 'r')

  try {
    const stat = await handle.stat()

    if (!stat.isFile() || stat.size > limit)
      throw new RangeError('Choose a ZIP smaller than 100 MB')
    const stream = handle.createReadStream({ start: 0, end: limit, autoClose: false })
    const chunks: Buffer[] = []
    let bytes = 0

    for await (const chunk of stream) {
      const data = Buffer.from(chunk as Uint8Array)

      bytes += data.length
      if (bytes > limit) throw new RangeError('Choose a ZIP smaller than 100 MB')
      chunks.push(data)
    }

    return Buffer.concat(chunks)
  } finally {
    await handle.close()
  }
}

export async function chooseBotImport(
  target: BotImportStart,
  newCopy: boolean | string = false,
  template?: BotTemplateChoice,
): Promise<BotImportPreview | null> {
  // A template is always imported as it is now in the catalog, whichever version linked to it.
  const bytes = template
    ? await botTemplateBundle(template.id, template.name, template.schedules, template.reasons)
    : await chosenBytes()

  if (!bytes) return null

  return previewBotImport(target, bytes, newCopy)
}

export async function previewBotImport(
  target: BotImportStart,
  bytes: Uint8Array,
  newCopy: boolean | string,
  current?: Awaited<ReturnType<typeof agentAccount>>,
) {
  const account = current ?? (await agentAccount())
  const copyId = typeof newCopy === 'string' ? newCopy : crypto.randomUUID()
  const copyQuery = newCopy ? `&copyId=${encodeURIComponent(copyId)}` : ''
  const route = `/agent/bot-imports/preview${query(target)}${copyQuery}`
  const response = await fetch(`${account.api}${route}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${account.token}`, 'content-type': 'application/zip' },
    signal: accountSignal(account, 120_000),
    body: Uint8Array.from(bytes),
  })

  stillCurrent(account)
  if (!response.ok) {
    if (response.status === 404)
      throw new Error(
        brandText('This Nuphos server does not support Bot imports. Update it before importing.'),
      )
    const failure = (await response.json().catch(() => null)) as {
      error?: {
        code?: string
        message?: string
        details?: { version?: number; supported?: number }
      }
    } | null

    const { version, supported } = failure?.error?.details ?? {}

    if (
      failure?.error?.code === 'unsupported_bundle_version' &&
      typeof version === 'number' &&
      typeof supported === 'number' &&
      Number.isSafeInteger(version) &&
      Number.isSafeInteger(supported) &&
      version > supported &&
      supported > 0
    )
      throw new Error(
        t(
          'This file uses version {version}. The server reads version {supported}. Update the server and try again.',
          { version, supported },
        ),
      )

    // A proxy in front of the server (an ingress body limit, a gateway) answers without the
    // backend's JSON, so name what it refused instead of blaming the export.
    throw new Error(
      failure?.error?.message ??
        (response.status === 413
          ? brandText(
              'This Nuphos server does not accept a ZIP this large. Remove large files from the export, or ask its admin to raise the upload limit.',
            )
          : brandText(
              `The Nuphos server did not accept the export (HTTP ${String(response.status)}).`,
            )),
    )
  }

  return (await response.json()) as BotImportPreview
}

export function applyBotImport(target: BotImportTarget, id: string, selection: BotImportSelection) {
  return callJson<BotImportPreview>(
    'POST',
    `/agent/bot-imports/${encodeURIComponent(id)}/apply${query(target)}`,
    selection,
    120_000,
  )
}

export function getBotImportStatus(target: BotImportTarget, id: string) {
  return callJson<BotImportPreview>(
    'GET',
    `/agent/bot-imports/${encodeURIComponent(id)}${query(target)}`,
  )
}

export async function saveGrokExportSkill() {
  const account = await agentAccount()
  const response = await fetch(`${account.api}/agent/bot-imports/export-skill`, {
    headers: { authorization: `Bearer ${account.token}` },
    signal: accountSignal(account, 30_000),
  })

  stillCurrent(account)
  if (!response.ok) throw new Error('Could not load export instructions')
  const text = await response.text()
  const selected = await dialog.showSaveDialog({
    title: 'Save Grok Bot export skill',
    defaultPath: 'SKILL.md',
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  })

  if (selected.canceled || !selected.filePath) return
  await writeFile(selected.filePath, text, { mode: 0o600 })
}
