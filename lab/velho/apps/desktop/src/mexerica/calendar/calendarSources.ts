import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { nearestBot } from '../../lib/nearestBot.ts'
import { eventDotClasses } from '../../views/triggers/calendar/model.ts'
import { BERGA_NAME } from '../berga/name.ts'

import { PERSONAL_SOURCE } from './calendarPersonal.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

export type CalendarSourceKind = 'bot' | 'personal' | 'google' | 'feed' | 'place' | 'other'

/** Where an automation belongs in the filters: the Bot that runs it, or the channel or group it posts in. */
export type CalendarSource = {
  key: string
  kind: CalendarSourceKind
  name: string
  sessionId?: string
  berga?: true
  count: number
  /** The key its colour comes from, picked so the listed sources differ while the palette lasts. */
  color: string
}

export const OTHER_SOURCE = 'other'

/** What the filters need of an automation, or of a loop filed under its conversation. */
type SourceItem = Pick<AgentTrigger, 'id' | 'targetSessionId' | 'targetBerga'>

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
  triggers: readonly SourceItem[],
  conversations: ReadonlyMap<string, Conversation>,
  isBot: (conversation: Conversation) => boolean,
  /** How many of the person's own items (personal tasks) the "Personal" source holds. */
  personal = 0,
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
    const berga = trigger.targetBerga && trigger.targetSessionId
    const bot = berga ? { sessionId: berga, title: BERGA_NAME } : target && botOf(target)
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
      ...(berga ? { berga: true as const } : {}),
      count: 0,
      color: key,
    }

    source.count += 1
    sources.set(key, source)
    byTrigger.set(trigger.id, key)
  }
  if (personal) byTrigger.set(PERSONAL_SOURCE, PERSONAL_SOURCE)
  if (personal)
    sources.set(PERSONAL_SOURCE, {
      key: PERSONAL_SOURCE,
      kind: 'personal',
      name: '',
      count: personal,
      color: PERSONAL_SOURCE,
    })
  const order: Record<CalendarSourceKind, number> = {
    bot: 0,
    personal: 1,
    google: 2,
    feed: 3,
    place: 4,
    other: 5,
  }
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
    sourceOf: (trigger: Pick<SourceItem, 'id'>) => byTrigger.get(trigger.id) ?? OTHER_SOURCE,
    colorOf: (trigger: Pick<SourceItem, 'id'>) =>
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
const layersKey = (teamId: string) => `mexerica.automationCalendar.hiddenLayers.${teamId}`

/** The kinds of event the grid can show, each a box in the filters, all on by default. */
export const CALENDAR_LAYERS = [
  'automations',
  'loops',
  'reminders',
  'tasks',
  'google',
  'posts',
] as const
export type CalendarLayer = (typeof CALENDAR_LAYERS)[number]

/** The kinds unticked in this team's filters, kept on this device; an unknown one is dropped. */
export function readHiddenLayers(teamId: string): Set<CalendarLayer> {
  return new Set(
    [...readKeys(layersKey(teamId))].filter((key): key is CalendarLayer =>
      (CALENDAR_LAYERS as readonly string[]).includes(key),
    ),
  )
}

export function writeHiddenLayers(teamId: string, hidden: ReadonlySet<CalendarLayer>) {
  writeKeys(layersKey(teamId), hidden)
}

function readKeys(key: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(readLocalStorage(key) ?? '[]')

    return new Set(Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeKeys(key: string, keys: ReadonlySet<string>) {
  writeLocalStorage(key, JSON.stringify([...keys].sort((a, b) => a.localeCompare(b))))
}

/** The sources unticked in this team's filters, kept on this device; a new source shows. */
export function readHiddenSources(teamId: string): Set<string> {
  return readKeys(hiddenKey(teamId))
}

export function writeHiddenSources(teamId: string, hidden: ReadonlySet<string>) {
  writeKeys(hiddenKey(teamId), hidden)
}

export const readPanelHidden = () => readLocalStorage(panelKey) !== '0'

export const writePanelHidden = (hidden: boolean) => writeLocalStorage(panelKey, hidden ? '1' : '0')

/** Showing everything in Upcoming must keep the other calendar's layer choices. */
export function hiddenOutsideUpcoming(hidden: ReadonlySet<CalendarLayer>): Set<CalendarLayer> {
  return new Set([...hidden].filter((layer) => layer !== 'automations' && layer !== 'loops'))
}
