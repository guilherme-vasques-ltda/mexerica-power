import { safeId } from '../files/contract.ts'

import { MAX_DRIVE_UPLOAD } from './contract.ts'

import type { DriveOperation, DriveTarget } from './contract.ts'

type Request = { method: 'GET' | 'POST' | 'PATCH'; path: string; body?: unknown }

function filePath(team: string, target: DriveTarget, folder?: string, file?: string) {
  const params = new URLSearchParams()
  let prefix = `/agent/teams/${team}`

  switch (target.scope) {
    case 'personal':
      prefix += '/personal'
      break
    case 'team':
      break
    case 'group':
    case 'bot':
      prefix = `/agent/${target.scope === 'bot' ? 'bots' : 'channels'}/${safeId(target.ref)}`
      params.set('teamId', team)
      break
    default:
      throw new Error('Invalid Drive scope')
  }
  if (folder !== undefined) params.set('folder', folder)
  const suffix = file === undefined ? '' : `/${safeId(file)}/download`

  const query = params.size ? `?${params.toString()}` : ''

  return `${prefix}/mexerica-storage/files${suffix}${query}`
}

/** Only main maps renderer operations to authenticated routes. */
export function driveRequest(teamId: string, op: DriveOperation): Request {
  if (op.kind === 'capabilities')
    return { method: 'GET', path: '/agent/mexerica-storage/capabilities' }
  const team = safeId(teamId)
  const base = `/agent/teams/${team}/drive`
  const docs = `${base}/documents`

  switch (op.kind) {
    case 'browser':
      return { method: 'GET', path: `${base}/browser` }
    case 'browserDocuments':
      return { method: 'GET', path: `${base}/browser/documents` }
    case 'browserFiles': {
      const { scope } = op.target

      if (scope !== 'personal' && scope !== 'team') throw new Error('Invalid Drive scope')
      const path = `${base}/browser/${scope}/files`

      return {
        method: 'GET',
        path: `${path}?${new URLSearchParams({ folder: op.folder })}`,
      }
    }
    case 'list': {
      if (!op.wiki) return { method: 'GET', path: docs }
      const search = new URLSearchParams({ wiki: 'true' })

      if (op.query) search.set('q', op.query)

      return { method: 'GET', path: `${docs}?${search.toString()}` }
    }
    case 'search': {
      const search = new URLSearchParams({ q: op.query, ...(op.wiki ? { wiki: 'true' } : {}) })

      return { method: 'GET', path: `${base}/search?${search.toString()}` }
    }
    case 'choices':
      return { method: 'GET', path: `${base}/choices` }
    case 'hosts':
      return { method: 'GET', path: `${base}/hosts` }
    case 'access':
      return {
        method: 'GET',
        path: `${docs}/${safeId(op.id)}?accessOnly=true${op.wiki ? '&version=wiki' : ''}`,
      }
    case 'read': {
      if (
        op.version !== undefined &&
        op.version !== 'wiki' &&
        (!Number.isSafeInteger(op.version) || op.version < 1)
      )
        throw new Error('Invalid version')

      const version = op.version === undefined ? '' : `?version=${String(op.version)}`

      return { method: 'GET', path: `${docs}/${safeId(op.id)}${version}` }
    }
    case 'create':
      return { method: 'POST', path: docs, body: op.input }
    case 'withdraw':
      return {
        method: 'POST',
        path: `${docs}/${safeId(op.id)}/withdraw`,
        body: { withdrawKey: op.withdrawKey },
      }
    case 'move':
    case 'confirmMove':
      if (!Number.isSafeInteger(op.expectedSequence) || op.expectedSequence < 1)
        throw new Error('Invalid sequence')

      return {
        method: 'POST',
        path: `${docs}/${safeId(op.id)}/move${op.kind === 'confirmMove' ? '/confirm' : ''}`,
        body: { expectedSequence: op.expectedSequence },
      }
    case 'change':
      return {
        method: 'PATCH',
        path: `${docs}/${safeId(op.id)}`,
        body: { version: op.version, change: op.change },
      }
    case 'files':
      return { method: 'GET', path: filePath(team, op.target, op.folder) }
    case 'download':
      return { method: 'GET', path: filePath(team, op.target, undefined, safeId(op.id)) }
    case 'upload':
      if (!(op.bytes instanceof ArrayBuffer) || op.bytes.byteLength > MAX_DRIVE_UPLOAD)
        throw new Error('Invalid upload')

      return {
        method: 'POST',
        path: filePath(team, op.target),
        body: {
          folder: op.folder,
          name: op.name,
          size: op.bytes.byteLength,
          contentType: op.contentType || 'application/octet-stream',
        },
      }
    default:
      throw new Error('Invalid Drive request')
  }
}
