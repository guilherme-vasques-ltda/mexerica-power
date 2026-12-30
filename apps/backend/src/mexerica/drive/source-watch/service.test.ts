import { expect, test } from 'bun:test'

import { answered, BOT, MAKER, researchDeps } from '@/mexerica/research/test-doubles'

import { approveWatch, checkWatch, createWatch, showWatch } from './service'

import type { DocumentRow } from '../storage'
import type { SourceWatch, SourceWatchStore } from './store'
import type { ClientSession } from 'mongodb'

const original = 'O prazo de troca é de 30 dias.'
const changed = 'O prazo de troca é de 15 dias.'
const budget = 'O orçamento vale por 30 dias.'
const url = 'https://shop.example.test/trocas'
const guide = 'guide'
const quote = 'budget'
const owner = { userId: MAKER, teamId: BOT.teamId }
const render = (text: string) => answered({ results: [{ url, text }] })

function row(id: string, title: string): DocumentRow {
  return {
    _id: id,
    teamId: owner.teamId,
    ownerId: owner.userId,
    scope: 'personal',
    head: {
      version: 1,
      title,
      folder: '',
      template: false,
      fileId: `${id}-1`,
      createdAt: '',
      author: MAKER,
    },
    history: [],
    comments: [],
    grants: [],
    archived: false,
    sequence: 1,
  }
}

function inMemory(): SourceWatchStore {
  let watch: SourceWatch | undefined

  return {
    get: (_owner, id) => Promise.resolve(watch?._id === id ? structuredClone(watch) : null),
    list: () => Promise.resolve(watch ? [structuredClone(watch)] : []),
    create: (next) => {
      if (watch) return Promise.resolve(false)
      watch = structuredClone(next)

      return Promise.resolve(true)
    },
    claim: (state, pending) => {
      if (!watch || watch.revision !== state.revision || watch.pending)
        return Promise.resolve(false)
      watch.pending = pending

      return Promise.resolve(true)
    },
    complete: (stored, id, state) => {
      if (watch?.revision === stored.revision && watch.pending?.id === id) {
        watch = { ...watch, ...state, pending: undefined, revision: crypto.randomUUID() }
      }

      return Promise.resolve()
    },
    reserveApproval: (stored) => {
      if (!watch || watch.revision !== stored.revision) return Promise.resolve(false)
      watch.revision = crypto.randomUUID()

      return Promise.resolve(true)
    },
    stop: () => {
      watch = undefined

      return Promise.resolve()
    },
  }
}

async function fixture() {
  const base = researchDeps()

  await base.choices.setActive(MAKER, 'exa')
  await base.choices.allowBot(MAKER, 'exa', BOT.sessionId, true)
  base.state.answer = () => render(original)
  const docs = new Map([
    [guide, row(guide, 'Guia')],
    [quote, row(quote, 'Orçamento')],
  ])
  const bodies = new Map([
    [guide, original],
    [quote, budget],
  ])
  const prior = new Map<string, string[]>()
  const store = inMemory()
  const deps = {
    research: base.deps,
    store,
    docs: {
      capture: (_owner: typeof owner, _botId: string, ids: string[]) => {
        const captured = ids.map((id) => docs.get(id))

        return Promise.resolve(
          captured.every(Boolean) ? structuredClone(captured as DocumentRow[]) : null,
        )
      },
      read: (doc: DocumentRow) => {
        const body = bodies.get(doc._id)

        return body ? Promise.resolve(body) : Promise.reject(new Error('Computer off'))
      },
      save: async (
        doc: DocumentRow,
        next: string,
        reserve: (session: ClientSession) => Promise<void>,
      ) => {
        await reserve({} as ClientSession)
        const before = bodies.get(doc._id) ?? ''

        prior.set(doc._id, [...(prior.get(doc._id) ?? []), before])
        bodies.set(doc._id, next)
        doc.sequence++
        doc.head.version++
        docs.set(doc._id, doc)

        return doc.head.version
      },
    },
  }
  const input = {
    botId: BOT.sessionId,
    documentIds: [guide, quote],
    url,
    statement: original,
    service: 'exa' as const,
  }

  return { ...base, deps, input, docs, bodies, prior }
}

test('the changed public value suggests one edit to the right guide and follows its new location', async () => {
  const { deps, input, state, calls, docs, bodies, prior } = await fixture()
  const baseline = await createWatch(deps, owner, input)
  const duplicate = await createWatch(deps, owner, { ...input, documentIds: [quote, guide] })

  expect(duplicate.id).toBe(baseline.id)
  expect(baseline.proposals).toEqual([])
  expect(calls).toHaveLength(1)
  state.answer = () => render(`${changed}\n${budget}`)

  await Promise.all([
    checkWatch(deps, owner, baseline.id, baseline.revision),
    checkWatch(deps, owner, baseline.id, baseline.revision),
  ])
  const next = await showWatch(deps, owner, baseline.id)

  expect(calls).toHaveLength(2)
  expect(next).toMatchObject({
    evidence: { excerpt: changed },
    proposals: [{ documentId: guide, original, replacement: changed, version: 1, offset: 0 }],
  })
  const same = await checkWatch(deps, owner, next.id, next.revision)

  expect(same.proposals).toHaveLength(1)
  expect(JSON.parse(calls[2]!.body!)).toMatchObject({ urls: [url], maxAgeHours: 0 })
  expect(
    calls.every((call) => !call.body?.includes(original) && !call.body?.includes(budget)),
  ).toBe(true)
  const guideRow = docs.get(guide)!

  guideRow.sequence += 1
  guideRow.head.version += 1
  bodies.set(guide, `# Política\n\n${original}`)
  await expect(
    approveWatch(deps, owner, next.id, {
      documentId: guide,
      version: 1,
      sequence: 1,
      revision: same.revision,
    }),
  ).rejects.toThrow()
  const relocated = await showWatch(deps, owner, next.id)

  expect(relocated.proposals).toMatchObject([{ documentId: guide, version: 2, offset: 12 }])
  const [proposal] = relocated.proposals
  const approval = { ...proposal!, revision: relocated.revision }

  expect(bodies.get(guide)).toContain(original)
  expect(await approveWatch(deps, owner, next.id, approval)).toEqual({ version: 3 })
  await expect(approveWatch(deps, owner, next.id, approval)).rejects.toThrow()
  expect(bodies.get(guide)).toContain(changed)
  expect(prior.get(guide)).toEqual([`# Política\n\n${original}`])
  expect(bodies.get(quote)).toBe(budget)
  expect((await showWatch(deps, owner, next.id)).proposals).toEqual([])
})

test('an unavailable or interrogative source leaves the prior observation and creates no alert', async () => {
  const { deps, input, state } = await fixture()
  let watch = await createWatch(deps, owner, input)

  for (const response of [answered({}, 503), render('O prazo de troca é de 15 dias? Não.')]) {
    state.answer = () => response
    watch = await checkWatch(deps, owner, watch.id, watch.revision)

    expect(watch).toMatchObject({ status: 'unavailable', proposals: [] })
  }
  state.answer = () => render(changed)
  watch = await checkWatch(deps, owner, watch.id, watch.revision)
  expect(watch.proposals).toMatchObject([{ replacement: changed }])
})

test('access loss before admission and a version change during the read cannot produce a notice', async () => {
  const { deps, input, calls, state, docs, bodies, choices } = await fixture()
  const watch = await createWatch(deps, owner, input)

  bodies.delete(quote)
  expect(await checkWatch(deps, owner, watch.id, watch.revision)).toMatchObject({
    status: 'unavailable',
  })
  expect(calls).toHaveLength(1)
  bodies.set(quote, budget)
  state.answer = () => {
    docs.get(guide)!.sequence++

    return render(changed)
  }
  const late = await checkWatch(deps, owner, watch.id, watch.revision)

  expect(late).toMatchObject({ status: 'unavailable', proposals: [] })
  await choices.allowBot(MAKER, 'exa', BOT.sessionId, false)
  expect(await checkWatch(deps, owner, watch.id, late.revision)).toMatchObject({
    status: 'blocked',
  })
  expect(calls).toHaveLength(2)
  await deps.store.stop(owner, watch.id)
  await expect(showWatch(deps, owner, watch.id)).rejects.toThrow()
})
