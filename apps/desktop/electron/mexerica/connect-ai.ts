// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Connect your AI: each connected card is an OpenCode runtime added on this computer, with its
// own folder, key and sessions. Which added runtimes are cards is ours, in a file beside the
// account's runtimes; the person sees the card, never the OpenCode behind it.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { keyIssuerConflict } from '../../src/mexerica/connect-ai/apiKeyIssuer.ts'
import { connectAiProviderFor } from '../../src/mexerica/connect-ai/catalog.ts'
import { parseConnectAiLinks } from '../../src/mexerica/connect-ai/links.ts'
import { stillCurrent } from '../account-request.ts'
import { authSession } from '../auth-session.ts'
import { engineCatalog, reconnectLocalRuntime } from '../main/local-runtime/index.ts'
import { offeredModels } from '../main/mexerica/ai-gateway-config.ts'
import { engineActive } from '../main/mexerica/engine/activation.ts'
import { refreshBorrowed } from '../main/mexerica/engine/announcement.ts'
import { provedKeyFailure } from '../main/mexerica/provider-key-proof.ts'

import { appWindow } from './app-window.ts'
import { modelCheck } from './model-check.ts'

import type { ConnectAiLink } from '../../src/mexerica/connect-ai/links.ts'
import type { IpcMainInvokeEvent } from 'electron'

const FILE = 'mexerica-connect-ai.json'

function linksFile(): string | null {
  const { userId } = authSession.context()

  return userId ? path.join(app.getPath('userData'), 'local-runtime', 'users', userId, FILE) : null
}

export function readLinks(): ConnectAiLink[] {
  const file = linksFile()

  if (!file) return []
  let text: string

  try {
    text = readFileSync(file, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw cause
  }
  try {
    return parseConnectAiLinks(JSON.parse(text))
  } catch {
    return []
  }
}

export function writeLinks(links: ConnectAiLink[]) {
  const file = linksFile()

  if (!file) throw new Error('Sign in first.')
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(`${file}.tmp`, JSON.stringify(links), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

/** The Connect your AI IPC channels, spread into the app's (main.ts). */
export const connectAiChannels = {
  'agent:mexericaAiOffered': async () => (await offeredModels(authSession.context())).length > 0,
  'agent:mexericaConnectAiProveKey': async (
    _e: unknown,
    baseUrl: unknown,
    protocol: unknown,
    key: unknown,
  ) => {
    if (
      typeof baseUrl !== 'string' ||
      (protocol !== 'openai-chat' && protocol !== 'anthropic-messages') ||
      typeof key !== 'string'
    )
      throw new Error('Invalid request.')
    const card = connectAiProviderFor(baseUrl)

    if (!/^\S{1,4096}$/u.test(key.trim()) || (card && keyIssuerConflict(card.id, key)))
      return { failure: { reason: 'key', request: '' } }

    return provedKeyFailure(baseUrl, protocol, key.trim())
  },
  'agent:mexericaAiModels': async (event: IpcMainInvokeEvent, userId: string) => {
    if (!appWindow(event)) return []
    const account = authSession.context()

    if (!userId || account.userId !== userId || !engineActive(account.signal)) return []
    const models = await offeredModels(account)

    stillCurrent(account)

    return models
  },
  /** "Connect this computer": dials it again, so the person never meets the tunnel. */
  'agent:mexericaConnectComputer': () => reconnectLocalRuntime(),
  'agent:mexericaConnectAiLinks': () => readLinks(),
  'agent:mexericaConnectAiLink': async (_e: unknown, value: unknown) => {
    const [link] = parseConnectAiLinks([value])

    if (!link) throw new Error('Invalid connection.')
    writeLinks([...readLinks().filter((item) => item.instanceId !== link.instanceId), link])
    await refreshBorrowed(engineCatalog, link.instanceId)

    return readLinks()
  },
  'agent:mexericaConnectAiUnlink': async (_e: unknown, instanceId: unknown) => {
    writeLinks(readLinks().filter((item) => item.instanceId !== instanceId))
    await refreshBorrowed(engineCatalog, instanceId)

    return readLinks()
  },
  'agent:mexericaModelCheck': (event: IpcMainInvokeEvent, input: unknown) =>
    engineActive(authSession.context().signal) ? modelCheck(event, input) : { status: 'cancelled' },
}
