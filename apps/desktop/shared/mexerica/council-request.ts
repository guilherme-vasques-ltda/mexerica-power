import type { CouncilAction } from './council.ts'

const ID = /^[\w.:-]{1,128}$/u

function id(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('Invalid Council identifier')

  return value
}

function version(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid Council revision')

  return value
}

type HttpRequest = { method: 'GET' | 'POST' | 'PUT'; path: string; body?: unknown }

export function councilRequest(base: string, op: CouncilAction): HttpRequest {
  const path = `${base}/council`

  switch (op.action) {
    case 'journal':
      return { method: 'GET', path: `${base}/decisions/${encodeURIComponent(id(op.id))}` }
    case 'changeJournal':
      return {
        method: 'POST',
        path: `${base}/decisions/${encodeURIComponent(id(op.id))}`,
        body: { version: version(op.version), sequence: version(op.sequence), change: op.change },
      }
    case 'list':
      return {
        method: 'GET',
        path: op.originSessionId
          ? `${path}?${new URLSearchParams({ originSessionId: id(op.originSessionId) })}`
          : path,
      }
    case 'get':
      return { method: 'GET', path: `${path}/${encodeURIComponent(id(op.id))}` }
    case 'settings':
      return { method: 'GET', path: `${path}/settings` }
    case 'setSettings':
      return {
        method: 'PUT',
        path: `${path}/settings`,
        body: { enabled: op.enabled, stopOpen: op.stopOpen },
      }
    case 'preview':
      return { method: 'POST', path: `${path}/preview`, body: op.draft }
    case 'start':
      return { method: 'POST', path, body: { ...op.draft, previewToken: op.previewToken } }
    case 'pause':
    case 'resume':
    case 'stop':
    case 'finish':
      return {
        method: 'POST',
        path: `${path}/${encodeURIComponent(id(op.id))}/${op.action}`,
        body: { version: version(op.version) },
      }
    case 'revise':
      return {
        method: 'POST',
        path: `${path}/${encodeURIComponent(id(op.id))}/revise`,
        body: { ...op.draft, version: version(op.version), previewToken: op.previewToken },
      }
    case 'review':
      return {
        method: 'POST',
        path: `${path}/${encodeURIComponent(id(op.id))}/review`,
        body: { version: version(op.version), criterion: op.criterion },
      }
    case 'evidence':
      return {
        method: 'POST',
        path: `${path}/${encodeURIComponent(id(op.id))}/evidence`,
        body: { version: version(op.version), observation: op.observation },
      }
    case 'offer':
      return {
        method: 'GET',
        path: `${path}/offer?${new URLSearchParams({
          sessionId: id(op.sessionId),
          questionId: id(op.questionId),
        })}`,
      }
    case 'prepareOffer':
    case 'dismissOffer':
      return {
        method: 'POST',
        path: `${path}/offer/${op.action === 'prepareOffer' ? 'prepare' : 'dismiss'}`,
        body: {
          sessionId: id(op.invite.sessionId),
          questionId: id(op.invite.questionId),
          revision: version(op.invite.revision),
          locale: op.action === 'prepareOffer' ? op.locale : undefined,
        },
      }
    default:
      throw new Error('Invalid Council action')
  }
}
