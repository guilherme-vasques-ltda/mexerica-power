// One saved account as something withLinearAccount can open, for a request the person makes
// themselves (no Bot involved). The token stays sealed until that call.
import { ObjectId } from 'mongodb'

import { reconnect } from './connections'

import type { LinearAccessAccount } from './access'
import type { Owner } from './connections'
import type { LinearAccountRef } from './grants'

export function accountOfRef(owner: Owner, ref: LinearAccountRef): LinearAccessAccount {
  if (ref.source === 'key') {
    const row = ref.row

    if (row.status !== 'active') throw reconnect()

    return {
      id: ref.id,
      source: 'key',
      name: row.name,
      linearUser: row.linearName || null,
      organizationId: row.organizationId,
      organization: { name: row.organizationName, urlKey: row.organizationUrlKey },
      handle: { source: 'key', userId: owner.userId, connectionId: row._id, envelope: row.token },
    }
  }
  if (ref.source === 'oauth') {
    const row = ref.credential

    if (row.reconnectRequiredAt || !row.encryptedAccessToken) throw reconnect()

    return {
      id: ref.id,
      source: 'oauth',
      name: row.workspaceName ?? 'Linear',
      linearUser: row.login || null,
      organizationId: row.workspaceId ?? null,
      organization: row.workspaceName ? { name: row.workspaceName, urlKey: null } : null,
      handle: { source: 'oauth', userId: owner.userId, credentialId: row._id },
    }
  }
  const binding = ref.binding

  return {
    id: ref.id,
    source: 'workspace',
    name: binding.label,
    linearUser: binding.accountName ?? null,
    organizationId: binding.workspaceId,
    organization: { name: binding.workspaceName, urlKey: binding.organizationUrlKey ?? null },
    handle: { source: 'workspace', teamId: new ObjectId(owner.teamId), binding },
  }
}
