import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { parseConnectAiLinks } from '../../../../src/mexerica/connect-ai/links.ts'
import { readInstances } from '../../local-runtime/agent-instances.ts'
import { userDir } from '../../local-runtime/controller-types.ts'
import { compatibleStore, readCustomProviders } from '../../local-runtime/custom-provider.ts'
import { credentialRef, isCompatibleConnection } from '../compatible-connection.ts'

import type { ConnectAiLink } from '../../../../src/mexerica/connect-ai/links.ts'
import type { KeyStore } from '../compatible-connection.ts'

export type VisionSession = {
  userId: string
  api: string
  epoch: number
  signal: AbortSignal
}

function localFile(directory: string, name: string) {
  const file = path.join(directory, name)
  const stat = lstatSync(file, { throwIfNoEntry: false })

  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync(file) !== file) return null

  return file
}

function linkedCards(account: string) {
  const file = localFile(account, 'mexerica-connect-ai.json')

  if (!file || !localFile(account, 'instances.json')) return []
  const links = parseConnectAiLinks(JSON.parse(readFileSync(file, 'utf8')))
  const ready = readInstances(account).filter(
    (item) => item.provider === 'opencode' && item.state === 'ready',
  )

  return links.filter((link) => ready.some((item) => item.instanceId === link.instanceId))
}

function card(dir: string, session: VisionSession, keys: KeyStore, link?: ConnectAiLink) {
  if (!localFile(dir, 'custom-providers.json')) return []
  const saved = readCustomProviders(dir).opencode

  if (!isCompatibleConnection(saved) || !saved[credentialRef] || !saved.name) return []
  const { userId, api, epoch } = session
  const { name, models, type, baseUrl } = saved
  const id = createHash('sha256')
    .update(
      JSON.stringify([userId, api, epoch, link, name, models, type, baseUrl, saved[credentialRef]]),
    )
    .digest('hex')

  return [
    {
      provider: { id, name, models, host: new URL(baseUrl).host },
      type,
      baseUrl,
      readKey: () => compatibleStore(keys, dir).read(saved),
    },
  ]
}

// A removed card must never reappear as an independent connection.
export function visionCards(directory: string, session: VisionSession, keys: KeyStore) {
  const { userId } = session

  if (!userId || ['.', '..'].includes(userId) || /[\\/:]/u.test(userId)) return []
  try {
    const root = realpathSync(directory)
    const account = userDir(root, userId)
    const own = card(account, session, keys)

    return [
      ...own,
      ...linkedCards(account).flatMap((link) =>
        card(userDir(path.join(root, 'instances', link.instanceId), userId), session, keys, link),
      ),
    ]
  } catch {
    return []
  }
}

export type VisionCard = ReturnType<typeof visionCards>[number]
