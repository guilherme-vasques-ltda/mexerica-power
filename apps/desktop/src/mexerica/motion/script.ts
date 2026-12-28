import { textOf } from '../../components/channels/channelReply.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

export const limits = { marca: 22, titulo: 62, destaque: 62, final: 45 }
export const scenes = ['titulo', 'destaque', 'final'] as const
export const cuts = [0, 0.25, 0.7, 1]
export const poster = [0.1375, 0.42, 0.8625]
export type MotionPlan = Record<keyof typeof limits, string> & {
  versao: 'A' | 'B'
  segundos: number
}
export const example: MotionPlan = {
  marca: 'GOMO',
  titulo: 'O sol cabe numa lata.',
  destaque: 'Tangerina com gás.',
  final: 'Abra o verão.',
  versao: 'A',
  segundos: 8,
}

// Only display text and timing can come from a Bot. No paths, URLs, HTML or commands.
export function scriptFrom(value: unknown): MotionPlan | null {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null
  const obj = value as Record<string, unknown>
  const { versao, segundos } = obj

  if (
    Object.keys(obj).length !== 6 ||
    (versao !== 'A' && versao !== 'B') ||
    typeof segundos !== 'number' ||
    !Number.isInteger(segundos) ||
    segundos < 4 ||
    segundos > 30
  )
    return null
  const plan: MotionPlan = { ...example, versao, segundos }

  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const text = obj[key]

    if (
      typeof text !== 'string' ||
      !text.trim() ||
      Array.from(text).length > limits[key] ||
      Array.from(text).some((char) => char.charCodeAt(0) < 32)
    )
      return null
    plan[key] = text.trim()
  }

  return plan
}

// The backend stores both participants' posts as user messages. Sender metadata distinguishes them.
export function readProposal(message: AgentPersistedMessage, bot: string, text: string) {
  const from = message.metadata?.sender

  if (from?.type !== 'agent' || from.id !== bot || message.stoppedByUser) return null
  if (text.length > 32000 || !text.includes('mexerica-motion')) return null
  const block =
    /(?:^|\n)```mexerica-motion[ \t]*\r?\n([^\x60]{1,2048})\r?\n```[ \t]*(?:\r?\n|$)/u.exec(text)

  if (!block) return null
  try {
    const plan = scriptFrom(JSON.parse(block[1]))

    if (plan) return { id: message.id, plan, block: block[0] }
  } catch {
    // An invalid or incomplete proposal never replaces a working cut.
  }

  return null
}

export function latestScript(messages: AgentPersistedMessage[], bot: string, selected?: string) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]

    if (selected && message.id !== selected) continue
    if (message.metadata?.sender?.id !== bot) continue
    const entry = readProposal(message, bot, textOf(message))

    if (entry) return entry
  }

  return null
}

export type RequestKind = 'editar' | 'voz' | 'trilha' | 'efeito' | 'filmar'

// This is inserted, never submitted. Media selected in the studio stays local.
export function motionRequest(kind: RequestKind, plan: MotionPlan) {
  const prefix = '/' + kind
  const mode = kind === 'editar' ? 'mexerica-motion' : 'preview-only'

  const { marca, titulo, destaque, final, segundos, versao } = plan

  return prefix + ' ' + JSON.stringify({ mode, marca, titulo, destaque, final, segundos, versao })
}
