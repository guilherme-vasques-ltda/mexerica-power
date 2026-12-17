import { z } from 'zod'

import { bodyField, optionsField, questionField } from '@/lib/agent/tools-skilled/decision-fields'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

export type ChatGrant = { turn: string; runtime: string; channels: string[] }
const id = z.string().uuid()
const read = z.object({ channelId: id }).strict()
const post = read.extend({ text: z.string().trim().min(1).max(20000) })
const question = z.object({ title: questionField, body: bodyField, options: optionsField }).strict()
const proposal = z.object({ instructions: z.string().trim().min(1).max(500) }).strict()

type Actions = {
  authorize: (channelId: string, privateOnly: boolean) => Promise<boolean>
  read: (channelId: string) => Promise<{ index: number; text: string; documents?: unknown[] }[]>
  post: (channelId: string, text: string) => Promise<void>
  ask: (args: z.infer<typeof question>) => Promise<ToolResult>
  propose: (instructions: string) => Promise<ToolResult>
  readDocument?: (raw: unknown) => Promise<ToolResult>
}

const denied = () => toolError('This action is unavailable for this conversation.')

export function engineActions(grant: ChatGrant, actions: Actions): Record<string, ToolHandler> {
  const within = async (
    target: string | undefined,
    perform: (channelId: string) => Promise<ToolResult>,
  ) => {
    const channelId = target ?? grant.channels[0]

    if (
      !channelId ||
      !grant.channels.includes(channelId) ||
      (!target && grant.channels.length !== 1)
    )
      return denied()
    try {
      if (!(await actions.authorize(channelId, !target))) return denied()

      return await perform(channelId)
    } catch {
      return denied()
    }
  }

  return {
    channel_read: async (raw) => {
      const parsed = read.safeParse(raw)

      if (!parsed.success) return denied()

      return within(parsed.data.channelId, async (channel) => {
        const messages = await actions.read(channel)

        return toolResult({
          messages: messages.map(({ index, text, documents }) => ({
            index,
            text,
            ...(documents?.length ? { documents } : {}),
          })),
        })
      })
    },
    channel_post: async (raw) => {
      const parsed = post.safeParse(raw)

      if (!parsed.success) return denied()

      return within(parsed.data.channelId, async (channel) => {
        await actions.post(channel, parsed.data.text)

        return toolResult({ posted: true })
      })
    },
    request_user_decision: async (raw) => {
      const parsed = question.safeParse(raw)

      if (!parsed.success) return denied()

      return within(undefined, () => actions.ask(parsed.data))
    },
    update_self: async (raw) => {
      const parsed = proposal.safeParse(raw)

      if (!parsed.success) return denied()

      return within(undefined, () => actions.propose(parsed.data.instructions))
    },
    ...(actions.readDocument
      ? {
          read_document: async (raw: unknown) => {
            if (!grant.channels.length) return denied()
            try {
              if (!(await actions.authorize(grant.channels[0]!, false))) return denied()

              return await actions.readDocument!(raw)
            } catch {
              return denied()
            }
          },
        }
      : {}),
  }
}
