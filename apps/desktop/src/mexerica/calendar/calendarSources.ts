import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { nearestBot } from '../../lib/nearestBot.ts'
import { eventDotClasses } from '../../views/triggers/calendar/model.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

export type CalendarSourceKind = 'bot' | 'place' | 'other'

/** Where an automation belongs in the filters: the Bot that runs it, or the channel or group it posts in. */
export type CalendarSource = {
  key: string
  kind: CalendarSourceKind
  name: string
  sessionId?: string
  count: number
  /** The key its colour comes from, picked so the listed sources differ while the palette lasts. */
  color: string
}

export const OTHER_SOURCE = 'other'

type Conversation = Pick<
  AgentConversation,
  'sessionId' | 'title' | 'kind' | 'group' | 'parentSessionId'
>

/**
 * Each automation's source, keyed by trigger id, and the sources the filters list:
 * Bots first, then channels and groups, each by name, and the unlisted destinations last.
 * A task delivers under the Bot above it, as the sidebar files it.
 */
export function calendarSources(
  triggers: AgentTrigger[],
  conversations: ReadonlyMap<string, Conversation>,
  isBot: (conversation: Conversation) => boolean,
) {
  const byTrigger = new Map<string, string>()
  const sources = new Map<string, CalendarSource>()

  const botOf = (target: Conversation) => {
    if (isBot(target)) return target
    if (target.kind === 'channel' || target.group) return

    return nearestBot(
      target.parentSessionId,
      (id) => conversations.get(id),
      isBot,
      (row) => row.parentSessionId,
    )
  }

  for (const trigger of triggers) {
    const target = conversations.get(trigger.targetSessionId ?? '')
    const bot = target && botOf(target)
    const owner = bot ?? target
    let kind: CalendarSourceKind = 'other'

    if (bot) kind = 'bot'
    else if (target) kind = 'place'
    const key = owner ? `${kind}:${owner.sessionId}` : OTHER_SOURCE
    const source = sources.get(key) ?? {
      key,
      kind,
      name: owner?.title ?? '',
      sessionId: owner?.sessionId,
      count: 0,
      color: key,
    }

    source.count += 1
    sources.set(key, source)
    byTrigger.set(trigger.id, key)
  }
  const order: Record<CalendarSourceKind, number> = { bot: 0, place: 1, other: 2 }
  const listed = [...sources.values()].sort(
    (a, b) =>
      order[a.kind] - order[b.kind] || a.name.localeCompare(b.name) || a.key.localeCompare(b.key),
  )
  const used = new Set<string>()

  for (const source of listed) {
    source.color = distinctColor(source.key, used)
    used.add(eventDotClasses(source.color, true))
  }

  return {
    sourceOf: (trigger: AgentTrigger) => byTrigger.get(trigger.id) ?? OTHER_SOURCE,
    colorOf: (trigger: AgentTrigger) =>
      sources.get(byTrigger.get(trigger.id) ?? OTHER_SOURCE)?.color ?? trigger.id,
    sources: listed,
  }
}

const PALETTE_TRIES = 12

/** The source's own key when its colour is free, else the first variant of it whose colour is. */
function distinctColor(key: string, used: ReadonlySet<string>) {
  for (let attempt = 0; attempt < PALETTE_TRIES; attempt++) {
    const color = attempt ? `${key}#${String(attempt)}` : key

    if (!used.has(eventDotClasses(color, true))) return color
  }

  return key
}

const hiddenKey = (teamId: string) => `mexerica.automationCalendar.hidden.${teamId}`
const panelKey = 'mexerica.automationCalendar.filtersHidden'

/** The sources unticked in this team's filters, kept on this device; a new source shows. */
export function readHiddenSources(teamId: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(readLocalStorage(hiddenKey(teamId)) ?? '[]')

    return new Set(Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : [])
  } catch {
    return new Set()
  }
}

export function writeHiddenSources(teamId: string, hidden: ReadonlySet<string>) {
  writeLocalStorage(
    hiddenKey(teamId),
    JSON.stringify([...hidden].sort((a, b) => a.localeCompare(b))),
  )
}

export const readPanelHidden = () => readLocalStorage(panelKey) === '1'

export const writePanelHidden = (hidden: boolean) => writeLocalStorage(panelKey, hidden ? '1' : '0')
