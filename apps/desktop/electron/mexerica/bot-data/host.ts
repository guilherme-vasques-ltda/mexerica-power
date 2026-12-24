// The records a person's Bots keep on this computer (MEP-825): one SQLite file per dataset in
// ~/.mexerica/bot-data, each beside a small file that says whose it is and what it holds. The
// server's tool writes and reads through `call`; only the person's own screen lists and deletes.
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { BotDataRefusal, describeDataset, digest, requireValue } from './contract.ts'
import { localData } from './local.ts'
import { createPrivateRoot, privateRoot } from './private-files.ts'

import type { BotDataView, Usage } from './contract.ts'
import type { Context, Dataset, Right } from './contract.ts'

/** The signed-in person and the server they are signed in to; null while signed out. */
export type Account = { server: string; owner: string } | null
export type Scope = {
  team: string
  bot: string
  botName: string
  conversation: string
  turn: string
}
type Entry = { server: string; owner: string; purpose: string; dataset: Dataset } & Pick<
  Scope,
  'team' | 'bot' | 'botName'
>

const MAX_DATASETS = 50
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const TOOL_RIGHTS: Right[] = ['read', 'save', 'correct', 'preview']
const OWNER_RIGHTS: Right[] = ['read', 'preview', 'recover', 'remove']

export function botDataRoot(home = homedir()) {
  const base = join(home, '.mexerica-teste')

  mkdirSync(base, { recursive: true, mode: 0o700 })
  const root = join(realpathSync(base), 'bot-data')

  if (!existsSync(root)) createPrivateRoot(root)
  requireValue(privateRoot(root))

  return root
}

const text = (value: unknown, max: number): string => {
  requireValue(typeof value === 'string' && value.trim() && value.length <= max)

  return value.trim()
}

function labelsOf(value: unknown): Record<string, string> {
  requireValue(value && typeof value === 'object' && !Array.isArray(value))
  const labels = Object.entries(value).map(([key, label]) => {
    requireValue(ID.test(key))

    return [key, text(label, 160)] as const
  })

  requireValue(labels.length > 0 && labels.length <= 1000)

  return Object.fromEntries(labels)
}

export function botDataHost(account: () => Account, rootOf: () => string = () => botDataRoot()) {
  const plans = new Map<string, () => void>()

  function fileOf(entry: Entry) {
    const { server, owner, team, bot, dataset } = entry

    return join(rootOf(), `${digest(server, owner, team, bot, dataset.id)}.json`)
  }
  function store(entry: Entry) {
    const file = fileOf(entry)
    const temp = `${file}.${randomUUID()}.part`

    writeFileSync(temp, JSON.stringify(entry), { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  }
  function entries(): Entry[] {
    const mine = account()

    requireValue(mine)
    const root = rootOf()

    return readdirSync(root)
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => {
        try {
          const entry = JSON.parse(readFileSync(join(root, name), 'utf8')) as Entry

          return entry.server === mine.server && entry.owner === mine.owner ? [entry] : []
        } catch {
          return []
        }
      })
  }
  function open(entry: Entry, permissions: Right[], conversation: string, turn: string) {
    const current = (): Context => {
      const now = account()

      return {
        server: now?.server ?? '',
        owner: now?.owner ?? '',
        actor: entry.owner,
        team: entry.team,
        bot: entry.bot,
        device: 'this-computer',
        runtime: 'local',
        conversation,
        turn,
        revision: 1,
        purpose: entry.purpose,
        supported: true,
        privateTurn: true,
        privateContinuity: true,
        sourceReady: true,
        datasets: [entry.dataset],
        permissions,
      }
    }

    return localData(rootOf(), current)
  }
  const own = (entry: Entry) => open(entry, OWNER_RIGHTS, 'storage', 'storage')
  const usageOf = (entry: Entry): Usage => ({ ...own(entry).measure()[0], bot: entry.botName })

  function create(scope: Scope, mine: NonNullable<Account>, args: Record<string, unknown>) {
    const { op: _, dataset: id, name, unit, source, purpose, labels, ...rest } = args
    const known = entries().filter((entry) => entry.team === scope.team && entry.bot === scope.bot)

    requireValue(!Object.keys(rest).length && typeof id === 'string' && ID.test(id))
    if (known.some((entry) => entry.dataset.id === id))
      throw new BotDataRefusal(
        'This dataset already exists. Use list, then extend it or save to it.',
      )
    if (known.length >= MAX_DATASETS)
      throw new BotDataRefusal('This Bot already keeps 50 datasets.')
    const entry: Entry = {
      ...mine,
      team: scope.team,
      bot: scope.bot,
      botName: scope.botName,
      purpose: text(purpose, 300),
      dataset: {
        id,
        name: text(name, 80),
        unit: text(unit, 40),
        source: text(source, 160),
        labels: labelsOf(labels),
      },
    }

    describeDataset(entry.dataset)
    store(entry)

    return { created: entry.dataset }
  }

  function extend(entry: Entry, args: Record<string, unknown>) {
    const { op: _, dataset: __, labels, ...rest } = args

    requireValue(!Object.keys(rest).length)
    const next = { ...entry.dataset, labels: { ...labelsOf(labels), ...entry.dataset.labels } }

    describeDataset(next)
    store({ ...entry, dataset: next })

    return { extended: next }
  }

  return {
    /** One request of the Bot's tool. It can preview a cleanup, never delete. */
    async call(scope: Scope, input: unknown, signal: AbortSignal): Promise<unknown> {
      const mine = account()

      requireValue(
        mine && Object.values(scope).every((value) => typeof value === 'string' && value.trim()),
      )
      requireValue(input && typeof input === 'object' && !Array.isArray(input))
      const args = input as Record<string, unknown>

      if (args.op === 'create') return create(scope, mine, args)
      const known = entries().filter(
        (entry) => entry.team === scope.team && entry.bot === scope.bot,
      )

      if (args.op === 'list')
        return { datasets: known.map(({ dataset, purpose }) => ({ ...dataset, purpose })) }
      const entry = known.find(({ dataset }) => dataset.id === args.dataset)

      if (!entry) throw new BotDataRefusal('No such dataset. Use list to see what this Bot keeps.')
      if (args.op === 'extend') return extend(entry, args)
      // A renamed Bot shows its new name from its next use on.
      if (entry.botName !== scope.botName) store({ ...entry, botName: scope.botName })
      const service = open(entry, TOOL_RIGHTS, scope.conversation, scope.turn)

      return JSON.parse(await service.tool.run(args, signal)) as unknown
    },
    /** Everything the signed-in person's Bots keep here. What cannot be read is null, never zero. */
    view(): BotDataView {
      const databases: Usage[] = []
      const records: BotDataView['records'] = {}

      for (const entry of entries()) {
        const usage = usageOf(entry)

        databases.push(usage)
        try {
          records[usage.id] = own(entry)
            .records()
            .map((row) => ({ ...row, bot: entry.botName }))
        } catch {
          databases[databases.length - 1] = { ...usage, main: null, auxiliary: null }
        }
      }

      return { databases, records }
    },
    /** What a cleanup would delete, and the token that confirms exactly that. */
    preview(id: string): { count: number; token: string } {
      const entry = entries().find((item) => usageOf(item).id === id)

      requireValue(entry)
      const plan = usageOf(entry).main === 0 ? null : own(entry).disposal(entry.dataset.id)
      const token = randomUUID()

      plans.clear()
      plans.set(token, () => {
        if (plan) plan.confirm(true)
        else requireValue(usageOf(entry).main === 0)
        rmSync(fileOf(entry), { force: true })
      })

      return { count: plan?.count ?? 0, token }
    },
    confirm(token: string) {
      const run = plans.get(token)

      plans.delete(token)
      requireValue(run)
      run()
    },
  }
}

export type BotDataHost = ReturnType<typeof botDataHost>
