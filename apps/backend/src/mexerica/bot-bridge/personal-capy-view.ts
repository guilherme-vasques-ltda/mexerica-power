// What may leave the server from Capy's answers, shared by the conversation and the project links.
import { ZodError } from 'zod'

import { AppError } from '@/lib/errors'

import { redact, REMOVED } from '../plugins/redact'

import { AgentApiError } from './agent-clients'
import { captain, captainFace } from './personal-capy-schema'

import type { readCapy } from './agent-clients'
import type { CapyReason } from './personal-capy-reason'
import type { thread } from './personal-capy-schema'
import type { z } from 'zod'

export const capyLost = (reason?: CapyReason) =>
  new AppError(409, 'agent_unauthorized', 'Acesso ao Capy indisponível.', reason && { reason })

/** Classified by status alone: nothing Capy wrote goes into the error. */
export function capyFailure(error: unknown) {
  if (error instanceof ZodError) return new AgentApiError('unavailable')
  if (!(error instanceof AgentApiError)) return error
  if (error.status === 404) return capyLost()
  if (error.kind !== 'unauthorized') return error

  return capyLost(error.status === 403 ? 'no_access' : 'key_refused')
}

/** Only a read of the Captain itself can say it is gone. */
export function captainGone(error: unknown): never {
  if (error instanceof AgentApiError && error.status === 404) throw capyLost('captain_gone')
  throw error
}

/** What may leave the server from Capy's answers, read with the person's key. */
export function capyView(key: string, get: typeof readCapy) {
  const secret = /capy_[A-Za-z0-9_-]{43,}/gu
  const filterText = (value: string) => redact(value, key).replace(secret, REMOVED)
  // By code points, so the cut never splits an emoji.
  const display = (value: string, limit: number) =>
    Array.from(filterText(value).replace(/\s+/gu, ' ').trim()).slice(0, limit).join('')
  const opaque = (value: string) => {
    if (value.includes(key) || value.replace(secret, REMOVED) !== value) throw capyLost()

    return value
  }
  const attention = ({
    needsYou,
    crewNeedsYou,
    ask,
  }: Pick<z.infer<typeof captain>, 'needsYou' | 'crewNeedsYou' | 'ask'>) => {
    const text = display(ask?.text ?? '', 200)

    return {
      ...(needsYou !== undefined && { needsYou }),
      ...(crewNeedsYou !== undefined && { crewNeedsYou }),
      ...((ask?.kind || text) && {
        ask: { ...(ask?.kind && { kind: ask.kind }), ...(text && { text }) },
      }),
    }
  }
  const show = (raw: z.infer<typeof captain>) => ({
    id: opaque(raw.id),
    name: display(raw.name, 80),
    description: display(raw.description ?? '', 140),
    status: raw.status,
    projectId: raw.projectId === null ? null : opaque(raw.projectId),
    ...captainFace(raw.avatar),
    ...attention(raw),
  })
  const live = (raw: z.infer<typeof thread>) => !raw.archived && raw.status !== 'archived'
  /** One Captain the key still reaches; a missing or archived one is nothing. */
  const readCaptain = async (id: string) => {
    try {
      const row = captain.parse(await get(`/captains/${opaque(id)}`, key))

      if (row.id !== id) throw capyLost('captain_gone')

      return live(row) ? row : undefined
    } catch (error) {
      if (error instanceof AgentApiError && error.status === 404) return undefined
      throw error
    }
  }

  return { secret, filterText, display, opaque, show, live, readCaptain, attention }
}
