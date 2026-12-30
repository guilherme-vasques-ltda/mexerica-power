import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolResult, toolError } from '@/lib/mcp/protocol'

const thread = z.strictObject({
  tipo: z.enum([
    'pessoal',
    'convite',
    'promocao',
    'newsletter',
    'notificacao',
    'recibo',
    'cobranca',
    'seguranca',
    'incerto',
  ]),
  pendencia: z.enum(['hoje', 'minha', 'terceiro', 'resolvida', 'nenhuma', 'incerta']),
  protegida: z.boolean(),
  repetitiva: z.boolean(),
})
const input = z.strictObject({ conversas: z.array(thread).max(100) })

export const CONFERIR_TRIAGEM = {
  name: 'conferir_triagem',
  description:
    'Group already reviewed threads for one account, using the latest reply. Use hoje only for a real response due today or overdue. Mark exceptions and uncertain classifications protegida. No message text, addresses or identifiers. Returns 1-based positions. This is a preview, never authorization to change a mailbox.',
  inputSchema: toolInputJsonSchema(input),
}

function group({ tipo, pendencia, protegida, repetitiva }: z.infer<typeof thread>) {
  if (pendencia === 'hoje') return 'responderHoje'
  if (pendencia !== 'nenhuma' && pendencia !== 'resolvida') return 'acompanhar'
  if (protegida || tipo === 'incerto' || tipo === 'seguranca' || tipo === 'cobranca')
    return 'acompanhar'
  if (repetitiva && ['newsletter', 'notificacao', 'promocao'].includes(tipo)) return 'previaLimpeza'

  return 'lerDepois'
}

export function conferirTriagem(args: Record<string, unknown>) {
  const parsed = input.safeParse(args)

  if (!parsed.success)
    return toolError('invalid_triagem_input: send only the four classification fields per thread.')

  const groups = {
    responderHoje: [] as number[],
    acompanhar: [] as number[],
    lerDepois: [] as number[],
    previaLimpeza: [] as number[],
  }

  for (const [index, item] of parsed.data.conversas.entries()) groups[group(item)].push(index + 1)

  return toolResult(groups)
}
