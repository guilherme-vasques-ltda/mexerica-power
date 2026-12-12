import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { parseConnectAiLinks } from '../../../../src/mexerica/connect-ai/links.ts'
import { readInstances } from '../../local-runtime/agent-instances.ts'
import { userDir } from '../../local-runtime/controller-types.ts'
import { compatibleStore, readCustomProviders } from '../../local-runtime/custom-provider.ts'
import { credentialRef, isCompatibleConnection } from '../compatible-connection.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'
import type { ConnectAiLink } from '../../../../src/mexerica/connect-ai/links.ts'
import type { KeyStore } from '../compatible-connection.ts'

export type CardBinding = {
  kind: 'card'
  sourceInstanceId: string
  model: string
  ref: string
}

export type EngineCards = {
  bind: (owner: string, sourceInstanceId: string, model: string) => CardBinding
  resolve: (
    owner: string,
    binding: CardBinding,
  ) => {
    protocol: CompatibleProtocol
    model: string
    baseUrl: string
    key: () => Promise<string | null>
  }
}

const unavailable = () => new Error('This API connection is unavailable.')

function accountDir(root: string, owner: string) {
  if (!owner || owner === '.' || owner === '..' || /[\\/:]/u.test(owner)) throw unavailable()

  return userDir(realpathSync(root), owner)
}

function localFile(directory: string, name: string) {
  const file = path.join(directory, name)
  const stat = lstatSync(file)

  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(file) !== file) throw unavailable()

  return file
}

export function readEngineCardLinks(root: string, owner: string) {
  try {
    const file = localFile(accountDir(root, owner), 'mexerica-connect-ai.json')

    return parseConnectAiLinks(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return []
  }
}

/** A card borrows the saved connection. Only its original owner can change or revoke it. */
export function engineCards(
  root: string,
  keys: KeyStore,
  links: (owner: string) => ConnectAiLink[],
): EngineCards {
  function selected(owner: string, id: string, model: string) {
    try {
      const account = accountDir(root, owner)
      const link = links(owner).find((item) => item.instanceId === id)

      if (!link || link.card === 'mexerica') throw unavailable()
      localFile(account, 'instances.json')
      const instance = readInstances(account).find((item) => item.instanceId === id)

      if (instance?.provider !== 'opencode' || instance.state !== 'ready') throw unavailable()
      const dir = userDir(path.join(realpathSync(root), 'instances', instance.instanceId), owner)

      localFile(dir, 'custom-providers.json')
      const saved = readCustomProviders(dir).opencode

      if (!isCompatibleConnection(saved) || !saved[credentialRef] || !saved.models.includes(model))
        throw unavailable()
      const identity = [
        owner,
        id,
        link.runtimeId,
        link.card,
        model,
        saved.type,
        saved.baseUrl,
        saved[credentialRef],
      ]
      const ref = createHash('sha256').update(JSON.stringify(identity)).digest('hex')

      return { dir, saved, ref }
    } catch {
      throw unavailable()
    }
  }

  return {
    bind(owner, sourceInstanceId, model) {
      const { ref } = selected(owner, sourceInstanceId, model)

      return { kind: 'card', sourceInstanceId, model, ref }
    },
    resolve(owner, { sourceInstanceId, model, ref }) {
      const current = () => selected(owner, sourceInstanceId, model)
      const { saved, dir, ref: expected } = current()

      if (ref !== expected) throw unavailable()

      return {
        protocol: saved.type,
        baseUrl: saved.baseUrl,
        model,
        key: async () => {
          try {
            if (current().ref !== ref) return null
            const key = await compatibleStore(keys, dir).read(saved)

            return key && current().ref === ref ? key : null
          } catch {
            return null
          }
        },
      }
    },
  }
}
