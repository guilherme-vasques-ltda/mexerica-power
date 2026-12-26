import { z } from 'zod'

import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'
import { readUniqueMcpMessages } from '../connection-policy-mcp'
import { savedLanguage } from '../push-copy'

import { sheetsProviders, validSheetsScopes } from './providers-sheets'
import copy from './sheets-copy.json'

const target = z
  .object({
    spreadsheetId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u),
    range: z
      .string()
      .min(1)
      .max(256)
      .refine((value) => value === value.trim()),
  })
  .strict()
const cell = z.union([
  z.string().refine((value) => !value.trimStart().startsWith('=')),
  z.number().finite(),
  z.boolean(),
])
const append = target.extend({ values: z.array(z.array(cell).min(1)).min(1) })
const call = z.discriminatedUnion('name', [
  z
    .object({ name: z.literal('get_values'), arguments: target, _meta: z.unknown().optional() })
    .strict(),
  z
    .object({ name: z.literal('append_values'), arguments: append, _meta: z.unknown().optional() })
    .strict(),
])
const provider = sheetsProviders.googlesheets

export const sheetsTool = (name: string) =>
  provider.readTools.has(name) || provider.writeTools.has(name)

async function approve(who: { userId: string; sessionId: string }, shown: string) {
  const language = (await savedLanguage(who.userId)) ?? 'en'
  const answer = await askChatCardOutcome(
    who,
    {
      toolName: 'mcp__nuphos-tools__googlesheets_confirm',
      line: `${copy[language]} · ${shown}`,
      deviceId: 'googlesheets',
      access: 'command',
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  )

  return answer === 'approved'
}

export async function sheetsAllowed(
  who: { userId: string; sessionId: string },
  body: Uint8Array,
  scopes: readonly string[],
  ask = approve,
) {
  const parsed = readUniqueMcpMessages(body)

  if (!parsed || parsed.batch || !validSheetsScopes(scopes)) return false
  const message = parsed.messages[0] as { method?: string; params?: unknown }

  if (message.method !== 'tools/call') return !!message.method
  const input = call.safeParse(message.params)

  if (!input.success) return false
  if (input.data.name === 'get_values') return true
  const shown = JSON.stringify(input.data.arguments)

  return shown.length <= 2000 && (await ask(who, shown))
}
