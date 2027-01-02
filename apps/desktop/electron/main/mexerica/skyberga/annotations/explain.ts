// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isWatchLine } from '../../../../../../../packages/skyberga/src/watch.ts'

import { narrateInk } from './narration.ts'

import type { InkOp, SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.5.ts'
import type { createBotInk } from '../bot-ink.ts'
import type { ExplanationStep } from './layout.ts'
import type { Speech } from './narration.ts'

const ROLES: Record<string, [string, string]> = {
  AXButton: ['Botão', 'Button'],
  AXCheckBox: ['Caixa de seleção', 'Checkbox'],
  AXHeading: ['Título', 'Heading'],
  AXLink: ['Link', 'Link'],
  AXTab: ['Aba', 'Tab'],
}
const SHORT_NAME = /^[\p{L}\p{M}][\p{L}\p{M} ]{0,30}$/u

export function spokenSteps(steps: readonly ExplanationStep[], english: boolean) {
  return steps.map(({ mark, role, title }) => {
    const name = title.trim()
    const kind = ROLES[role]?.[Number(english)] ?? (english ? 'Control' : 'Controle')
    const quoted =
      SHORT_NAME.test(name) && isWatchLine(name)
        ? english
          ? `. The ${kind.toLowerCase()} on this screen reads “${name}”`
          : `. Na tela, ${role === 'AXTab' || role === 'AXCheckBox' ? 'a' : 'o'} ${kind.toLowerCase()} diz “${name}”`
        : ''

    return `${mark.k}. ${kind}${quoted}.`
  })
}

export const explanationInEnglish = (text: string) =>
  /^explain\b/iu.test(text.trim().normalize('NFKC'))

type Ink = ReturnType<typeof createBotInk>

export async function explainOnScreen({
  ink,
  speech,
  turn,
  grant,
  input,
  steps,
  ticket,
  allowed,
  signal,
  reply,
}: {
  ink: Ink
  speech?: Speech
  turn: string
  grant: SkybergaGrant
  input: string
  steps: readonly ExplanationStep[]
  ticket: NonNullable<Awaited<ReturnType<Ink['issue']>>>
  allowed: () => boolean
  signal: AbortSignal
  reply?: (text: string, signal: AbortSignal) => boolean
}) {
  const frameSignal = ink.signalForFrame(ticket.frameId)
  const english = explanationInEnglish(input)

  if (!frameSignal) return false
  if (!steps.length) {
    await ink.clear('session', ticket.frameId)

    return false
  }

  const lifetime = AbortSignal.any([signal, frameSignal])
  const parts = spokenSteps(steps, english)
  const activeSpeech = speech?.off?.() === true ? undefined : speech
  const drawn = await narrateInk({
    speech: activeSpeech,
    locale: english ? 'en-US' : 'pt-BR',
    parts,
    signal: lifetime,
    cancel: () => void ink.clear('session', ticket.frameId),
    paint: async (part) => {
      if (!allowed() || frameSignal.aborted) return false
      const ops: InkOp[] =
        part === undefined
          ? steps.map(({ mark }) => mark)
          : steps.slice(part, part + 1).map(({ mark }) => mark)

      if (!ops.length) return false
      const hold = part !== undefined && part < steps.length - 1 ? 8000 : 6000
      const result = await ink.submit({ ...ticket, ops }, grant, turn, hold)

      return result.ok && result.drawnIds.length === ops.length
    },
  })

  if (
    drawn &&
    !lifetime.aborted &&
    reply &&
    !reply(parts.join('\n\n'), lifetime) &&
    !activeSpeech
  ) {
    await ink.clear('session', ticket.frameId)

    return false
  }

  return drawn
}
