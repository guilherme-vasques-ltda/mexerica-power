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
import type { ImageConnection, ImageConnections } from '../image-connections.ts'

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

function externalCard(dir: string, keys: KeyStore, link?: ConnectAiLink): ImageConnection[] {
  if (!localFile(dir, 'custom-providers.json')) return []
  const saved = readCustomProviders(dir).opencode

  if (!isCompatibleConnection(saved) || !saved[credentialRef] || !saved.name) return []
  const { name, models, type, baseUrl } = saved

  return [
    {
      revision: JSON.stringify([link, saved[credentialRef]]),
      sourceInstanceId: link?.instanceId,
      name,
      models,
      type,
      baseUrl,
      readKey: () => compatibleStore(keys, dir).read(saved),
    },
  ]
}

// A removed card must never reappear as an independent connection.
function externalCards(directory: string, userId: string, keys: KeyStore) {
  try {
    const root = realpathSync(directory)
    const account = userDir(root, userId)
    const own = externalCard(account, keys)

    return [
      ...own,
      ...linkedCards(account).flatMap((link) =>
        externalCard(userDir(path.join(root, 'instances', link.instanceId), userId), keys, link),
      ),
    ]
  } catch {
    return []
  }
}

function paired(external: ImageConnection, direct: ImageConnection) {
  return (
    external.sourceInstanceId !== undefined &&
    external.sourceInstanceId === direct.sourceInstanceId &&
    external.type === direct.type &&
    external.baseUrl === direct.baseUrl &&
    external.models.length === direct.models.length &&
    external.models.every((model) => direct.models.includes(model))
  )
}

function describe(session: VisionSession, origin: 'direct' | 'external', card: ImageConnection) {
  const { userId, api, epoch } = session
  const { revision, sourceInstanceId, name, models, type, baseUrl, readKey } = card
  const identity = [userId, api, epoch, origin, revision, sourceInstanceId]
  const id = createHash('sha256')
    .update(JSON.stringify([...identity, name, models, type, baseUrl]))
    .digest('hex')

  return {
    provider: { id, name, models: [...models], host: new URL(baseUrl).host },
    type,
    baseUrl,
    readKey,
  }
}

export function savedDirectVisionCards(session: VisionSession, connections: ImageConnections) {
  const direct = connections.list?.(session.userId, session.api) ?? []

  return direct.map((item) => ({
    ...describe(session, 'direct', item),
    engineInstanceId: item.engineInstanceId,
    credentialRevision: item.revision,
    googleAuthority: item.googleAuthority,
  }))
}

export function visionCards(
  directory: string,
  session: VisionSession,
  keys: KeyStore,
  connections?: ImageConnections,
) {
  const { userId, api } = session

  if (!userId || ['.', '..'].includes(userId) || /[\\/:]/u.test(userId)) return []
  try {
    const direct = connections?.list?.(userId, api) ?? []
    const external = externalCards(directory, userId, keys)

    return [
      ...direct.map((item) => describe(session, 'direct', item)),
      ...external
        .filter((item) => !direct.some((other) => paired(item, other)))
        .map((item) => describe(session, 'external', item)),
    ]
  } catch {
    return []
  }
}

export type VisionCard = ReturnType<typeof visionCards>[number]
