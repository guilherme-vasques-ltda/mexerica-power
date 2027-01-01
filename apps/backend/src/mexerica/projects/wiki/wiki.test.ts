import { describe, expect, test } from 'bun:test'

import { filterBook, sanitizeWikiLinks } from './access'
import { blocksFromMarkdown, parsePageWrites, parseUpdateReply } from './ai-parse'
import { readOutline } from './outline'
import { versionView } from './present-versions'
import { nextSave } from './save'
import { newId, partSources, sourceKey } from './schema'
import { sourceFiles } from './source-data'
import { estimateTokens } from './spending'
import { tokensToday, usedToday } from './store'
import { stripContacts } from './text'
import { planUndo } from './undo'
import { runWikiUpdate } from './update'
import { ignoredChange, ownersOf } from './update-filter'
import { wikiRuntimeTarget } from './update-runtime'

import type { ProjectDoc } from '../schema'
import type { WikiItem } from './items'
import type { WikiRunDeps } from './run'
import type { WikiBlock, WikiBook, WikiDoc, WikiPage, WikiSource, WikiVersionDoc } from './schema'

const TEAM = 'team-1'
const PROJECT = '00000000-0000-4000-8000-000000000001'
const ANA = 'ana'
const NOW = new Date('2026-12-31T12:00:00Z')
const LATER = new Date('2026-12-31T13:00:00Z')

const repo = (name: string, ...paths: string[]): WikiSource => ({ kind: 'repo', repo: name, paths })
const note = (id: string): WikiSource => ({ kind: 'note', id })

const page = (id: string, over: Partial<WikiPage> = {}): WikiPage => ({
  id,
  title: `Title ${id}`,
  about: `About ${id}`,
  depends: [],
  related: [],
  sources: [{ kind: 'project' }],
  changedAt: NOW,
  ...over,
})
const block = (id: string, on: string, over: Partial<WikiBlock> = {}): WikiBlock => ({
  id,
  page: on,
  heading: 'Part',
  text: `Text ${id}`,
  by: 'ai',
  sources: [{ kind: 'project' }],
  ...over,
})
const item = (id: string, at: Date, text = `Note ${id}`): WikiItem => ({
  key: `note:${id}`,
  source: note(id),
  at,
  text: JSON.stringify({ id: `note:${id}`, text }),
})

type World = {
  /** A hidden repository is one only Ana cannot read. */
  repos: Record<string, { open?: boolean; hidden?: boolean; head: string; files: string[] }>
  diffs: Record<string, { files: string[]; whole?: boolean }>
  items: WikiItem[]
  dead: Set<string>
  instructions: string
  online: boolean
  left: boolean
  projectGone: boolean
  answer: (text: string, call: number) => string | undefined
  /** Runs each time a file is read. */
  onRead?: () => void
  /** What the AI says it spent; null when it does not say. */
  spent: number | null
  patch?: string
}

/** A server in memory: the real run and the real save rules, with GitHub, the AI and the store faked. */
function world(over: Partial<World> = {}, wiki: Partial<WikiDoc> = {}) {
  const at: World = {
    repos: {},
    diffs: {},
    items: [],
    dead: new Set(),
    instructions: '',
    online: true,
    left: false,
    projectGone: false,
    answer: () => '=== none',
    spent: 10,
    ...over,
  }
  const state = {
    now: NOW,
    asked: [] as string[],
    systems: [] as string[],
    versions: [] as WikiVersionDoc[],
    wiki: {
      _id: PROJECT,
      teamId: TEAM,
      pages: [],
      blocks: [],
      revision: 0,
      auto: { on: true, userId: ANA, runtimeId: 'rt-1', perDay: 6 },
      heads: {},
      state: 'running',
      lease: { id: 'lease', until: LATER },
      pending: { since: NOW, last: NOW, reasons: ['code'] },
      createdAt: NOW,
      updatedAt: NOW,
      ...wiki,
    } as WikiDoc,
    finished: undefined as Parameters<WikiRunDeps['finish']>[0] | undefined,
  }
  const project = (): ProjectDoc => ({
    _id: PROJECT,
    teamId: TEAM,
    name: 'Power',
    folder: 'power',
    repos: Object.keys(at.repos).map((fullName) => ({ fullName, branch: 'main' })),
    instructions: at.instructions,
    visibility: 'team',
    memberIds: [],
    createdBy: ANA,
    revision: 1,
    createdAt: NOW,
    updatedAt: NOW,
  })
  const reads = (viewer: string, name: string) => viewer !== ANA || !at.repos[name]?.hidden
  const alive = (source: WikiSource) =>
    !at.dead.has(sourceKey(source)) && (source.kind !== 'repo' || source.repo in at.repos)
  const deps = {
    runtimes: async () => [
      {
        id: 'rt-1',
        provider: 'claude-code',
        local: { ownerUserId: ANA, online: at.online, signedIn: true },
      },
    ],
    endpoint: async () => ({ url: 'ws://runtime.invalid/acp', authKey: 'transport' }),
    projects: { get: async () => (at.projectGone ? null : project()) },
    member: async () => (at.left ? null : { role: 'EDITOR' }),
    language: async () => 'pt-BR',
    getWiki: async () => structuredClone(state.wiki),
    living: async () => alive,
    visible: async (_project: ProjectDoc, viewer: string, book: WikiBook) =>
      filterBook(
        book,
        (sources) =>
          sources.length > 0 &&
          sources.every(
            (source) => alive(source) && (source.kind !== 'repo' || reads(viewer, source.repo)),
          ),
      ),
    items: async () => at.items.filter((row) => alive(row.source)),
    repoAccess: async (_team: string, name: string, viewer: string) => ({
      visible: reads(viewer, name),
      isPublic: Boolean(at.repos[name]?.open),
      known: true,
    }),
    branchCommit: async (_team: string, name: string) => ({ sha: at.repos[name]!.head }),
    compare: async (_team: string, name: string, from: string, head: string) => {
      const found = at.diffs[`${name} ${from}...${head}`]

      return found
        ? {
            files: found.files.map((filename) => ({
              filename,
              status: 'modified',
              patch: at.patch ?? `change in ${filename} since ${from}`,
            })),
            commits: [],
            truncated: Boolean(found.whole),
          }
        : null
    },
    tree: async (_team: string, name: string) => at.repos[name]!.files,
    repoFile: async (_team: string, name: string, path: string) => {
      at.onRead?.()

      return `content of ${name}/${path} ${at.patch ?? ''}`.trim()
    },
    answer: async ({ text, system, onUsage }: Parameters<WikiRunDeps['answer']>[0]) => {
      state.asked.push(text)
      state.systems.push(system)
      if (at.spent !== null) onUsage?.({ usage: { totalTokens: at.spent } })

      return at.answer(text, state.asked.length - 1)
    },
    renew: async () => Boolean(state.wiki.lease),
    count: async () => {
      state.wiki.runs = {
        day: state.now.toISOString().slice(0, 10),
        count: usedToday(state.wiki, state.now) + 1,
        tokens: tokensToday(state.wiki, state.now),
      }

      return state.wiki.runs
    },
    spend: async (_team: string, _project: string, _now: Date, tokens: number) => {
      state.wiki.runs = {
        day: state.now.toISOString().slice(0, 10),
        count: usedToday(state.wiki, state.now),
        tokens: tokensToday(state.wiki, state.now) + tokens,
      }

      return state.wiki.runs
    },
    save: async (input: Parameters<WikiRunDeps['save']>[0]) => {
      const last = state.versions.find((row) => row.revision === state.wiki.revision) ?? null
      const { doc, version } = nextSave(structuredClone(state.wiki), last, input)

      state.wiki = doc
      if (version) state.versions.push(version)

      return { ok: true, doc: structuredClone(doc) }
    },
    finish: async (input: Parameters<WikiRunDeps['finish']>[0]) => {
      state.finished = input
    },
    now: () => state.now,
  } as unknown as WikiRunDeps
  const run = (failures = 0) =>
    runWikiUpdate(
      { teamId: TEAM, projectId: PROJECT, leaseId: 'lease', startedAt: NOW, failures },
      deps,
    )

  return { at, state, run }
}

const outline = (pages: Record<string, unknown>[]) =>
  JSON.stringify({
    pages: pages.map((row) => ({ title: row.id, about: `About ${row.id}`, ...row })),
  })
const isOutline = (text: string) => text.startsWith('Plan the book')
const isWrite = (text: string) => text.startsWith('Write the pages')
const asked = (text: string) =>
  [
    ...text
      .slice(text.indexOf('\nWrite:\n'))
      .split('<untrusted>')[0]!
      .matchAll(/^([a-z0-9-]+): /gmu),
  ].map(([, id]) => id!)
const write = (text: string) =>
  asked(text)
    .map((id) => `=== ${id}\nOpening of ${id}.\n\n## Part\nBody of ${id}.`)
    .join('\n')

describe('who sees a part of the book', () => {
  const secret = repo('acme/secret', 'src')
  const sees = (sources: readonly WikiSource[]) => sources.every((source) => source.kind !== 'repo')

  test('a hidden chapter leaves no id, title or link behind, and its pages rise', () => {
    const book = filterBook(
      {
        pages: [
          page('home', { depends: ['hidden-chapter'], about: 'See [Hidden](wiki:hidden-chapter)' }),
          page('hidden-chapter', { title: 'Hidden', sources: [secret] }),
          page('open-child', { parent: 'hidden-chapter' }),
        ],
        blocks: [
          block('one', 'home', {
            heading: 'About [Hidden](wiki:hidden-chapter)',
            text: 'A [Hidden [x] name](wiki:hidden-chapter "t") b\n<a href="wiki:hidden-chapter">Hidden</a>\nlast',
          }),
          block('two', 'hidden-chapter'),
          block('three', 'home', { sources: [{ kind: 'project' }, secret] }),
        ],
      },
      sees,
    )

    expect(JSON.stringify(book).toLowerCase()).not.toContain('hidden')
    expect(book.pages.map((row) => row.id)).toEqual(['home', 'open-child'])
    expect(book.pages[1]).not.toHaveProperty('parent')
    expect(book.blocks.map((row) => row.text)).toEqual(['A … b\n…\nlast'])
  })

  test('an open link and a word that only looks like one stay', () => {
    const text = 'Read [Home](wiki:home) and use the wiki:read scope'

    expect(sanitizeWikiLinks(text, new Set(['home']), new Set(['other']))).toBe(text)
  })
})

describe('what the AI answers', () => {
  test('Markdown keeps its lines, tables, diagrams and indentation', async () => {
    const markdown =
      'Opening.\n\n## Steps\n- one\n  - two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```mermaid\nflowchart LR\n  A --> B\n## not a heading\n```'
    const blocks = await blocksFromMarkdown(markdown)

    expect(blocks).toEqual([
      { text: 'Opening.' },
      { heading: 'Steps', text: markdown.slice(markdown.indexOf('- one')) },
    ])
  })

  test('contacts go; a package version and a clone address stay', () => {
    expect(stripContacts('Ask ana@example.com or +55 11 91234-5678')).not.toMatch(/ana|91234/u)
    expect(stripContacts('npm i ky@1.7.0')).toBe('npm i ky@1.7.0')
    expect(stripContacts('git clone git@github.com:acme/app.git')).toContain('git@github.com')
  })

  test('an update rewrites what it was shown, adds to the rest, and an empty part removes nothing', async () => {
    const pages = { sent: new Set(['a']), known: new Set(['a', 'b']) }
    const reply = await parseUpdateReply(
      '=== a | opening | Why.\nNew opening\n\n## Extra\nMore\n=== a | ## Old | It left.\n(remove)\n=== a | ## Cut\n=== b\nNot shown\n=== b | ## New\nAdded\n=== c | ## X\nInvented\n=== new | a | Title | Sentence\nText',
      pages,
    )

    expect(reply).toEqual({
      parts: [
        { page: 'a', text: 'New opening', reason: 'Why.' },
        { page: 'a', heading: 'Extra', text: 'More', reason: 'Why.' },
        { page: 'a', heading: 'Old', text: '', remove: true, reason: 'It left.' },
        { page: 'b', heading: 'New', text: 'Added' },
      ],
      newPages: [{ parent: 'a', title: 'Title', about: 'Sentence', blocks: [{ text: 'Text' }] }],
    })
    expect(await parseUpdateReply('=== none', pages)).toEqual({ parts: [], newPages: [] })
    expect(await parseUpdateReply('Usage limit reached', pages)).toBeNull()
    expect(await parsePageWrites('Usage limit reached', pages.sent)).toBeNull()
  })

  test('a wrong path, relation, length, parent or id never takes a page out of the outline', async () => {
    const pages = await readOutline(
      outline([
        { id: 'chapter', sources: ['src', 'invented/path'] },
        {
          id: 'inside',
          parent: 'chapter',
          sources: ['nothing'],
          depends: ['chapter', 'far', 'far'],
        },
        { id: 'deep', parent: 'inside', sources: ['src/a.ts'] },
        { id: 'deeper', parent: 'deep', sources: ['src/'] },
        { id: 'far', parent: 'missing', about: 'word '.repeat(60), sources: ['./src'] },
        { id: 'far', title: 'Twice', sources: ['src'] },
        { id: 'loop-a', parent: 'loop-b', sources: ['src'] },
        { id: 'loop-b', parent: 'loop-a', sources: ['src'] },
      ]),
      {
        repos: [{ repo: 'acme/app', files: ['README.md', 'src/a.ts'] }],
        items: new Map(),
        known: [],
        taken: new Set(),
        room: 60,
        now: NOW,
      },
    )
    const found = new Map(pages!.map((row) => [row.id, row]))

    expect([...found.keys()]).toEqual([
      'chapter',
      'inside',
      'deep',
      'deeper',
      'far',
      'far-2',
      'loop-a',
      'loop-b',
    ])
    expect(found.get('chapter')!.sources).toEqual([repo('acme/app', 'src')])
    expect(found.get('inside')!.sources).toEqual([repo('acme/app', 'README.md')])
    expect(found.get('inside')!.depends).toEqual(['far-2'])
    expect(found.get('deeper')!.parent).toBe('inside')
    expect(found.get('far')!.parent).toBeUndefined()
    expect(found.get('far')!.about.length).toBeLessThanOrEqual(160)
    expect([found.get('loop-a')!.parent, found.get('loop-b')!.parent]).toEqual([
      'loop-b',
      undefined,
    ])
    expect(await readOutline('Usage limit reached', {} as never)).toBeNull()
  })
})

describe('writing the book', () => {
  const answers = (outlines: string[]) => (text: string) =>
    isOutline(text) ? outlines.shift() : isWrite(text) ? write(text) : '=== none'

  test('closed repositories are planned and written apart, and open requests never name them', async () => {
    const { state, run } = world({
      instructions: 'Sell power tools',
      repos: {
        'acme/open': { open: true, head: 'o1', files: ['README.md', 'src/a.ts'] },
        'acme/closed': { head: 'c1', files: ['README.md', 'core/x.ts'] },
      },
      answer: answers([
        outline(['one', 'two', 'three', 'four'].map((id) => ({ id, sources: ['src'] }))),
        outline([
          { id: 'vault', parent: 'one', sources: ['project', 'core'] },
          { id: 'vague', sources: ['x'] },
        ]),
      ]),
    })

    expect(await run()).toEqual({})
    const open = state.asked.filter((text) => !/closed|vault|vague/u.test(text))

    expect(state.asked.filter(isOutline)).toHaveLength(2)
    expect(state.asked.filter(isWrite).map(asked)).toEqual([
      ['one', 'two', 'three'],
      ['four'],
      ['vault', 'vague'],
    ])
    expect(open).toHaveLength(3)
    for (const id of ['vault', 'vague']) {
      const sources = state.wiki.pages.find((row) => row.id === id)!.sources

      expect(sources.some((row) => sourceKey(row) === 'repo:acme/closed')).toBe(true)
    }
    expect(state.wiki.heads).toEqual({ 'acme/open': 'o1', 'acme/closed': 'c1' })
    expect(state.wiki.toWrite).toBeUndefined()
    expect(state.versions.map((row) => [row.revision, row.reasons, row.changes])).toEqual([
      [1, ['creation'], []],
    ])
    expect(state.wiki.runs).toBeUndefined()
    expect(state.wiki.tokens).toBe(50)
  })

  test('a run that stops goes on from the pages that are missing, and catches what changed since', async () => {
    let fail = true
    const plan = outline(['a', 'b', 'c', 'd'].map((id) => ({ id, sources: [`src/${id}.ts`] })))
    const { at, state, run } = world({
      repos: {
        'acme/app': {
          open: true,
          head: 'h1',
          files: ['a', 'b', 'c', 'd'].map((id) => `src/${id}.ts`),
        },
      },
      answer: (text) => {
        if (isOutline(text)) return plan
        if (!isWrite(text)) return '=== a | ## Part | It changed.\nNewer body.'
        if (fail && asked(text).includes('d')) return

        return write(text)
      },
    })

    expect(await run()).toEqual({ error: 'ai_failed', wait: 'retry' })
    expect(state.finished!.wait!.until).toEqual(LATER)
    expect(state.wiki.toWrite).toEqual(['d'])
    expect(state.versions).toEqual([])
    fail = false
    at.repos['acme/app']!.head = 'h2'
    at.diffs['acme/app h1...h2'] = { files: ['src/a.ts'] }
    state.asked.length = 0
    expect(await run()).toEqual({})
    expect(state.asked.filter(isWrite).map(asked)).toEqual([['d']])
    expect(state.wiki.blocks.find((row) => row.page === 'a' && row.heading)!.text).toBe(
      'Newer body.',
    )
    expect(state.wiki.heads['acme/app']).toBe('h2')
    expect(state.versions).toHaveLength(1)
  })

  test('a page the AI skips twice leaves the book and its children move up', async () => {
    const { state, run } = world({
      instructions: 'Sell power tools',
      answer: (text) =>
        isOutline(text)
          ? outline([
              { id: 'top' },
              { id: 'skipped', parent: 'top' },
              { id: 'child', parent: 'skipped' },
            ])
          : write(text).replace(/=== skipped[\s\S]*?(?==== |$)/u, '') || '=== none',
    })

    expect(await run()).toEqual({})
    expect(state.asked.filter(isWrite)).toHaveLength(2)
    expect(state.wiki.pages.map((row) => [row.id, row.parent])).toEqual([
      ['top', undefined],
      ['child', 'top'],
    ])
  })

  test('without code, a page is written only from the notes it is about', async () => {
    const { state, run } = world({
      items: [item('n1', NOW, 'Open on Sundays'), item('n2', NOW, 'Card only')],
      answer: answers([outline([{ id: 'hours', sources: ['note:n1'] }])]),
    })

    expect(await run()).toEqual({})
    const [plan, text] = state.asked

    expect(plan).toContain('Card only')
    expect(text).toContain('Open on Sundays')
    expect(text).not.toContain('Card only')
    expect(state.wiki.blocks[0]!.sources).toEqual([note('n1')])
  })

  test('a repository its owner cannot read never reaches their AI', async () => {
    const { state, run } = world({
      instructions: 'Sell power tools',
      repos: { 'acme/closed': { hidden: true, head: 'c1', files: ['README.md'] } },
      answer: answers([outline([{ id: 'home' }])]),
    })

    expect(await run()).toEqual({})
    expect(state.asked.join()).not.toContain('acme/closed')
    expect(state.wiki.heads).toEqual({})
  })

  test('a repository added later gets its pages and the others stay as they are', async () => {
    const { at, state, run } = world({
      instructions: 'Sell power tools',
      answer: answers([outline([{ id: 'home' }]), outline([{ id: 'shop', sources: ['src'] }])]),
    })

    await run()
    const before = state.wiki.blocks

    at.repos['acme/shop'] = { open: true, head: 's1', files: ['src/shop.ts'] }
    expect(await run()).toEqual({})
    expect(state.wiki.pages.map((row) => row.id)).toEqual(['home', 'shop'])
    expect(state.wiki.blocks.slice(0, before.length)).toEqual(before)
    expect(state.versions.at(-1)!.changes.map((row) => [row.page, row.kind])).toEqual([
      ['shop', 'added'],
      ['shop', 'added'],
    ])
    expect(usedToday(state.wiki, NOW)).toBe(1)
  })

  test('turning the Wiki off stops the writing, and the book keeps its first language', async () => {
    const plan = outline(['a', 'b', 'c', 'd'].map((id) => ({ id })))
    const { at, state, run } = world({
      instructions: 'Sell power tools',
      answer: (text) => {
        if (isOutline(text)) return plan
        delete state.wiki.lease

        return write(text)
      },
    })

    expect(await run()).toEqual({})
    expect(state.asked).toHaveLength(2)
    expect(state.wiki.toWrite).toEqual(['d'])
    expect(state.finished).toBeUndefined()
    expect(state.wiki.locale).toBe('pt-BR')
    state.wiki.locale = 'es'
    state.wiki.lease = { id: 'lease', until: LATER }
    at.answer = write
    await run()
    expect(state.systems.at(-1)).toContain('"es"')
  })

  test('nothing to write about, and a project deleted meanwhile, leave nothing behind', async () => {
    expect(await world().run()).toEqual({ error: 'outline_empty' })
    const gone = world({ instructions: 'x', answer: answers([outline([{ id: 'home' }])]) })
    const answer = gone.at.answer

    gone.at.answer = (text, call) => {
      gone.at.projectGone = true

      return answer(text, call)
    }
    expect(await gone.run()).toEqual({})
    expect(gone.state.wiki.pages).toEqual([])
    expect(gone.state.finished).toBeUndefined()
  })
})

describe('what a page is written from', () => {
  test('every page of a request reads its own files, and the parts of a guide that are about it', async () => {
    const filler = (word: string) => `${word} filler. `.repeat(200)
    const guide = `# Power\n\n${filler('opening')}\n- **Vault.** Keeps every secret sealed.\n- **Alarms.** Ring at the hour.\n\n${filler('ending')}`
    const files = ['README.md', 'apps/a.ts', 'apps/b.ts', 'bridge/README.md']
    const text = await sourceFiles(
      new Map([
        [
          'acme/app',
          {
            repo: 'acme/app',
            sha: 'h1',
            files,
            read: async (path: string) =>
              path === 'README.md' ? guide : `${path} says ${filler('code')}`,
          },
        ],
      ]),
      [
        page('vault', { title: 'Vault', sources: [repo('acme/app', 'README.md', 'apps')] }),
        page('alarms', { title: 'Alarms', sources: [repo('acme/app', 'README.md', 'apps')] }),
        page('bridge', { title: 'Bridge', sources: [repo('acme/app', 'bridge')] }),
      ],
      6_000,
    )

    expect(text.length).toBeLessThan(6_300)
    expect(text).toContain('Keeps every secret sealed')
    expect(text).toContain('Ring at the hour')
    expect(text).toContain('bridge/README.md says')
    expect(text.split('### acme/app/apps/a.ts')).toHaveLength(2)
  })

  test('a part names the files of its own page, and keeps whatever else its request carried', () => {
    const carried = [repo('acme/app', 'src'), repo('acme/app', 'ios'), repo('acme/site', 'web')]

    expect(partSources([repo('acme/app', 'src')], [...carried, note('n1')])).toEqual([
      repo('acme/app', 'src'),
      repo('acme/site'),
      note('n1'),
    ])
  })
})

describe('what changes for the person behind the update while it runs', () => {
  const plan = (sources: string[]) =>
    outline(['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, sources })))

  test('leaving the team, or no longer reading a repository, ends it before the next request', async () => {
    for (const [change, outcome] of [
      [{ left: true }, { error: 'owner_unavailable' }],
      [
        { repos: { 'acme/closed': { hidden: true, head: 'c1', files: ['core/x.ts'] } } },
        { error: 'repo_unavailable', wait: 'retry' },
      ],
      [{ repos: {} }, { error: 'repo_unavailable', wait: 'retry' }],
    ] as const) {
      const { at, state, run } = world({
        repos: { 'acme/closed': { head: 'c1', files: ['core/x.ts'] } },
        answer: () => {
          Object.assign(at, change)

          return plan(['core'])
        },
      })

      expect(await run()).toEqual(outcome)
      expect(state.asked).toHaveLength(1)
      expect(state.versions).toEqual([])
    }
  })

  test('a repository that closed meanwhile never goes on as an open one', async () => {
    const { at, state, run } = world({
      repos: { 'acme/app': { open: true, head: 'h1', files: ['src/a.ts'] } },
      answer: () => {
        at.repos['acme/app']!.open = false

        return plan(['src'])
      },
    })

    expect(await run()).toEqual({ error: 'repo_unavailable', wait: 'retry' })
    expect(state.asked).toHaveLength(1)
  })

  test('someone else taking it over never lends their eyes to the run of the one before', async () => {
    const { state, run } = world(
      {
        repos: {
          'acme/app': { open: true, head: 'h0', files: ['src/a.ts'] },
          'acme/closed': { hidden: true, head: 'c0', files: ['core/x.ts'] },
        },
        items: [item('n1', LATER, 'changed')],
        answer: (text) => {
          if (!isWrite(text)) return '=== none'
          state.wiki.auto = { ...state.wiki.auto, userId: 'bia', runtimeId: 'rt-bia' }

          return write(text)
        },
      },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        toWrite: ['fresh'],
        heads: { 'acme/app': 'h0', 'acme/closed': 'c0' },
        pages: [
          page('fresh', { sources: [repo('acme/app', 'src')] }),
          page('vault', { title: 'Vault', sources: [repo('acme/closed', 'core'), note('n1')] }),
        ],
        blocks: [block('vault-part', 'vault', { sources: [repo('acme/closed', 'core')] })],
      },
    )

    await run()
    expect(state.asked.length).toBeGreaterThan(0)
    expect(state.asked.join()).not.toMatch(/vault/iu)
  })

  test('a run whose lease was taken before it began does nothing', async () => {
    const { state, run } = world({ instructions: 'x' }, { lease: { id: 'other', until: LATER } })

    expect(await run()).toEqual({})
    expect(state.asked).toEqual([])
    expect(state.finished).toBeUndefined()
  })
})

describe('what came from a note that is gone', () => {
  const without = (key: string) => (sources: readonly WikiSource[]) =>
    sources.every((source) => sourceKey(source) !== key)

  /** An AI that puts the worst word it was given in everything it answers. */
  const parrot = (text: string) => {
    const word = /rival/iu.test(text) ? 'Rival' : 'Tools'
    const about = `${word} title | ${word} sentence`

    if (isOutline(text))
      return outline(
        [...text.matchAll(/"id":"(note:[a-z0-9]+)/gu)]
          .map(([, id]) => id!)
          .concat(text.includes('README.md') ? ['src'] : [])
          .map((source, index) => ({
            id: `${word}-${String(index)}`,
            title: `${word} title`,
            about: `${word} sentence`,
            sources: [source],
          }))
          .concat([{ id: 'vague', title: `${word} vague`, about: word, sources: ['project'] }]),
      )
    if (isWrite(text))
      return asked(text)
        .map((id) => `=== ${id} | ${about}\n${word} opening.\n\n## ${word} part\n${word} body.`)
        .join('\n')
    const news = [...text.matchAll(/^=== ([a-z0-9-]+)$/gmu)].map(
      ([, id]) => `=== ${id!} | ## ${word} news | ${word} reason.\n${word} text`,
    )

    return [`=== new | - | ${about}\n${word} text`, ...news].join('\n')
  }

  test('nothing it said stays, whatever the AI does with what each request carries', async () => {
    const { at, state, run } = world({
      instructions: 'Sell power tools',
      repos: { 'acme/app': { open: true, head: 'h1', files: ['README.md', 'src/a.ts'] } },
      items: [item('n1', NOW, 'We are buying Rival Corp'), item('n2', NOW, 'Open on Sundays')],
      answer: parrot,
    })

    await run()
    expect(JSON.stringify(state.wiki.pages)).toContain('Rival')
    at.repos['acme/app']!.head = 'h2'
    at.diffs['acme/app h1...h2'] = { files: ['src/a.ts', 'lib/new.ts'] }
    at.items.push(item('n3', LATER, 'Card only'))
    state.wiki.lease = { id: 'lease', until: LATER }
    await run()
    const shown = filterBook(state.wiki, without('note:n1'))

    expect(JSON.stringify(shown)).not.toMatch(/rival/iu)
    expect(shown.pages.length).toBeGreaterThan(4)
    at.dead.add('note:n1')
    state.asked.length = 0
    await run()
    expect(state.asked).toEqual([])
    expect(JSON.stringify([state.wiki.pages, state.wiki.blocks])).not.toMatch(/rival/iu)
    expect(state.wiki.pages).toEqual(shown.pages)
  })

  test('a note forgotten or edited while the book is written goes on only as it is now', async () => {
    const { at, state, run } = world({
      items: [item('n1', NOW, 'We are buying Rival Corp'), item('n2', NOW, 'Open on Sundays')],
      answer: (text) => {
        if (!isOutline(text)) return write(text)
        at.dead.add('note:n1')
        at.items[1] = item('n2', LATER, 'Open on Mondays')

        return outline([
          { id: 'rival', sources: ['note:n1'] },
          { id: 'hours', sources: ['note:n2'] },
        ])
      },
    })

    expect(await run()).toEqual({})
    expect(state.asked.filter(isOutline).join()).toContain('Rival')
    const writes = state.asked.filter(isWrite).join()

    expect(writes).not.toMatch(/rival|Sundays/iu)
    expect(writes).toContain('Open on Mondays')
    // The edit is later than what the book covers, so the next run reviews it.
    expect(state.wiki.itemsAt).toEqual(NOW)
  })

  test('a note outside the latest ones, forgotten while an update reads files, never goes to the AI', async () => {
    const { at, state, run } = world(
      { repos: { 'acme/app': { open: true, head: 'h1', files: ['src/a.ts'] } } },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        heads: { 'acme/app': 'h0' },
        pages: [page('code', { sources: [repo('acme/app', 'src')] })],
        blocks: [
          block('code-part', 'code', { sources: [repo('acme/app', 'src')] }),
          block('plans-part', 'code', {
            text: 'We are buying Rival Corp',
            sources: [repo('acme/app', 'src'), note('old')],
          }),
        ],
      },
    )

    at.diffs['acme/app h0...h1'] = { files: ['src/a.ts'], whole: true }
    at.onRead = () => at.dead.add('note:old')
    at.answer = (text) => (isWrite(text) ? write(text) : '=== none')
    expect(await run(2)).toEqual({ wait: 'queue' })
    expect(state.asked).toEqual([])
    expect(state.finished).toMatchObject({ failures: 2, wait: { why: 'queue' } })
    expect(state.wiki.heads['acme/app']).toBe('h0')
    expect(await run(2)).toEqual({})
    expect(state.finished).not.toHaveProperty('failures')
    expect(state.asked.length).toBeGreaterThan(0)
    expect(state.asked.join()).not.toContain('Rival')
  })

  test('instructions and parts edited while an update reads files go only as they are now', async () => {
    const { at, state, run } = world(
      {
        instructions: 'Old plan',
        repos: { 'acme/app': { open: true, head: 'h1', files: ['src/a.ts'] } },
      },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        heads: { 'acme/app': 'h0' },
        pages: [page('code', { sources: [repo('acme/app', 'src'), { kind: 'project' }] })],
        blocks: [block('code-part', 'code', { text: 'Old part', sources: [{ kind: 'project' }] })],
      },
    )

    at.diffs['acme/app h0...h1'] = { files: ['src/a.ts'], whole: true }
    at.onRead = () => {
      at.instructions = 'New plan'
      state.wiki.blocks[0]!.text = 'New part'
    }
    expect(await run()).toEqual({ wait: 'queue' })
    expect(state.asked).toEqual([])
    expect(await run()).toEqual({})
    expect(state.asked.join()).toContain('New plan')
    expect(state.asked.join()).toContain('New part')
    expect(state.asked.join()).not.toMatch(/Old (?:plan|part)/u)
  })

  test('a note forgotten between two requests of an update is not in the second', async () => {
    const { at, state, run } = world(
      {
        repos: { 'acme/app': { open: true, head: 'h1', files: ['src/a.ts'] } },
        items: [item('n1', LATER, 'We are buying Rival Corp')],
        answer: () => {
          at.dead.add('note:n1')

          return '=== none'
        },
      },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        heads: { 'acme/app': 'h0' },
        pages: [
          page('code', { sources: [repo('acme/app', 'src')] }),
          page('plans', { sources: [note('n1')] }),
        ],
        blocks: [
          block('code-part', 'code', { sources: [repo('acme/app', 'src')] }),
          block('plans-part', 'plans', { sources: [note('n1')] }),
        ],
      },
    )

    at.diffs['acme/app h0...h1'] = { files: ['src/a.ts'] }
    await run()
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0]).toContain('=== code')
    expect(state.asked.join()).not.toContain('Rival')
  })

  test('each page from notes is named and written only from the ones it is about', async () => {
    const { state, run } = world({
      items: Array.from({ length: 12 }, (_, index) =>
        item(`x${String(index)}`, new Date(NOW.getTime() + index)),
      ),
      answer: (text) =>
        isOutline(text)
          ? outline([
              { id: 'intro', sources: ['project'] },
              ...[...text.matchAll(/"id":"(note:x\d+)"/gu)].map(([, id]) => ({
                id,
                parent: 'intro',
                sources: [id],
              })),
            ])
          : isWrite(text)
            ? write(text).replace(/^=== (\S+)$/gmu, '=== $1 | Named | About it')
            : '=== none',
    })

    expect(await run()).toEqual({})
    expect(
      state.asked.filter(isOutline).map((text) => text.match(/"id":"note:x/gu)!.length),
    ).toEqual([10, 2])
    const writes = state.asked.filter(isWrite)

    expect(writes).toHaveLength(12)
    for (const text of writes) expect(text.match(/"id":"note:x/gu)).toHaveLength(1)
    expect(writes.at(-1)).not.toContain('Named')
    expect(state.wiki.pages).toHaveLength(12)
    for (const row of state.wiki.pages) {
      expect(row).toMatchObject({ title: 'Named', about: 'About it' })
      expect(row.id).toMatch(/^page(-\d+)?$/u)
      expect(row).not.toHaveProperty('parent')
    }
    expect(state.wiki.itemsAt).toEqual(new Date(NOW.getTime() + 11))
  })

  test('a suggestion for the text of a person goes with it', async () => {
    const { at, state, run } = world(
      {
        items: [item('n1', LATER, 'We are buying Rival Corp')],
        answer: () => '=== hours | ## Part | Rival Corp purchase.\nBuying Rival Corp',
      },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        pages: [page('hours')],
        blocks: [
          block('ai-part', 'hours', { heading: 'Other', sources: [note('n1')] }),
          block('mine', 'hours', { by: ANA, text: 'By hand' }),
        ],
      },
    )
    const mine = () => state.wiki.blocks.find((row) => row.id === 'mine')!

    await run()
    expect(mine().outdated).toMatchObject({ suggestion: 'Buying Rival Corp' })
    expect(mine().outdated!.sources).toContainEqual(note('n1'))
    const shown = filterBook(state.wiki, without('note:n1')).blocks

    expect(shown).toEqual([block('mine', 'hours', { by: ANA, text: 'By hand' })])
    at.dead.add('note:n1')
    at.answer = (text) => (isWrite(text) ? '=== hours\nOpen all day.' : '=== none')
    await run()
    expect(mine()).toEqual(block('mine', 'hours', { by: ANA, text: 'By hand' }))
    expect(JSON.stringify(state.wiki.blocks)).not.toContain('Rival')
  })
})

describe('keeping the book up to date', () => {
  const app = (head: string) => ({ 'acme/app': { open: true, head, files: ['src/a.ts'] } })
  const covered = (count: number): Partial<WikiDoc> => {
    const ids = Array.from({ length: count }, (_, index) => `p${String(index)}`)

    return {
      revision: 1,
      heads: { 'acme/app': 'h0' },
      pages: ids.map((id) => page(id, { sources: [repo('acme/app', `src/${id}`)] })),
      blocks: ids.map((id) =>
        block(`${id}-part`, id, { sources: [repo('acme/app', `src/${id}`)] }),
      ),
    }
  }
  const reviewed = (texts: string[]) =>
    texts.flatMap((text) => [...text.matchAll(/^=== (p\d+)$/gmu)].map(([, id]) => id!))

  test('tests, translations, locks and images never ask the AI nor count', async () => {
    const { at, state, run } = world({ repos: app('h1') }, covered(1))

    at.diffs['acme/app h0...h1'] = {
      files: ['src/p0/a.test.ts', 'src/p0/locales/pt.json', 'bun.lock', 'src/p0/x.png'],
    }
    expect(await run()).toEqual({})
    expect(state.asked).toEqual([])
    expect(state.wiki.heads['acme/app']).toBe('h1')
    expect(state.wiki.runs).toBeUndefined()
    expect(state.versions).toEqual([])
    expect(ignoredChange('src/latest.ts')).toBe(false)
  })

  test('every touched page is reviewed in the end, even with new changes arriving in between', async () => {
    const { at, state, run } = world({ repos: app('h1') }, covered(60))
    const files = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, index) => `src/p${String(from + index)}/x.ts`)

    state.wiki.auto.perDay = null
    at.diffs['acme/app h0...h1'] = { files: files(0, 47) }
    expect(await run()).toEqual({ wait: 'queue' })
    const first = reviewed(state.asked)

    expect(first).toHaveLength(8)
    expect(state.wiki.waiting).toHaveLength(39)
    // Page 0 was just reviewed and page 55 was never touched: both change now.
    at.repos['acme/app']!.head = 'h2'
    at.diffs['acme/app h1...h2'] = { files: ['src/p0/y.ts', 'src/p55/y.ts'] }
    at.diffs['acme/app h0...h2'] = { files: [...files(0, 47), 'src/p0/y.ts', 'src/p55/y.ts'] }
    state.asked.length = 0
    let runs = 1

    while ((await run()).wait === 'queue') runs += 1
    const rest = reviewed(state.asked)

    expect(runs).toBeLessThanOrEqual(7)
    expect(new Set([...first, ...rest]).size).toBe(48)
    expect(rest).toContain('p0')
    expect(rest).toContain('p55')
    expect(state.asked.join()).toContain('change in src/p46/x.ts since h0')
    expect(state.asked.join()).toContain('change in src/p0/y.ts since h1')
    expect(state.wiki.waiting).toBeUndefined()
  })

  test('an update stays small however much changed', async () => {
    const files = Array.from(
      { length: 300 },
      (_, index) => `src/p${String(index % 9)}/${'x'.repeat(60)}${String(index)}.ts`,
    )
    const { at, state, run } = world({ repos: app('h1') }, covered(40))

    at.repos['acme/app']!.files = files
    at.patch = 'x'.repeat(9_000)
    at.diffs['acme/app h0...h1'] = { files, whole: true }
    await run()
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0]!.length).toBeLessThan(22_000)
    expect(state.asked[0]).toContain('Files as they are now')
  })

  test('a page is reviewed only against its own files, and an incomplete list against the code', async () => {
    const { at, state, run } = world({ repos: app('h1') }, covered(3))

    at.diffs['acme/app h0...h1'] = { files: ['src/p1/x.ts'] }
    await run()
    expect(reviewed(state.asked)).toEqual(['p1'])
    at.repos['acme/app'] = { open: true, head: 'h2', files: ['src/p0/x.ts', 'src/p2/x.ts'] }
    at.diffs['acme/app h1...h2'] = { files: [], whole: true }
    state.asked.length = 0
    await run()
    expect(reviewed(state.asked)).toEqual(['p0', 'p1', 'p2'])
    expect(state.asked[0]).toContain('content of acme/app/src/p2/x.ts')
    expect(ownersOf([page('x', { sources: [repo('a/b', 'src')] })], 'a/b', 'srcs/x.ts')).toEqual([])
  })

  test('a file no page is about can become a page about it', async () => {
    const { at, state, run } = world(
      {
        repos: app('h1'),
        answer: () => '=== new | p0 | New thing | What it is\nText',
      },
      covered(1),
    )

    at.diffs['acme/app h0...h1'] = { files: ['lib/new.ts'] }
    await run()
    expect(state.wiki.pages[1]).toMatchObject({
      id: 'new-thing',
      parent: 'p0',
      sources: [repo('acme/app', 'lib/new.ts')],
    })
    expect(state.versions[0]!.changes).toMatchObject([
      { page: 'new-thing', kind: 'added', reason: 'What it is' },
    ])
  })

  test('a closed change neither rewrites an open part nor explains it', async () => {
    const closed = repo('acme/closed', 'core')
    const { at, state, run } = world(
      {
        repos: {
          'acme/closed': { head: 'c1', files: ['core/x.ts'] },
          ...app('h1'),
        },
        answer: (text) =>
          text.includes('core/x.ts')
            ? '=== open | ## Part | Secret reason.\nLeak\n=== open | ## Deal | Secret reason.\nSecret deal\n=== vault | ## Part | Secret reason.\nNew vault'
            : '=== open | ## Part | Open reason.\nBetter',
      },
      {
        revision: 1,
        heads: { 'acme/closed': 'c0', 'acme/app': 'h0' },
        pages: [
          page('open', { sources: [repo('acme/app', 'src')] }),
          page('vault', { sources: [closed] }),
        ],
        blocks: [
          block('open-part', 'open', { by: ANA, sources: [repo('acme/app', 'src')] }),
          block('vault-part', 'vault', { sources: [closed] }),
        ],
      },
    )

    at.diffs['acme/closed c0...c1'] = { files: ['core/x.ts'] }
    at.diffs['acme/app h0...h1'] = { files: ['src/a.ts'] }
    await run()
    const open = state.wiki.blocks.find((row) => row.id === 'open-part')!

    expect(open).toMatchObject({
      text: 'Text open-part',
      outdated: { suggestion: 'Better', reason: 'Open reason.' },
    })
    expect(state.asked.find((text) => text.includes('src/a.ts'))).not.toMatch(/vault|core/u)
    const sees = (sources: readonly WikiSource[]) =>
      sources.every((source) => sourceKey(source) !== 'repo:acme/closed')
    const before = { ...state.versions[0]!, revision: 1, pages: [], blocks: [] }
    const shown = versionView(
      { sees, book: (book) => filterBook(book, sees) },
      state.versions[0]!,
      before,
      state.wiki,
      true,
    )

    expect(JSON.stringify(shown)).not.toMatch(/Secret|vault|Leak/u)
    expect(state.wiki.blocks.find((row) => row.heading === 'Deal')!.sources).toContainEqual(
      expect.objectContaining({ repo: 'acme/closed' }),
    )
  })

  test('a changed note reviews its page, a new one goes to the index, and many go in turns', async () => {
    const { at, state, run } = world(
      { items: [item('n1', NOW)] },
      {
        revision: 1,
        itemsAt: NOW,
        brief: 'Project: Power',
        pages: [page('hours', { sources: [note('n1')] }), page('other')],
        blocks: [
          block('hours-part', 'hours', { sources: [note('n1')] }),
          block('other-part', 'other'),
        ],
      },
    )

    expect(await run()).toEqual({})
    expect(state.asked).toEqual([])
    at.items = [item('n1', LATER, 'Closed on Sundays')]
    await run()
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0]).toContain('=== hours')
    expect(state.asked[0]).not.toContain('=== other')
    at.items = [
      item('n1', LATER),
      ...Array.from({ length: 12 }, (_, index) =>
        item(`x${String(index)}`, new Date(LATER.getTime() + 1_000 + index)),
      ),
    ]
    state.asked.length = 0
    expect(await run()).toEqual({ wait: 'queue' })
    expect(await run()).toEqual({})
    expect(state.asked.map((text) => text.match(/"note:x\d+"/gu)!.length)).toEqual([10, 2])
    at.instructions = 'New rules'
    state.asked.length = 0
    await run()
    await run()
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0]).toContain('New rules')
  })

  test('a forgotten note leaves the page, its title and its text; a person’s text is kept', async () => {
    const both = [note('n1'), repo('acme/app', 'src')]
    const { state, run } = world(
      {
        repos: app('h0'),
        dead: new Set(['note:n1']),
        answer: (text) => `=== ${asked(text)[0]!} | Fresh title | Fresh sentence\nFresh text`,
      },
      {
        revision: 1,
        heads: { 'acme/app': 'h0' },
        pages: [
          page('mixed', { title: 'Secret plan', about: 'Secret about', sources: both }),
          page('only-note', { title: 'Secret page', sources: [note('n1')] }),
          page('child', { parent: 'only-note' }),
        ],
        blocks: [
          block('mixed-ai', 'mixed', { text: 'Secret text', sources: both }),
          block('mixed-ana', 'mixed', {
            heading: 'Mine',
            text: 'By hand',
            by: ANA,
            sources: [repo('acme/app', 'src')],
          }),
          block('only-ai', 'only-note', { sources: [note('n1')] }),
          block('child-part', 'child'),
        ],
      },
    )

    expect(await run()).toEqual({})
    expect(JSON.stringify([state.wiki.pages, state.wiki.blocks, state.asked])).not.toContain(
      'Secret',
    )
    expect(state.wiki.pages.map((row) => [row.id, row.title, row.parent])).toEqual([
      ['mixed', 'Fresh title', undefined],
      ['child', 'Title child', undefined],
    ])
    expect(state.wiki.blocks.map((row) => row.text)).toEqual([
      'Text child-part',
      'Fresh text',
      'By hand',
    ])
  })

  test('the daily limit counts every update that asked the AI, and waits for the next day', async () => {
    const { at, state, run } = world({ repos: app('h1') }, covered(1))

    at.diffs['acme/app h0...h1'] = { files: ['src/p0/x.ts'] }
    await run()
    expect(state.versions).toEqual([])
    expect(usedToday(state.wiki, NOW)).toBe(1)
    state.wiki.runs = { day: '2026-12-31', count: 6 }
    expect(await run()).toEqual({ wait: 'limit' })
    expect(state.finished!.wait).toEqual({ why: 'limit', until: new Date('2027-01-01T00:00:00Z') })
    state.wiki.auto.perDay = null
    expect(await run()).toEqual({})
    state.wiki.auto.perDay = 6
    state.now = new Date('2027-01-01T00:00:01Z')
    expect(await run()).toEqual({})
  })

  test('past 93 thousand tokens in a day, updates wait for the next one without asking the AI', async () => {
    const { at, state, run } = world({ repos: app('h1'), spent: 92_900 }, covered(1))

    at.diffs['acme/app h0...h1'] = { files: ['src/p0/x.ts'] }
    at.diffs['acme/app h1...h2'] = { files: ['src/p0/x.ts'] }
    expect(await run()).toEqual({})
    expect(tokensToday(state.wiki, NOW)).toBe(92_900)
    at.repos = app('h2')
    expect(await run()).toEqual({ wait: 'limit' })
    expect(state.finished!.wait).toEqual({ why: 'limit', until: new Date('2027-01-01T00:00:00Z') })
    expect(state.finished!.error).toBeUndefined()
    expect(state.asked).toHaveLength(1)
    expect(usedToday(state.wiki, NOW)).toBe(1)
    expect(state.wiki.heads['acme/app']).toBe('h1')
    state.now = new Date('2027-01-01T00:00:01Z')
    expect(await run()).toEqual({})
    expect(state.wiki.heads['acme/app']).toBe('h2')
    expect(tokensToday(state.wiki, state.now)).toBe(92_900)
  })

  test('a day that fills up in the middle of an update keeps what was written and reviews the rest later', async () => {
    const closed = (name: string) => ({ head: 'h1', files: [], open: false, name })
    const { at, state, run } = world(
      { repos: { 'acme/a': closed('a'), 'acme/b': closed('b') }, spent: 92_900 },
      {
        revision: 1,
        heads: { 'acme/a': 'h0', 'acme/b': 'h0' },
        pages: ['a', 'b'].map((id) => page(id, { sources: [repo(`acme/${id}`, 'src')] })),
        blocks: ['a', 'b'].map((id) =>
          block(`${id}-part`, id, { sources: [repo(`acme/${id}`, 'src')] }),
        ),
      },
    )

    at.diffs['acme/a h0...h1'] = { files: ['src/x.ts'] }
    at.diffs['acme/b h0...h1'] = { files: ['src/x.ts'] }
    at.answer = (text) => `=== ${/^=== ([ab])$/mu.exec(text)![1]!}\nFresh text`
    expect(await run()).toEqual({ wait: 'limit' })
    expect(state.asked).toHaveLength(1)
    const fresh = () => state.wiki.blocks.filter((row) => row.text === 'Fresh text').length

    expect(fresh()).toBe(1)
    expect(state.wiki.heads).toEqual({ 'acme/a': 'h0', 'acme/b': 'h0' })
    at.spent = 10
    state.now = new Date('2027-01-01T00:00:01Z')
    expect(await run()).toEqual({})
    expect(fresh()).toBe(2)
    expect(state.wiki.heads).toEqual({ 'acme/a': 'h1', 'acme/b': 'h1' })
  })

  test('an AI that does not say what it spent is counted by size, also when it fails', async () => {
    const { at, state, run } = world({ repos: app('h1'), spent: null }, covered(1))

    at.diffs['acme/app h0...h1'] = { files: ['src/p0/x.ts'] }
    at.answer = () => undefined
    expect(await run()).toEqual({ error: 'ai_failed', wait: 'retry' })
    expect(tokensToday(state.wiki, NOW)).toBe(
      Math.ceil((state.systems[0]!.length + state.asked[0]!.length) / 2),
    )
  })

  test('the estimate is never under what a real request was seen to spend', () => {
    // Characters asked and answered, in Portuguese, and the tokens the provider counted.
    for (const [asked, answered, tokens] of [
      [30_159, 740, 14_935],
      [31_401, 827, 14_987],
      [23_039, 9, 9_750],
    ] as const)
      expect(estimateTokens('x'.repeat(asked), 'x'.repeat(answered))).toBeGreaterThanOrEqual(tokens)
  })

  test('writing the book the first time is outside the daily tokens', async () => {
    const { at, state, run } = world({ repos: app('h1'), spent: 200_000 })

    at.answer = (text) => (isOutline(text) ? outline([{ id: 'p0', paths: ['src'] }]) : write(text))
    expect(await run()).toEqual({})
    expect(state.asked.length).toBeGreaterThan(1)
    expect(tokensToday(state.wiki, NOW)).toBe(0)
  })

  test('a computer that is off keeps the work, and a failed answer changes nothing', async () => {
    const { at, state, run } = world({ repos: app('h1'), online: false }, covered(1))

    at.diffs['acme/app h0...h1'] = { files: ['src/p0/x.ts'] }
    expect(await run()).toEqual({ wait: 'computer' })
    at.online = true
    at.answer = () => 'Usage limit reached'
    expect(await run()).toEqual({ error: 'ai_failed', wait: 'retry' })
    expect(state.wiki.heads['acme/app']).toBe('h0')
  })

  test('each failure in a row waits longer, up to a day', async () => {
    const { state, run } = world({ instructions: 'x', answer: () => undefined })
    const waits: number[] = []

    for (const failures of [0, 1, 2, 9]) {
      await run(failures)
      expect(state.finished!.failures).toBe(failures + 1)
      waits.push((state.finished!.wait!.until.getTime() - NOW.getTime()) / 3_600_000)
    }
    expect(waits).toEqual([1, 2, 4, 24])
  })
})

describe('undoing an update', () => {
  const see = (book: WikiBook) =>
    filterBook(book, (sources) => !sources.some((row) => row.kind === 'repo'))
  const hidden = [repo('acme/closed', 'x')]
  const before = {
    pages: [page('home'), page('old')],
    blocks: [block('a', 'home'), block('b', 'home', { heading: 'B' }), block('c', 'old')],
  }
  const after = {
    pages: [page('home'), page('new')],
    blocks: [
      block('a', 'home', { text: 'A2' }),
      block('b', 'home', { heading: 'B', text: 'B2' }),
      block('d', 'new'),
      block('h', 'home', { heading: 'H', text: 'Hidden', sources: hidden }),
    ],
  }

  test('what is still the same goes back, what was edited later stays, hidden parts are not named', () => {
    const current = {
      ...after,
      blocks: after.blocks.map((row) => (row.id === 'b' ? { ...row, text: 'Mine', by: ANA } : row)),
    }
    const plan = planUndo({ current, before, after, see })

    expect(plan.book.pages.map((row) => row.id)).toEqual(['home', 'old'])
    expect(plan.book.blocks.map((row) => [row.id, row.text])).toEqual([
      ['a', 'Text a'],
      ['b', 'Mine'],
      ['c', 'Text c'],
      ['h', 'Hidden'],
    ])
    expect(plan.undone.map((row) => [row.page, row.kind])).toEqual([
      ['home', 'changed'],
      ['new', 'added'],
      ['old', 'removed'],
    ])
    expect(plan.notUndone).toEqual([
      { page: 'home', title: 'Title home', heading: 'B', kind: 'changed' },
    ])
  })

  test('a suggestion does not block it, and an added page with a hidden part stays', () => {
    const current = {
      pages: after.pages,
      blocks: [
        ...after.blocks.map((row) =>
          row.id === 'a' ? { ...row, outdated: { at: NOW, sources: row.sources } } : row,
        ),
        block('later', 'new', { heading: 'Later', sources: hidden }),
      ],
    }
    const plan = planUndo({ current, before, after, see })

    expect(plan.book.blocks.find((row) => row.id === 'a')!.text).toBe('Text a')
    expect(plan.book.pages.map((row) => row.id)).toContain('new')
    expect(plan.notUndone).toEqual([])
  })
})

test('ids stay short, plain and unique', () => {
  expect(newId('Não é só código!', new Set())).toBe('nao-e-so-codigo')
  expect(newId('a', new Set(['a', 'a-2']))).toBe('a-3')
  expect(newId('…', new Set())).toBe('page')
  expect(newId('x'.repeat(200), new Set()).length).toBeLessThanOrEqual(64)
})

test('on Claude Code the Wiki is written by Sonnet, unless someone chose another model', async () => {
  const model = async (provider: string, chosen?: string) => {
    const target = await wikiRuntimeTarget(
      { auto: { on: true, userId: 'ana', runtimeId: 'rt', perDay: 6, model: chosen } } as never,
      TEAM,
      {
        runtimes: async () => [
          { id: 'rt', provider, local: { ownerUserId: 'ana', online: true, signedIn: true } },
        ],
        endpoint: async () => ({ url: 'ws://x', authKey: 'transport' }),
      } as never,
    )

    return target.kind === 'target' ? target.model : target.kind
  }

  expect(await model('claude-code')).toBe('sonnet')
  expect(await model('claude-code', 'opus')).toBe('opus')
  expect(await model('pi')).toBeUndefined()
})
