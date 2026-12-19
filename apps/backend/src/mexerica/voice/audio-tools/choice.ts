// A person's choice of the audio tools their Bots may use, per service, and the rule that reads it.
import { z } from 'zod'

import { AUDIO_BOTS_MAX, AUDIO_TOOLS } from './limits'

import type { AudioTool } from './limits'

/** Every Bot of the person but those left out, or only the Bots named. */
export type AudioBots = { mode: 'all'; except: string[] } | { mode: 'some'; ids: string[] }

export type AudioToolsChoice = {
  enabled: boolean
  tools: AudioTool[]
  /** Whether the usage guide goes with the tools. */
  skill: boolean
  bots: AudioBots
}

/** Off until the person turns a service on, then every tool and the guide, for no Bot yet. */
export const AUDIO_CHOICE_OFF: AudioToolsChoice = {
  enabled: false,
  tools: [...AUDIO_TOOLS],
  skill: true,
  bots: { mode: 'some', ids: [] },
}

const botId = z.string().trim().min(1).max(128)

export const audioChoiceBody = z
  .object({
    enabled: z.boolean(),
    tools: z.array(z.enum(AUDIO_TOOLS)).max(AUDIO_TOOLS.length),
    skill: z.boolean(),
    bots: z.discriminatedUnion('mode', [
      z
        .object({ mode: z.literal('all'), except: z.array(botId).max(AUDIO_BOTS_MAX).default([]) })
        .strict(),
      z.object({ mode: z.literal('some'), ids: z.array(botId).max(AUDIO_BOTS_MAX) }).strict(),
    ]),
  })
  .strict()

/** A saved choice as this build reads it: unknown tools and repeats dropped, anything odd is off. */
export function audioChoiceOf(saved: unknown): AudioToolsChoice {
  const parsed = audioChoiceBody.safeParse(saved)

  if (!parsed.success) return AUDIO_CHOICE_OFF
  const { enabled, tools, skill, bots } = parsed.data

  return {
    enabled,
    tools: AUDIO_TOOLS.filter((tool) => tools.includes(tool)),
    skill,
    bots:
      bots.mode === 'all'
        ? { mode: 'all', except: [...new Set(bots.except)] }
        : { mode: 'some', ids: [...new Set(bots.ids)] },
  }
}

/** Whether the choice lets this Bot use the service at all. */
export function botAllowed(choice: AudioToolsChoice, botId: string): boolean {
  if (!choice.enabled || choice.tools.length === 0) return false

  return choice.bots.mode === 'all'
    ? !choice.bots.except.includes(botId)
    : choice.bots.ids.includes(botId)
}

/** The Bots a choice names, let in or left out. */
export const namedBots = (bots: AudioBots) => (bots.mode === 'all' ? bots.except : bots.ids)

/** The choice with one Bot let in or left out, the rest as they were. */
export function withBot(
  choice: AudioToolsChoice,
  botId: string,
  allowed: boolean,
): AudioToolsChoice {
  const named = namedBots(choice.bots).filter((id) => id !== botId)
  const add = choice.bots.mode === 'all' ? !allowed : allowed
  const ids = add ? [...named, botId].slice(0, AUDIO_BOTS_MAX) : named

  return {
    ...choice,
    bots: choice.bots.mode === 'all' ? { mode: 'all', except: ids } : { mode: 'some', ids },
  }
}
