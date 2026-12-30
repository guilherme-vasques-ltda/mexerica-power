// Minhas tarefas, Pessoas and Notas for Berga and the person's own Bots (MEP-983): find, create and
// update (MEPO-487), only in the person's own account, only in their private chat. The areas' HTTP
// routes still refuse agents; these tools call the same services with the turn's own owner. Nothing
// here deletes: a write returns what the person's app needs to undo it.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { AppError } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { actorOf, mayActAlone } from '../act-alone/policy'
import { asksFirst } from '../act-alone/store'
import { taskEditedAlone } from '../act-alone/task-edit'
import { hiddenAreasOf, personalAreaEnabled } from '../area-preferences/store'
import { INBOX, operation as taskOperation } from '../personal-tasks/model'

import { areaOn, ownerOf, ownerTurn } from './gate'
import { NOTES_RUN } from './run-notes'
import { PEOPLE_RUN } from './run-people'
import { TASKS_RUN } from './run-tasks'
import { DATA_NOTE, matches, MAX_LISTED, opId, page, services, valid } from './run-shared'
import { DESCRIPTIONS, inputs, PERSONAL_AREA_TOOLS, WRITES } from './schema'
import { secretIn } from './secrets'

import type { Owner, PersonalArea } from './gate'
import type { Run, Services } from './run-shared'
import type { PersonalAreaTool } from './schema'
import type { AloneKind } from '../act-alone/kinds'
import type { Actor } from '../act-alone/store'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

export { PERSONAL_AREA_TOOLS } from './schema'
export type { PersonalAreaTool } from './schema'
export { MAX_UNDO_BODY } from './run-shared'
export type { From, Services } from './run-shared'

export const MAX_CREATES_PER_TURN = 5

/** A list this short carries the notes too, so an edit starts from what is saved. */
const NOTES_SHOWN = 5

/** The preference key a person sets to stop Berga and the Bots from saving on their own. */
export const AUTOSAVE_KEY = 'autosave'

export const RUN: Record<PersonalAreaTool, Run> = {
  async personal_tasks_list(owner, data, store) {
    const { items, lists, blocks = [] } = await store.tasks.snapshot(owner)
    const listName = new Map(lists.map((list) => [list.id, list.name]))
    const open = items
      .filter((item) => !item.completedAt && !item.archivedAt)
      .filter((item) => matches(data.query as string | undefined, item.title))
      .sort((a, b) => (a.due?.date ?? '9999').localeCompare(b.due?.date ?? '9999'))

    const planned = (id: string) =>
      blocks
        .filter((block) => block.taskId === id && block.status === 'open')
        .sort((a, b) => a.instant.localeCompare(b.instant))
        .map(({ date, time, zone, minutes }) => ({ date, time, timeZone: zone, minutes }))

    return {
      note: DATA_NOTE,
      tasks: open.slice(0, MAX_LISTED).map((item) => ({
        id: item.id,
        title: item.title,
        priority: item.priority,
        ...(item.notes
          ? open.length <= NOTES_SHOWN
            ? { notes: item.notes }
            : { hasNotes: true }
          : {}),
        ...(item.due ? { due: item.due } : {}),
        ...(config.mexericaPersonalTasks.blocks && planned(item.id).length > 0
          ? { reserved: planned(item.id) }
          : {}),
        list: item.listId === INBOX ? 'Inbox' : (listName.get(item.listId) ?? ''),
      })),
      more: open.length > MAX_LISTED,
    }
  },
  async personal_task_create(owner, data, store) {
    const id = randomUUID()
    const date = data.date as string | undefined
    const due = !date ? null : data.time ? { date, time: data.time, zone: data.timeZone } : { date }
    const command = valid(taskOperation, {
      kind: 'item.create',
      id,
      opId: opId(),
      fields: {
        title: data.title,
        ...(data.notes ? { notes: data.notes } : {}),
        listId: INBOX,
        priority: 'none',
        due,
      },
    })

    await store.tasks.apply(owner, command)

    return {
      created: {
        area: 'tasks',
        id,
        title: data.title,
        ...(due ? { due } : {}),
        open: page(owner, 'personal-tasks'),
      },
    }
  },
  ...TASKS_RUN,
  ...PEOPLE_RUN,
  ...NOTES_RUN,
}

const none: PreviewToolModule = { definitions: [], handlers: () => ({}) }
const creates = new Map<string, number>()

function spend(turnKey: string): boolean {
  const used = creates.get(turnKey) ?? 0

  if (used >= MAX_CREATES_PER_TURN) return false
  if (creates.size > 1_000) creates.delete(creates.keys().next().value!)
  creates.set(turnKey, used + 1)

  return true
}

type Deps = {
  run?: Partial<Record<PersonalAreaTool, Run>>
  services?: () => Services
  turn?: (ctx: PreviewToolContext) => Promise<boolean>
  area?: (owner: Owner, area: PersonalArea) => boolean | Promise<boolean>
  autosave?: (owner: Owner) => Promise<boolean>
  peopleRecall?: (owner: Owner) => Promise<boolean>
  alone?: {
    asks: typeof asksFirst
    actor: (ctx: PreviewToolContext) => Promise<Actor | undefined>
    may: typeof mayActAlone
    edited?: typeof taskEditedAlone
  }
}

/** Saving on their own is on for everyone until the person turns it off in Plugins. */
export async function autosaveOn(owner: Owner): Promise<boolean> {
  return !(await hiddenAreasOf(owner.userId)).includes(AUTOSAVE_KEY)
}

const TEXT_FIELDS = ['title', 'notes', 'body', 'append', 'name', 'relation', 'contact', 'addNote']

export async function personalAreasToolModule(
  ctx: PreviewToolContext,
  deps: Deps = {},
): Promise<PreviewToolModule> {
  const { turn = ownerTurn, area = areaOn, services: open = services, autosave = autosaveOn } = deps
  const {
    alone = { asks: asksFirst, actor: actorOf, may: mayActAlone },
    peopleRecall = (owner) => personalAreaEnabled(owner, 'people'),
  } = deps
  // The list depends only on the server's switches, never on the turn: a list that changed from
  // turn to turn would drop the prompt cache and restart the agent. The turn is checked per call.
  const owner = ownerOf(ctx)
  const all = Object.keys(PERSONAL_AREA_TOOLS) as PersonalAreaTool[]
  const on = await Promise.all(all.map(async (name) => area(owner, PERSONAL_AREA_TOOLS[name])))
  const names = all.filter((_, i) => on[i])

  if (!names.length) return none
  /** A server rule, never the model's word: off, People and Notes only get suggestions. */
  const savesAlone = async (current: PreviewToolContext, name: PersonalAreaTool) => {
    if (name === 'personal_task_update')
      return {
        actor: await alone.actor(current).catch(() => undefined),
        approved: !(await (alone.edited ?? taskEditedAlone)(current)),
      }
    const kind = ({ people: 'person', notes: 'note' } as const)[
      PERSONAL_AREA_TOOLS[name] as 'people' | 'notes'
    ] as AloneKind | undefined

    if (!(await autosave(owner).catch(() => false))) return { autosave: false }
    if (!kind) return { autosave: true }
    if (await alone.asks(current, kind).catch(() => true)) return { autosave: false }

    const actor = await alone.actor(current).catch(() => undefined)

    if (!actor) return { autosave: true }
    const replace = name.endsWith('_update') && (await alone.may(current, kind))

    return { autosave: true, actor, ...(replace ? { replace } : {}) }
  }

  return {
    definitions: names.map((name) => ({
      name,
      description: DESCRIPTIONS[name],
      inputSchema: toolInputJsonSchema(inputs[name]),
    })),
    handlers(current): Record<string, ToolHandler> {
      if (
        current.userId !== ctx.userId ||
        current.teamId !== ctx.teamId ||
        current.sessionId !== ctx.sessionId ||
        current.turnKey !== ctx.turnKey
      )
        return {}

      return Object.fromEntries(
        names.map((name) => [
          name,
          async (args: Record<string, unknown>) => {
            const parsed = inputs[name].safeParse(args)

            if (!parsed.success) return toolError('Invalid arguments. Check the tool definition.')
            if (
              !(await turn(current).catch(() => false)) ||
              !(await area(owner, PERSONAL_AREA_TOOLS[name]))
            )
              return toolError('Only the person, in their own private chat, can use this area.')
            const data = parsed.data as Record<string, unknown>

            if (
              name === 'personal_people_find' &&
              data.topic !== undefined &&
              !(await peopleRecall(owner).catch(() => false))
            )
              return toolError('This person has turned off People. Leave their history out.')
            if (WRITES.has(name)) {
              const secret = await secretIn(TEXT_FIELDS.map((field) => data[field] as string))

              if (secret) return toolError(secret)
              if (!spend(current.turnKey!))
                return toolError(
                  `At most ${MAX_CREATES_PER_TURN} saves per message. Ask the person to send the rest in a new message.`,
                )
            }
            try {
              return toolResult(
                await (deps.run?.[name] ?? RUN[name])(owner, data, open(), {
                  sessionId: current.sessionId,
                  ...(WRITES.has(name) ? await savesAlone(current, name) : { autosave: false }),
                }),
              )
            } catch (error) {
              return toolError(
                error instanceof AppError ? error.message : 'This area is unavailable right now.',
              )
            }
          },
        ]),
      )
    },
  }
}
