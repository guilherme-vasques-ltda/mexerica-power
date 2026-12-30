import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

// Keep this a formatter. Only the authorized desktop session can run the Spark CLI.
// Single-quoted literals work in POSIX shells and PowerShell. Accept only simple
// identifiers, never free-form queries, flags, other accounts or shell syntax.
const input = z.strictObject({
  consulta: z.enum(['eventos', 'convites', 'triagem', 'resumo']),
  conta: z
    .string()
    .max(254)
    .regex(/^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu),
  pastaOuCalendario: z
    .string()
    .max(100)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u)
    .refine((name) => name.trimEnd() === name),
  inicio: z.iso.date().optional(),
  fim: z.iso.date().optional(),
  dias: z.int().min(1).max(3).optional(),
})

export const PREPARAR_LEITURA_SPARK = {
  name: 'preparar_leitura_spark',
  description:
    'Format a read-only Spark listing for an explicitly selected local account and folder or calendar. Does not grant access or run anything. Read use-spark first. Agenda: eventos with inicio and fim (local ISO dates, up to a week), or convites. Triagem: triagem with dias (1–3, default 1), or resumo (7 days). No message content.',
  inputSchema: toolInputJsonSchema(input),
}

const invalid = () => toolError('invalid_spark_read: check package, account, scope and dates.')

function listing(argv: string[]) {
  const quoted = argv.map((value) => `'${value}'`).join(' ')

  return toolResult({ argv, linha: `spark ${quoted}` })
}

export function prepararLeituraSpark(packageId: string, args: Record<string, unknown>) {
  const parsed = input.safeParse(args)

  if (!parsed.success) return invalid()
  const { consulta, conta, pastaOuCalendario, inicio, fim, dias } = parsed.data
  const calendar = consulta === 'eventos' || consulta === 'convites'

  if (packageId !== (calendar ? 'agenda' : 'triagem-email')) return invalid()
  if (consulta !== 'triagem' && dias !== undefined) return invalid()
  const scope = `${conta}:${pastaOuCalendario}`

  if (consulta === 'eventos') {
    if (!inicio || !fim || fim < inicio || Date.parse(fim) - Date.parse(inicio) > 7 * 86_400_000)
      return invalid()

    return listing(['events', '--start', inicio, '--end', fim, '--in', scope, '--json'])
  }
  if (inicio || fim) return invalid()
  const filter = {
    convites: 'category:invitation newer_than:7d',
    triagem: `newer_than:${String(dias ?? 1)}d`,
    resumo: 'newer_than:7d',
  }[consulta]
  const count = { convites: '10', triagem: '20', resumo: '30' }[consulta]

  return listing(['emails', scope, '--filter', filter, '--page-size', count, '--json'])
}
