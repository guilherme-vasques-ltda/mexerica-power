import { config } from '@/config'
import { credentialSource, getConversation } from '@/lib/agent/db'
import { stripPromptControlChars } from '@/lib/agent/prompt-text'

import type { Words } from './words'
import type { AgentConversation } from '@/lib/agent/db'

/** Whether a Bot may read settings and propose changes from the chat. */

type Flags = { mexericaChatSettings?: boolean }

export function chatSettingsAvailable(flags: Flags = config.byos): boolean {
  return flags.mexericaChatSettings === true
}

/** Who reads and changes: the person in their own conversation, in one team. */
export type SettingScope = { userId: string; teamId: string; sessionId: string }

/** A setting resolved for one scope: what it is called, its value and the screen route that writes it. */
export type ResolvedSetting = {
  /** What the change is about, e.g. the Bot's name; shown in the card. */
  targetName: string
  /** The value as stored. */
  value: string
  /** The value as a person reads it. */
  display: string
  /** Allowed values for a pick, with their names. */
  choices?: { value: string; name: string }[]
  /** What the change applies to: the Bot, or the team or automation for their settings. */
  botId: string
}

export type ScreenRequest = { method: 'PATCH' | 'PUT'; path: string; body: Record<string, unknown> }

export type Editable = {
  id: string
  kind: 'propose'
  label: Words
  /** What the model is told the setting is and which values it takes. */
  about: string
  /** Extra target the model passes, e.g. which model option. */
  key?: { name: 'configId' | 'instructionId' | 'triggerId'; about: string }
  /** What the read tool tells the model about it now. */
  read(scope: SettingScope): Promise<Record<string, unknown> | string>
  resolve(scope: SettingScope, key?: string): Promise<ResolvedSetting | string>
  /** The one form of a new value that is checked, shown and written; null when it has none. */
  canonical(next: string): string | null
  /** Why a new value is refused, or null. */
  check(next: string, current: ResolvedSetting): string | null
  /** The same request the app's settings screen sends. */
  request(scope: SettingScope, current: ResolvedSetting, next: string, key?: string): ScreenRequest
  displayOf(next: string, current: ResolvedSetting): string
  /** A stored display shown in the card's language, when the display is a word of ours. */
  shownIn?(display: string, locale: string | undefined): string
}

export type ScreenOnly = {
  id: string
  kind: 'screen'
  /** Where the person changes it, in English for the model to translate. */
  where: string
}

export type SettingDefinition = Editable | ScreenOnly

export const PROPOSAL_TTL_MS = 10 * 60 * 1000

export const clean = (value: string, max = 200) =>
  stripPromptControlChars(value).replace(/\s+/gu, ' ').trim().slice(0, max)

export async function ownConversation(scope: SettingScope): Promise<AgentConversation | string> {
  const conversation = await getConversation(scope.sessionId, scope.userId, scope.teamId)

  return conversation && conversation.userId === scope.userId
    ? conversation
    : 'Only the person who owns this conversation can change its settings from the chat.'
}

export async function ownBot(scope: SettingScope): Promise<AgentConversation | string> {
  const conversation = await ownConversation(scope)

  if (typeof conversation === 'string') return conversation
  const botId = (await credentialSource(conversation)).sessionId
  const bot =
    botId === conversation.sessionId
      ? conversation
      : await getConversation(botId, scope.userId, scope.teamId)

  return bot ?? 'This conversation has no Bot of yours to change.'
}
