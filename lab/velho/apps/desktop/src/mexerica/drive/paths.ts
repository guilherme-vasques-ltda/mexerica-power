import { safeId } from '../files/contract.ts'

import { MAX_DRIVE_UPLOAD } from './contract.ts'

import type { DriveOperation, DriveTarget } from './contract.ts'
import type { SourceWatchOperation } from './source-watch/contract.ts'

type Request = { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown }

function spacePath(
  team: string,
  target: DriveTarget,
  rest: string,
  query: Record<string, string> = {},
) {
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
  for (const [key, value] of Object.entries(query)) params.set(key, value)
  const search = params.size ? `?${params.toString()}` : ''

  return `${prefix}/mexerica-storage/${rest}${search}`
}

function sourceWatchRequest(base: string, op: SourceWatchOperation): Request {
  const watches = `${base}/source-watches`

  switch (op.kind) {
    case 'sourceWatches':
      return { method: 'GET', path: watches }
    case 'sourceWatch':
      return { method: 'GET', path: `${watches}/${safeId(op.id)}` }
    case 'createSourceWatch':
      return { method: 'POST', path: watches, body: op.input }
    case 'checkSourceWatch':
      return {
        method: 'POST',
        path: `${watches}/${safeId(op.id)}/check`,
        body: { revision: op.revision },
      }
    case 'approveSourceWatch':
      return { method: 'POST', path: `${watches}/${safeId(op.id)}/approve`, body: op.approval }
    case 'stopSourceWatch':
      return { method: 'DELETE', path: `${watches}/${safeId(op.id)}` }
  }
}

function wikiSuggestionRequest(
  base: string,
  op: Extract<DriveOperation, { kind: 'wikiSuggestions' | 'suggestWiki' | 'decideWikiSuggestion' }>,
): Request {
  switch (op.kind) {
    case 'wikiSuggestions':
      return { method: 'GET', path: `${base}/wiki-suggestions` }
    case 'suggestWiki':
      return { method: 'POST', path: `${base}/wiki-suggestions`, body: op.draft }
    case 'decideWikiSuggestion':
      return {
        method: 'POST',
        path: `${base}/wiki-suggestions/${safeId(op.id)}`,
        body: op.change,
      }
  }
}

/** Only main maps renderer operations to authenticated routes. */
export function driveRequest(teamId: string, op: DriveOperation): Request {
  if (op.kind === 'capabilities')
    return { method: 'GET', path: '/agent/mexerica-storage/capabilities' }
  const team = safeId(teamId)
  const base = `/agent/teams/${team}/drive`
  const docs = `${base}/documents`

  if (
    op.kind === 'sourceWatches' ||
    op.kind === 'sourceWatch' ||
    op.kind === 'createSourceWatch' ||
    op.kind === 'checkSourceWatch' ||
    op.kind === 'approveSourceWatch' ||
    op.kind === 'stopSourceWatch'
  )
    return sourceWatchRequest(base, op)
  if (
    op.kind === 'wikiSuggestions' ||
    op.kind === 'suggestWiki' ||
    op.kind === 'decideWikiSuggestion'
  )
    return wikiSuggestionRequest(base, op)
  switch (op.kind) {
    case 'reviewRequests':
      return { method: 'GET', path: `${base}/reviews?recover=true` }
    case 'review':
      return { method: 'GET', path: `${docs}/${safeId(op.id)}/review` }
    case 'reviewAction': {
      const { change } = op

      if (
        change.action === 'invite' &&
        (!Number.isSafeInteger(change.version) || change.version < 1)
      )
        throw new Error('Invalid version')

      return {
        method: 'POST',
        path: `${docs}/${safeId(op.id)}/review`,
        body:
          change.action === 'invite'
            ? { action: change.action, version: change.version }
            : { action: change.action, id: safeId(change.id) },
      }
    }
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

      if (op.coverage === true) search.set('coverage', 'true')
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
      return { method: 'GET', path: spacePath(team, op.target, 'files', { folder: op.folder }) }
    case 'fileInfo':
      return { method: 'GET', path: spacePath(team, op.target, `files/${safeId(op.id)}`) }
    case 'download':
      return { method: 'GET', path: spacePath(team, op.target, `files/${safeId(op.id)}/download`) }
    case 'trash':
      return { method: 'GET', path: spacePath(team, op.target, 'files', { trash: 'true' }) }
    case 'changeFile':
      return {
        method: 'PATCH',
        path: spacePath(team, op.target, `files/${safeId(op.id)}`),
        body: {
          ...(op.folder === undefined ? {} : { folder: op.folder }),
          ...(op.name === undefined ? {} : { name: op.name }),
        },
      }
    case 'copyFile':
      return {
        method: 'POST',
        path: spacePath(team, op.target, `files/${safeId(op.id)}/copy`),
        body: { folder: op.folder },
      }
    case 'trashFile':
    case 'restoreFile':
      return {
        method: 'POST',
        path: spacePath(
          team,
          op.target,
          `files/${safeId(op.id)}/${op.kind === 'trashFile' ? 'trash' : 'restore'}`,
        ),
      }
    case 'createFolder':
      return {
        method: 'POST',
        path: spacePath(team, op.target, 'folders'),
        body: { folder: op.folder },
      }
    case 'renameFolder':
      return {
        method: 'PATCH',
        path: spacePath(team, op.target, 'folders'),
        body: { folder: op.folder, to: op.to },
      }
    case 'deleteFolder':
      return {
        method: 'DELETE',
        path: spacePath(team, op.target, 'folders', { folder: op.folder }),
      }
    case 'publicLinks':
      return {
        method: 'GET',
        path: spacePath(team, op.target, 'links', op.inventory ? { inventory: 'true' } : {}),
      }
    case 'createPublicLink':
      return {
        method: 'POST',
        path: spacePath(team, op.target, 'links'),
        body: { kind: op.link.kind, item: op.link.item },
      }
    case 'deletePublicLink':
      return { method: 'DELETE', path: spacePath(team, op.target, `links/${safeId(op.id)}`) }
    case 'upload':
      if (!(op.bytes instanceof ArrayBuffer) || op.bytes.byteLength > MAX_DRIVE_UPLOAD)
        throw new Error('Invalid upload')

      return {
        method: 'POST',
        path: spacePath(team, op.target, 'files'),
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
