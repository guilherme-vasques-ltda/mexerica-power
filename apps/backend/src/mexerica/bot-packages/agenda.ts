import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

const instant = z.iso.datetime({ offset: true })
const margin = z.int().min(0).max(1440).optional()
const event = z.strictObject({
  inicio: instant,
  fim: instant,
  estado: z.enum(['confirmado', 'pendente', 'cancelado', 'livre']),
  antesMin: margin,
  depoisMin: margin,
})
const input = z.strictObject({
  inicio: instant,
  fim: instant,
  duracaoMin: z.int().min(1).max(1440),
  eventos: z.array(event).max(100),
})

export const CONFERIR_AGENDA = {
  name: 'conferir_agenda',
  description:
    'Find conflicts and free slots in one window using already authorized calendar occurrences. ISO dates with offsets. Send only times, status and known travel or setup minutes. No names, titles or IDs. Pending invitations also hold time. Results use 1-based input positions and UTC. At most 100 pairs are listed, see totalConflitos for the full count. No calendar access or changes.',
  inputSchema: toolInputJsonSchema(input),
}

const validRange = ({ inicio, fim }: { inicio: string; fim: string }) =>
  Date.parse(inicio) < Date.parse(fim)

export function conferirAgenda(args: Record<string, unknown>) {
  const parsed = input.safeParse(args)

  if (!parsed.success || !validRange(parsed.data) || !parsed.data.eventos.every(validRange))
    return toolError('invalid_agenda_input: check time offsets, intervals and duration.')

  const { inicio, fim, duracaoMin, eventos } = parsed.data
  const start = Date.parse(inicio)
  const end = Date.parse(fim)
  const blocks = eventos
    .map(({ inicio, fim, estado, antesMin = 0, depoisMin = 0 }, index) => ({
      position: index + 1,
      state: estado,
      from: Math.max(start, Date.parse(inicio) - antesMin * 60_000),
      to: Math.min(end, Date.parse(fim) + depoisMin * 60_000),
    }))
    .filter(({ state, from, to }) => (state === 'confirmado' || state === 'pendente') && from < to)
    .sort((a, b) => a.from - b.from)

  const livres: { inicio: string; fim: string }[] = []
  const conflitos: { eventos: number[]; pendente: boolean }[] = []
  let totalConflitos = 0
  let cursor = start
  const gapUntil = (until: number) => {
    if (until - cursor >= duracaoMin * 60_000)
      livres.push({ inicio: new Date(cursor).toISOString(), fim: new Date(until).toISOString() })
  }

  // The union gives free time. Keep the original positions for nested conflicts, too.
  for (const [index, current] of blocks.entries()) {
    gapUntil(current.from)
    cursor = Math.max(cursor, current.to)
    for (const past of blocks.slice(0, index)) {
      if (past.to <= current.from) continue
      totalConflitos++
      if (conflitos.length < 100)
        conflitos.push({
          eventos: [past.position, current.position],
          pendente: past.state === 'pendente' || current.state === 'pendente',
        })
    }
  }
  gapUntil(end)

  return toolResult({ conflitos, totalConflitos, livres })
}
