import { writeFile } from 'node:fs/promises'

import { dialog } from 'electron'

import { accountSignal, stillCurrent } from '../../account-request'
import { agentAccount, callJson } from '../../agent/http'

import { listBotPackages } from './catalog'

const PREFIX = '/agent/mexerica-bot-packages/'
const METHODS = new Set(['GET', 'PUT'])
/** No dots or escapes, so a path cannot leave this route. */
const PATH = /^\/agent\/mexerica-bot-packages\/[\w/-]+$/u
const BOT = /^[A-Za-z0-9_-]{1,64}$/u

type Answer = { ok: true; body: unknown } | { ok: false; status: number; code?: string }

function refused(error: unknown): Answer {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown }

  return {
    ok: false,
    status: typeof status === 'number' ? status : 500,
    ...(typeof code === 'string' ? { code } : {}),
  }
}

/** Sends the package this app carries; the server decides what in the Bot it may change. */
async function update(bot: string, id: string): Promise<Answer> {
  const { botPackageBundle } = await import('./bundle')
  const bytes = botPackageBundle(id)

  if (!bytes || !BOT.test(bot)) return { ok: false, status: 400 }
  const account = await agentAccount()
  const response = await fetch(`${account.api}${PREFIX}bots/${bot}/update`, {
    method: 'POST',
    headers: { authorization: `Bearer ${account.token}`, 'content-type': 'application/zip' },
    signal: accountSignal(account, 120_000),
    body: Uint8Array.from(bytes),
  })

  stillCurrent(account)
  const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null

  return response.ok
    ? { ok: true, body }
    : refused({ status: response.status, code: body?.error?.code })
}

/** The packages' IPC channels, spread into the app's (main-channels.ts). */
export const botPackageChannels = {
  'mexerica:botPackages': () => listBotPackages(),
  'mexerica:botPackagesRequest': async (
    _e: unknown,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> => {
    if (!METHODS.has(method) || !PATH.test(path)) return { ok: false, status: 400 }
    try {
      return { ok: true, body: await callJson<unknown>(method, path, body) }
    } catch (error) {
      return refused(error)
    }
  },
  'mexerica:botPackageUpdate': (_e: unknown, bot: string, id: string) =>
    update(bot, id).catch(refused),
  /** True once saved, false when the person gave up. */
  'mexerica:botPackageSave': async (_e: unknown, id: string) => {
    const { botPackageBundle } = await import('./bundle')
    const bytes = botPackageBundle(id)

    if (!bytes) throw new Error('This package is unavailable.')
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: `${id}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    })

    if (canceled || !filePath) return false
    await writeFile(filePath, bytes)

    return true
  },
}
