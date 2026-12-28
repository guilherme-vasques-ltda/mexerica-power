// Why the server refused an upload, read in the app's language: each code it can answer, both when
// the upload is asked for and while the bytes go, through the real main-side handler and toast.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DriveOperation } from './contract'
import type { DriveUpload } from './useDriveUpload'
import type { IpcMainInvokeEvent } from 'electron'

const dom = new Window({ url: 'https://app.test/' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
mock.module('electron', () => ({
  app: { getPath: () => '/nowhere', getSystemLocale: () => 'pt-BR', on: () => 0 },
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  dialog: {},
  ipcMain: {},
  net: {},
  safeStorage: {},
  shell: {},
  systemPreferences: { getUserDefault: () => '' },
}))

const { authSession } = await import('../../../electron/auth-session.ts')
const { driveHandler } = await import('../../../electron/mexerica/drive.ts')
const handle = driveHandler((name) => name)
const api = 'https://server.invalid'
const ticket = `${api}/mexerica-storage/objects/ticket`

Object.assign(dom, {
  api: {
    mexericaDrive: async (team: string, op: DriveOperation) =>
      structuredClone(await handle({} as IpcMainInvokeEvent, team, op)),
  },
})

const { createRoot } = await import('react-dom/client')
const { toastManager } = await import('../../components/ui/toast')
const { useDriveUpload } = await import('./useDriveUpload')

/** What the person reads for an upload the server refuses with `code`, at once or midway. */
async function told(code: string, midway: boolean) {
  const { promise, resolve } = Promise.withResolvers<string>()

  toastManager.add = ({ title, description }) => {
    resolve(`${title as string} / ${description as string}`)

    return ''
  }
  authSession.use(api, crypto.randomUUID(), 'ana')
  globalThis.fetch = (async (url: string) =>
    midway && url !== ticket
      ? Response.json({ upload: { url: ticket } })
      : Response.json(
          { error: { code, message: 'English of the server' } },
          { status: 409 },
        )) as unknown as typeof fetch
  let upload: DriveUpload | undefined
  const Page = () => {
    upload = useDriveUpload({
      teamId: 'team',
      userId: 'ana',
      target: { scope: 'personal' },
      folder: '',
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(async () => root.render(createElement(Page)))
  await act(async () => {
    upload?.send([new File(['x'], 'a.txt')])
    await promise
  })
  await act(async () => root.unmount())

  return promise
}

const AGAIN = 'Algo deu errado. Tente de novo.'
const refusals: Record<string, string> = {
  storage_busy: 'O servidor está ocupado. Tente de novo daqui a pouco.',
  storage_ticket_invalid: AGAIN,
  storage_upload_used: AGAIN,
  storage_size_mismatch: AGAIN,
  storage_provider_unavailable: AGAIN,
  storage_quota_exceeded: 'Sem espaço. Libere espaço e tente de novo.',
  storage_file_too_large: 'O arquivo é grande demais',
  storage_invalid_name: 'Este nome tem um caractere que não pode ser usado.',
  storage_read_only: 'Você não tem permissão para mudar tudo o que está aqui.',
  storage_unavailable: 'O computador está offline. Abra-o e tente de novo.',
  mexerica_storage_disabled: 'Não disponível neste servidor',
  internal_error: 'Erro no servidor. Tente de novo mais tarde.',
  // No sentence of their own: what they name is not something the person can act on.
  storage_invalid_folder: AGAIN,
  storage_name_taken: AGAIN,
  storage_team_without_owner: AGAIN,
  not_found: AGAIN,
  invalid_request: AGAIN,
  a_code_from_a_newer_server: AGAIN,
}

for (const [code, sentence] of Object.entries(refusals))
  test(`an upload refused with ${code} says why in the app's language`, async () => {
    const said = `Não foi possível enviar o arquivo / a.txt: ${sentence}`

    assert.deepEqual([await told(code, false), await told(code, true)], [said, said])
  })
