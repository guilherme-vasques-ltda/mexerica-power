// What the person wrote, for `contar_post` to check a post against: their last messages in this
// conversation and their "Marca:" and "Ideia:" notes. Read for the comparison only: none of it goes
// into the answer or into a log.
import { agentMessages } from '@/lib/agent/db/shared'
import { toolResult } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'

import { hiddenAreasOf } from '../area-preferences/store'
import { typedByPerson } from '../device-apps/live-turn'
import { areaOn, areaTurn, ownerOf } from '../personal-areas-tools/gate'
import { services } from '../personal-areas-tools/run-shared'
import { secretIn } from '../personal-areas-tools/secrets'
import { conversationOf } from '../screen-render/photos'

import { contarPost } from './contar-post'

import { sourceOf, toConfirm } from './origem'

import type { Owner } from '../personal-areas-tools/gate'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export const OWN_MESSAGES = 30
/** How far back to look for that many of the person's own among the Agent's and others'. */
const SCANNED = 300
const NOTES = 10
const NOTE_TITLE = /^\s*(?:marca|ideia)\s*:/iu

export const originDeps = {
  turn: areaTurn,
  notesOn: async (owner: Owner) =>
    areaOn(owner, 'notes') && !(await hiddenAreasOf(owner.userId)).includes('notes'),
  notes: () => services().notes,
}
export type OriginDeps = typeof originDeps

async function messages(ctx: PreviewToolContext): Promise<string[]> {
  const conversation = await conversationOf(ctx)

  if (conversation?.teamId !== ctx.teamId || conversation.userId !== ctx.userId) return []
  const latest = await agentMessages()
    .find(
      { sessionId: conversation.sessionId, userId: ctx.userId, role: 'user' },
      { projection: { parts: 1, metadata: 1 } },
    )
    .sort({ index: -1 })
    .limit(SCANNED)
    .toArray()

  return latest
    .filter(({ metadata }) => typedByPerson(metadata, ctx.userId))
    .slice(0, OWN_MESSAGES)
    .flatMap(({ parts }) =>
      (parts ?? []).flatMap((part) => {
        const { type, text } = part as { type?: unknown; text?: unknown }

        return type === 'text' && typeof text === 'string' ? [text] : []
      }),
    )
}

async function notes(ctx: PreviewToolContext, deps: OriginDeps): Promise<string[]> {
  const owner = ownerOf(ctx)

  if (!(await deps.notesOn(owner))) return []
  const store = deps.notes()
  const named = (await store.list(owner))
    .filter(({ title, archived }) => !archived && NOTE_TITLE.test(title))
    .slice(0, NOTES)
  const texts = await Promise.all(
    named.map(async ({ id }) => {
      const { title, category, body } = await store.read(owner, id)

      // The same refusal as the Notes tools: a note with a password in it is not read.
      return (await secretIn([title, category, body])) ? '' : `${title}\n${body}`
    }),
  )

  return texts.filter(Boolean)
}

export type Origin = { confirmar: string[] } | { origem: 'nao_conferida' }

export async function originOf(
  ctx: PreviewToolContext,
  posts: string[],
  deps: OriginDeps = originDeps,
): Promise<Origin> {
  const unchecked: Origin = { origem: 'nao_conferida' }

  try {
    if (!(await deps.turn(ctx))) return unchecked
    const texts = (await Promise.all([messages(ctx), notes(ctx, deps)])).flat()

    return { confirmar: toConfirm(posts, sourceOf(texts)) }
  } catch {
    // The error could carry what was being read, so only the fact of it is kept.
    logError('mexerica.bot_packages.origin_unread', new Error('Source not read'), {
      session_id: ctx.sessionId,
    })

    return unchecked
  }
}

const CONFIRM =
  'Each sentence in "confirmar" is not in what the person wrote: cut it, or keep it and copy it under "Falta você confirmar". Say "nada" there only when the list is empty.'
const UNCHECKED = 'The origin was not checked: under "Falta você confirmar" say so, never "nada".'

/** `contar_post` as the Agent calls it: the sizes, and where each sentence came from. */
export async function contarComOrigem(
  args: Record<string, unknown>,
  ctx: PreviewToolContext,
  deps: OriginDeps = originDeps,
) {
  const counted = contarPost(args)

  if (counted.isError) return counted
  const origin = await originOf(ctx, args.posts as string[], deps)

  return toolResult({
    ...(counted.structuredContent as Record<string, unknown>),
    ...origin,
    instrucao: 'confirmar' in origin ? CONFIRM : UNCHECKED,
  })
}
