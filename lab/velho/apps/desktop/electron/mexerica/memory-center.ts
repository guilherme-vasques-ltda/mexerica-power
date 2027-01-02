// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { kinds, memoryEfforts } from '../../src/mexerica/memory-center/contract.ts'
import { callJson } from '../agent/http.ts'

import type {
  CenterCommand,
  CenterResult,
  MemoryChange,
  NotebookInput,
  PreferenceChange,
} from '../../src/mexerica/memory-center/contract.ts'

function requireValid(value: boolean): asserts value {
  if (!value) throw new TypeError('Invalid memory command')
}

// URL parsers normalize dot segments even when percent-encoded.
function segment(id: string) {
  requireValid(typeof id === 'string' && Boolean(id.trim()) && id !== '.' && id !== '..')

  return encodeURIComponent(id)
}

function revision(value: number, min = 0) {
  requireValid(Number.isSafeInteger(value) && value >= min)

  return value
}

function content(value: string) {
  requireValid(typeof value === 'string' && Boolean(value.trim()) && value.trim().length <= 2000)

  return value.trim()
}

function expiry(value: string | null) {
  requireValid(value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value))))

  return value
}

function notebookBody(input: NotebookInput) {
  requireValid(kinds.includes(input.kind))

  return { kind: input.kind, text: content(input.text), expiresAt: expiry(input.expiresAt ?? null) }
}

function preferences(change: PreferenceChange) {
  const patch: PreferenceChange = {}

  for (const key of ['paused', 'reviewEnabled', 'captureEnabled', 'dreamingEnabled'] as const) {
    if (change[key] === undefined) continue
    requireValid(typeof change[key] === 'boolean')
    patch[key] = change[key]
  }
  if (patch.dreamingEnabled) {
    const zone = change.dreamingTimeZone

    requireValid(typeof zone === 'string' && zone.length > 0 && zone.length <= 64)
    patch.dreamingTimeZone = zone
  }
  if (change.memoryModel !== undefined) {
    const model = change.memoryModel

    if (model === null || model === 'auto') patch.memoryModel = model
    else if (typeof model === 'object' && 'runtimeId' in model) {
      const { runtimeId, model: id } = model

      requireValid(
        [runtimeId, id].every((text) => typeof text === 'string' && Boolean(text.trim())) &&
          runtimeId.length <= 512 &&
          id.length <= 200,
      )
      patch.memoryModel = { runtimeId, model: id }
    } else {
      requireValid(
        typeof model?.routeId === 'string' &&
          /^[\w.:@-]{1,100}$/u.test(model.routeId) &&
          memoryEfforts.includes(model.effort),
      )
      patch.memoryModel = { routeId: model.routeId, effort: model.effort }
    }
  }
  for (const key of ['ignoreSource', 'temporaryTask'] as const) {
    const toggle = change[key]

    if (toggle === undefined) continue
    segment(toggle.id)
    requireValid(typeof toggle.enabled === 'boolean')
    patch[key] = { id: toggle.id, enabled: toggle.enabled }
  }
  requireValid(Object.keys(patch).length > 0)

  return patch
}

function management(change: MemoryChange) {
  const { action } = change

  switch (action) {
    case 'correct':
      return { action, text: content(change.text) }
    case 'validity':
      return { action, validUntil: expiry(change.validUntil) }
    case 'feedback':
      requireValid([null, 'useful', 'wrong'].includes(change.feedback))

      return { action, feedback: change.feedback }
    case 'forget':
      return { action }
    default:
      throw new TypeError('Invalid memory action')
  }
}

function batchBody({ items, action, validUntil }: Extract<CenterCommand, { op: 'batch' }>) {
  requireValid(Array.isArray(items) && items.length > 0 && items.length <= 50)
  requireValid(['verify', 'validity', 'remove'].includes(action))
  const targets = items.map((item) => {
    segment(item.id)

    return { id: item.id, revision: revision(item.revision) }
  })

  return {
    items: targets,
    action,
    ...(action === 'validity' ? { validUntil: expiry(validUntil ?? null) } : {}),
  }
}

function entryQuery(cmd: Extract<CenterCommand, { op: 'entries' }>) {
  requireValid(['active', 'expired', 'forgotten'].includes(cmd.state))
  const params = new URLSearchParams({ state: cmd.state })

  if (cmd.query !== undefined) {
    requireValid(typeof cmd.query === 'string' && cmd.query.length <= 256)
    if (cmd.query) params.set('query', cmd.query)
  }

  return String(params)
}

async function memoryCenter(
  _event: unknown,
  teamId: string,
  cmd: CenterCommand,
): Promise<CenterResult<CenterCommand>> {
  const team = segment(teamId)
  const query = `?teamId=${team}`
  const books = `/agent/notebooks/${team}`

  switch (cmd.op) {
    case 'settings':
      return callJson('GET', `/agent/memory-settings${query}`)
    case 'configure':
      return callJson('PUT', `/agent/memory-settings${query}`, {
        revision: revision(cmd.revision),
        ...preferences(cmd.change),
      })
    case 'reviews':
      return callJson('GET', `/agent/memory-reviews${query}`)
    case 'decide':
      requireValid(['accept', 'dismiss'].includes(cmd.action))

      return callJson('POST', `/agent/memory-reviews/${segment(cmd.id)}${query}`, {
        revision: revision(cmd.revision),
        action: cmd.action,
      })
    case 'history':
    case 'manage': {
      requireValid(['personal', 'team'].includes(cmd.scope))
      const route = `/agent/memories/${segment(cmd.id)}/${cmd.op}${query}&scope=${cmd.scope}`

      return cmd.op === 'history'
        ? callJson('GET', route)
        : callJson('POST', route, {
            revision: revision(cmd.revision),
            ...management(cmd.change),
          })
    }
    case 'reviewConsultation':
      segment(cmd.sessionId)

      return callJson(
        'POST',
        `/agent/memories/${segment(cmd.id)}/history/review${query}&scope=personal`,
        { revision: revision(cmd.revision), sessionId: cmd.sessionId },
      )
    case 'batch':
      return callJson('POST', `/agent/memories/batch${query}&scope=personal`, batchBody(cmd))
    case 'targets':
      return callJson('GET', books)
    case 'entries':
      return callJson('GET', `${books}/${segment(cmd.sessionId)}?${entryQuery(cmd)}`)
    case 'add':
      return callJson('POST', `${books}/${segment(cmd.sessionId)}`, notebookBody(cmd.input))
    case 'edit':
      return callJson('PATCH', `${books}/${segment(cmd.sessionId)}/${segment(cmd.id)}`, {
        ...notebookBody(cmd.input),
        version: revision(cmd.version, 1),
      })
    case 'share':
      requireValid(typeof cmd.audience === 'string' && /^[a-f0-9]{64}$/.test(cmd.audience))

      return callJson('PATCH', `${books}/${segment(cmd.sessionId)}/${segment(cmd.id)}`, {
        action: 'share',
        version: revision(cmd.version, 1),
        audience: cmd.audience,
      })
    case 'remove': {
      requireValid(typeof cmd.purge === 'boolean')
      const version = String(revision(cmd.version, 1))
      const suffix = cmd.purge ? '&purge=true' : ''

      return callJson(
        'DELETE',
        `${books}/${segment(cmd.sessionId)}/${segment(cmd.id)}?version=${version}${suffix}`,
      )
    }
    case 'takeHome':
      for (const id of [cmd.sourceChannelId, cmd.messageId, cmd.targetBotSessionId]) segment(id)

      return callJson('POST', `${books}/take-home`, {
        sourceChannelId: cmd.sourceChannelId,
        messageId: cmd.messageId,
        targetBotSessionId: cmd.targetBotSessionId,
      })
    case 'personalMessageTask':
    case 'personalMessageDraft':
    case 'rememberPersonalMessage': {
      const route = `/agent/conversations/${segment(cmd.sessionId)}/personal-memory${query}`

      if (cmd.op === 'personalMessageTask') return callJson('GET', route)
      const messageId = segment(cmd.messageId)

      if (cmd.op === 'personalMessageDraft')
        return callJson('GET', `${route}&messageId=${messageId}`)
      requireValid(typeof cmd.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(cmd.fingerprint))

      return callJson('POST', route, {
        messageId: cmd.messageId,
        fingerprint: cmd.fingerprint,
        text: content(cmd.text),
      })
    }
    default:
      throw new TypeError('Invalid memory operation')
  }
}

export const memoryCenterChannels = { 'mexerica:memoryCenter': memoryCenter }
