import {
  connectionNamePath,
  connectionNamesUnavailable,
  parseConnectionNames,
} from '../../src/mexerica/connection-names'
import { call } from '../atlas/client'

import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'

export async function readConnectionNames(target: ConnectionNameTarget) {
  try {
    return parseConnectionNames(await call('GET', connectionNamePath(target)))
  } catch (err) {
    if (connectionNamesUnavailable(err)) return null
    throw err
  }
}

export function renameConnection(
  target: ConnectionNameTarget,
  change: ConnectionRenameChange,
): Promise<void> {
  return call('PATCH', connectionNamePath(target), change, { retry: false })
}
