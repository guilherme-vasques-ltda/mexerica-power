// The AIs Pi keeps for an account, and which of them is one the built-in AI has too.
import path from 'node:path'

import { findConnection, piAgentRoot } from '../../../../runtime/image/mexerica/pi-connections.mjs'

import type { PiConnection } from '../../../../runtime/image/mexerica/pi-connections.mjs'
import type { OwnKey } from './engine/catalog-pi.ts'

/** Where the computer's own Pi lives for one account. */
export const piHome = (dataDir: string, userId: string) =>
  path.join(dataDir, 'users', userId, 'pi-home')

/** The connection Pi has with this key at this address: the same account pays on both sides. */
export const pairedWith = (dataDir: string) => (userId: string, key: OwnKey) =>
  findConnection(piAgentRoot(piHome(dataDir, userId)), key)

/** The address as the cards know it, from the one Pi's own client starts from. */
export function cardAddress({ baseUrl, protocol }: PiConnection) {
  if (protocol === 'anthropic-messages' || baseUrl === 'https://api.mistral.ai')
    return `${baseUrl}/v1`

  return baseUrl === 'https://generativelanguage.googleapis.com/v1beta'
    ? `${baseUrl}/openai`
    : baseUrl
}
