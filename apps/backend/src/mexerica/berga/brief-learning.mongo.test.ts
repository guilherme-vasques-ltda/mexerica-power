import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { personalCredentials } from '@/models'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { bergaBrief, updateBergaBrief } from './brief'
import { taskSetKey } from './brief-content'
import { MAX_RULES } from './brief-learning'
import { noteBergaComposioEvent } from './brief-signals'
import { briefPreferences, briefSignals, setupBriefIndexes } from './brief-store'

import type { BriefDeps } from './brief-types'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ComposioTriggerEvent } from '@/lib/composio-triggers'
import type { PersonalCredential } from '@/models/personal-credentials'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
// 14:00 in São Paulo, outside the default quiet hours. In the future, so the TTL monitor of a real
// MongoDB never removes a card in the middle of a test.
const t0 = new Date('2099-12-11T17:00:00Z')
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000)
const nextDay = 24 * 60
const noTasks = { waiting: 0, blocked: 0, failed: 0, ready: 0, done: 0, changeKey: taskSetKey([]) }
const language = 'pt-BR'
const deps: Partial<BriefDeps> = {
  gitResource: () => Promise.resolve(null),
  tasks: () => Promise.resolve(noTasks),
}

type Scope = { teamId: string; userId: string }

async function person(): Promise<Scope> {
  const scope = { teamId: team, userId: new ObjectId().toHexString() }

  await updateBergaBrief(
    scope,
    { preferences: { email: true, calendar: true } },
    { language, now: t0, deps },
  )

  return scope
}

async function triggerFor(
  scope: Scope,
  name: string,
  event: ComposioTriggerEvent = 'gmail.new_message',
  config: Record<string, number | string> = { query: `label:${name}` },
): Promise<AgentTrigger> {
  const credential = new ObjectId()
  const account = `ca_${scope.userId}`

  await personalCredentials().insertOne({
    _id: credential,
    ...scope,
    composioAccountId: account,
  } as unknown as PersonalCredential)
  const trigger: AgentTrigger = {
    _id: new ObjectId(),
    ...scope,
    name,
    triggerType: 'composio',
    composio: {
      event,
      credentialId: String(credential),
      connectedAccountId: account,
      config,
      triggerInstanceId: `ti_${new ObjectId().toHexString()}`,
    },
    messageTemplate: '',
    enabled: true,
    createdAt: t0,
    updatedAt: t0,
  }

  await agentTriggers().insertOne(trigger)

  return trigger
}

let messages = 0
const mail = (trigger: AgentTrigger, minutes: number) =>
  noteBergaComposioEvent(
    trigger,
    { event: 'gmail.new_message', message_id: `m${String(++messages)}` },
    at(minutes),
  )
const read = (scope: Scope, minutes: number) =>
  bergaBrief(scope, { language, now: at(minutes), deps })
const change = (scope: Scope, body: unknown, minutes: number) =>
  updateBergaBrief(scope, body, { language, now: at(minutes), deps })
const card = async (scope: Scope, minutes: number, title: string) =>
  (await read(scope, minutes)).items.find((item) => item.title.includes(title))

/** One new message, answered as soon as it shows. */
async function answerNext(scope: Scope, trigger: AgentTrigger, answer: string, minutes: number) {
  await mail(trigger, minutes)
  const item = await card(scope, minutes, trigger.name)

  return change(scope, { answer: { id: item!.id, answer } }, minutes)
}

describe.skipIf(!mongoEnabled)('what the BERGA brief learned, in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
    await setupBriefIndexes()
  })

  afterAll(async () => {
    await briefSignals().deleteMany({ teamId: team })
    await briefPreferences().deleteMany({ teamId: team })
    await agentTriggers().deleteMany({ teamId: team })
    await personalCredentials().deleteMany({ teamId: team })
    await closeDb()
  })

  async function decline(scope: Scope, id: string, minutes: number) {
    const revision = (await read(scope, minutes)).items.find(
      (item) => item.id === id,
    )?.replyRevision
    const { noticeReply } = await change(
      scope,
      { noticeReply: { id, revision, text: 'Não quero.' } },
      minutes,
    )

    if (noticeReply?.status !== 'confirm') throw new Error('Expected a confirmation offer')

    return noticeReply
  }

  test('only a clear written reply to the current card changes anything, and a postponement teaches nothing', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')

    await mail(news, 1)
    const { id, replyRevision: revision } = (await card(scope, 1, news.name))!

    expect(revision).toMatch(/^[\da-f]{64}$/u)
    for (const text of [
      '',
      'talvez não',
      'A Ana disse: não quero',
      '“não quero”',
      'não quero?',
      'não quero agora, mas depois sim',
    ]) {
      const reply = await change(scope, { noticeReply: { id, revision, text } }, 1)

      expect(reply).toMatchObject({
        learned: [],
        noticeReply: { status: 'unclear' },
      })
      expect(reply.items.some((item) => item.id === id)).toBe(true)
    }
    const postponed = await change(
      scope,
      { noticeReply: { id, revision, text: 'Esta semana não.' } },
      1,
    )

    expect(postponed).toMatchObject({
      learned: [],
      noticeReply: { status: 'postponed' },
    })
    expect(postponed.items.some((item) => item.id === id)).toBe(false)
    await mail(news, 2)
    const next = (await card(scope, 2, news.name))!

    expect(next.id).not.toBe(id)
    expect(
      await change(
        scope,
        { noticeReply: { id: next.id, revision: next.replyRevision, text: 'Agora não' } },
        2,
      ),
    ).toMatchObject({
      learned: [],
      noticeReply: { status: 'postponed' },
    })
    expect(await card(scope, 2, news.name)).toBeUndefined()
    expect((await briefPreferences().findOne(scope))?.learning).toBeUndefined()
  })

  test('explicit confirmation applies once, only to its owner and subject, and its rule can be undone', async () => {
    const [scope, other] = await Promise.all([person(), person()])
    const news = await triggerFor(scope, 'Boletins')
    const bills = await triggerFor(scope, 'Faturas')

    await mail(news, 1)
    await mail(bills, 1)
    const id = (await card(scope, 1, news.name))!.id
    const billsId = (await card(scope, 1, bills.name))!.id
    const proposal = await decline(scope, id, 1)
    const confirm = { confirmNoticeReply: { id, token: proposal.token, accept: true } }

    expect(proposal.subject).toEqual({ kind: 'mail', name: news.name })
    expect((await read(scope, 1)).learned).toEqual([])
    expect((await read(scope, 1)).noticeReply).toBeUndefined()
    await expect(change(other, confirm, 2)).rejects.toThrow('not found')
    await expect(
      change(scope, { confirmNoticeReply: { ...confirm.confirmNoticeReply, id: billsId } }, 2),
    ).rejects.toThrow('not found')
    const attempts = await Promise.allSettled([
      change(scope, confirm, 2),
      change(scope, confirm, 2),
    ])

    expect(attempts.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1)
    await mail(news, 3)
    const after = await read(scope, 3)

    expect(after.learned).toMatchObject([
      { name: news.name, answer: 'never', confirmed: true, silenced: 1 },
    ])
    expect(after.items.filter(({ kind }) => kind === 'mail').map((item) => item.id)).toEqual([
      billsId,
    ])
    expect((await change(scope, { undoRule: after.learned[0]!.id }, 3)).learned).toEqual([])
    expect(await card(scope, 3, news.name)).toBeDefined()
    await expect(change(scope, confirm, 3)).rejects.toThrow('not found')
  })

  test('cancel, expiry, a different source conversation, and a changed subject invalidate the offer', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')

    await mail(news, 1)
    const id = (await card(scope, 1, news.name))!.id
    const canceled = await decline(scope, id, 1)
    const confirmation = (token: string, accept = true) => ({
      confirmNoticeReply: { id, token, accept },
    })

    await change(scope, confirmation(canceled.token, false), 1)
    await expect(change(scope, confirmation(canceled.token), 1)).rejects.toThrow('not found')
    const expired = await decline(scope, id, 1)

    await expect(change(scope, confirmation(expired.token), 16)).rejects.toThrow('not found')

    const session = await decline(scope, id, 2)
    const signalId = new ObjectId(id.split('.')[1])

    await briefSignals().updateOne(
      { ...scope, _id: signalId },
      { $set: { sessionId: 'other-conversation' } },
    )
    await expect(
      updateBergaBrief(scope, confirmation(session.token), {
        language,
        now: at(2),
        deps: { ...deps, ownSessions: () => Promise.resolve(new Set(['other-conversation'])) },
      }),
    ).rejects.toThrow('not found')
    await briefSignals().updateOne({ ...scope, _id: signalId }, { $unset: { sessionId: '' } })

    const subject = await decline(scope, id, 3)
    const stale = (await card(scope, 3, news.name))!.replyRevision

    await agentTriggers().updateOne(
      { _id: news._id },
      { $set: { 'composio.config.query': 'label:Faturas' } },
    )
    await expect(change(scope, confirmation(subject.token), 3)).rejects.toThrow('not found')
    await expect(
      change(scope, { noticeReply: { id, revision: stale, text: 'Não quero' } }, 3),
    ).rejects.toThrow('not found')
    expect((await read(scope, 3)).learned).toEqual([])
  })

  test('a confirmed preference leaves imminent meetings and changes visible', async () => {
    const scope = await person()
    const soon = await triggerFor(scope, 'Agenda', 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const changed = await triggerFor(scope, 'Mudanças', 'google-calendar.event_updated', {})

    await noteBergaComposioEvent(
      soon,
      { event: 'google-calendar.event_starting_soon', event_id: 'current' },
      at(0),
    )
    const id = (await read(scope, 0)).items.find(({ kind }) => kind === 'meeting')!.id
    const { token } = await decline(scope, id, 0)
    const confirmed = await change(scope, { confirmNoticeReply: { id, token, accept: true } }, 1)

    expect(confirmed.items.some(({ kind }) => kind === 'meeting')).toBe(false)
    await noteBergaComposioEvent(
      soon,
      { event: 'google-calendar.event_starting_soon', event_id: 'another' },
      at(2),
    )
    await noteBergaComposioEvent(
      changed,
      { event: 'google-calendar.event_updated', event_id: 'another' },
      at(12),
    )
    const upcoming = (await read(scope, 12)).items

    expect(upcoming.map(({ kind }) => kind)).toEqual(['meeting', 'meeting_changed', 'source_limit'])
    expect(upcoming[0]).toMatchObject({ urgent: true })
    for (const item of upcoming) {
      expect(item.replyRevision).toBeUndefined()
      await expect(
        change(
          scope,
          { noticeReply: { id: item.id, revision: 'a'.repeat(64), text: 'Não quero' } },
          12,
        ),
      ).rejects.toThrow('not found')
    }
  })

  test('two “never” silence that Trigger only, counted in the list, until undone', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')
    const bills = await triggerFor(scope, 'Faturas')
    const first = await answerNext(scope, news, 'never', 1)

    expect(first.learned).toEqual([])
    expect(first.items.some((item) => item.title.includes('Boletins'))).toBe(false)
    const second = await answerNext(scope, news, 'never', 2)

    expect(second.ruleCreated).toBe(second.learned[0]!.id)
    await mail(news, 3)
    await mail(bills, 3)
    const brief = await read(scope, 4)

    expect(brief.items.filter((item) => item.kind === 'mail').map((item) => item.title)).toEqual([
      '1 e-mail novo em “Faturas”',
    ])
    expect(brief.learned).toMatchObject([
      { kind: 'mail', name: 'Boletins', answer: 'never', silenced: 1 },
    ])
    const undone = await change(scope, { undoRule: brief.learned[0]!.id }, 5)

    expect(undone.learned).toEqual([])
    expect(undone.items.some((item) => item.title.includes('Boletins'))).toBe(true)
    await expect(change(scope, { undoRule: brief.learned[0]!.id }, 5)).rejects.toThrow('not found')
  })

  test('the same card answered twice, even at once, counts once', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')

    await mail(news, 1)
    const id = (await card(scope, 1, 'Boletins'))!.id
    const same = () => change(scope, { answer: { id, answer: 'never' } }, 1)

    await Promise.all([same(), same()])
    expect((await read(scope, 1)).learned).toEqual([])
    await mail(news, 2)
    const next = (await card(scope, 2, 'Boletins'))!.id
    const again = () => change(scope, { answer: { id: next, answer: 'never' } }, 2)

    await Promise.all([again(), again()])
    expect((await read(scope, 2)).learned).toHaveLength(1)
  })

  test('“later” waits for the summary, which tells about it once', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')
    const one = await answerNext(scope, news, 'later', 1)

    expect(one.items.some((item) => item.kind === 'mail')).toBe(false)
    expect(one.later).toHaveLength(1)
    const digest = one.items.find((item) => item.kind === 'digest')

    // It comes even without Tasks to count.
    expect(digest).toMatchObject({
      title: 'Resumo do dia',
      detail: 'Guardados para o resumo: 1 e-mail novo em “Boletins”.',
    })
    const read1 = await change(scope, { openedId: digest!.id }, 2)

    expect(read1.later).toEqual([])
    // Acting again on the same summary does not settle what came after it.
    await answerNext(scope, news, 'later', 3)
    await change(scope, { openedId: digest!.id }, 4)
    expect((await read(scope, 4)).later).toHaveLength(1)
    await mail(news, nextDay)
    const tomorrow = await read(scope, nextDay)

    expect(tomorrow.learned).toMatchObject([{ answer: 'later' }])
    expect(tomorrow.items.some((item) => item.kind === 'mail')).toBe(false)
    expect(tomorrow.items.find((item) => item.kind === 'digest')?.detail).toContain('Boletins')
  })

  test('the same saved notice stays quiet across languages and wakes the summary when renamed', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')
    const first = await answerNext(scope, news, 'later', 1)

    expect(first.items.find((item) => item.kind === 'digest')).toBeDefined()
    const tomorrow = await bergaBrief(scope, { language: 'en', now: at(nextDay), deps })

    expect(tomorrow.later.map((item) => item.id)).toEqual(first.later.map((item) => item.id))
    expect(tomorrow.later[0]?.title).not.toBe(first.later[0]?.title)
    expect(tomorrow.items.find((item) => item.kind === 'digest')).toBeUndefined()
    await briefSignals().updateOne(scope, { $set: { receivedAt: at(2) } })
    expect(
      (await read(scope, nextDay)).items.find((item) => item.kind === 'digest'),
    ).toBeUndefined()
    await agentTriggers().updateOne({ _id: news._id }, { $set: { name: 'Notícias' } })
    const renamed = await read(scope, nextDay)

    expect(renamed.later.map((item) => item.id)).toEqual(tomorrow.later.map((item) => item.id))
    expect(renamed.items.find((item) => item.kind === 'digest')?.detail).toContain('Notícias')
  })

  test('acting on the summary settles only the cards it told about', async () => {
    for (const act of ['openedId', 'dismissId']) {
      const scope = await person()
      const [news, bills] = [
        await triggerFor(scope, 'Boletins'),
        await triggerFor(scope, 'Faturas'),
      ]
      const seen = await answerNext(scope, news, 'later', 1)
      const digest = seen.items.find((item) => item.kind === 'digest')!

      // It arrives, and is kept, while the first summary is still on the screen.
      await answerNext(scope, bills, 'later', 2)
      const told = seen.later.map((item) => item.id)
      const { later } = await change(scope, { [act]: digest.id, told }, 3)

      expect(later.map((item) => item.title)).toEqual(['1 e-mail novo em “Faturas”'])
      const tomorrow = await read(scope, nextDay)

      expect(tomorrow.items.find((item) => item.kind === 'digest')?.detail).toContain('Faturas')
    }
  })

  test.each(['openedId', 'dismissId'])(
    'an earlier summary with no kept notices does not hide the next summary after %s',
    async (action) => {
      const scope = await person()
      const news = await triggerFor(scope, 'Boletins')
      const today: NonNullable<Parameters<typeof bergaBrief>[1]> = {
        language,
        now: at(1),
        deps: {
          ...deps,
          tasks: async () => ({ ...noTasks, waiting: 1, changeKey: taskSetKey(['task']) }),
        },
      }
      const seen = await bergaBrief(scope, today)
      const digest = seen.items.find((item) => item.kind === 'digest')!

      expect(seen.later).toHaveLength(0)
      await mail(news, 2)
      const afternoon = { ...today, now: at(2) }
      const shown = await bergaBrief(scope, afternoon)
      const notice = shown.items.find((item) => item.kind === 'mail')!
      const updated = await updateBergaBrief(
        scope,
        {
          answer: { id: notice.id, answer: 'later' },
        },
        afternoon,
      )

      expect(updated.later).toHaveLength(1)
      const acted = await updateBergaBrief(scope, { [action]: digest.id, told: [] }, afternoon)

      expect(acted.later).toHaveLength(1)
      const tomorrow = await bergaBrief(scope, { ...today, now: at(nextDay) })

      expect(tomorrow.items.find((item) => item.kind === 'digest')?.detail).toContain('Boletins')
    },
  )

  test('“later” shows at once when the summary is off or no longer daily', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')

    await answerNext(scope, news, 'later', 1)
    await answerNext(scope, news, 'later', 2)
    await mail(news, 3)
    expect(await card(scope, 3, 'e-mails novos')).toBeUndefined()
    await change(scope, { preferences: { digest: false } }, 3)
    expect(await card(scope, 3, 'Boletins')).toBeDefined()
    await change(scope, { preferences: { digest: true } }, 3)
    await briefPreferences().updateOne(scope, {
      $set: { digestState: { lastShown: '2099-12-11', lastActed: '2099-12-11', ignored: 3 } },
    })
    expect((await read(scope, 3)).items.some((item) => item.kind === 'mail')).toBe(true)
  })

  test('“earlier” on a kept card shows it now, and two of them replace the rule', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')

    await answerNext(scope, news, 'later', 1)
    await answerNext(scope, news, 'later', 2)
    for (const minutes of [3, 4]) {
      await mail(news, minutes)
      const kept = (await read(scope, minutes)).later[0]!

      await change(scope, { answer: { id: kept.id, answer: 'earlier' } }, minutes)
      expect(await card(scope, minutes, 'Boletins')).toBeDefined()
    }
    expect((await read(scope, 5)).learned).toMatchObject([{ answer: 'earlier' }])
  })

  test('both alerts of a meeting are one notice, and focus still wins over “earlier”', async () => {
    const scope = await person()
    const soon = await triggerFor(scope, 'Agenda', 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const meeting = (event_id: string, minutes: number) =>
      noteBergaComposioEvent(
        soon,
        { event: 'google-calendar.event_starting_soon', event_id },
        at(minutes),
      )
    const answer = async (minutes: number, said: string) => {
      const item = (await read(scope, minutes)).items.find((entry) => entry.kind === 'meeting')

      return change(scope, { answer: { id: item!.id, answer: said } }, minutes)
    }

    await meeting('a', 0)
    await expect(answer(1, 'later')).rejects.toThrow('does not take')
    await answer(1, 'earlier')
    await answer(12, 'earlier')
    expect((await read(scope, 12)).learned).toEqual([])
    await meeting('b', 20)
    expect((await answer(21, 'earlier')).learned).toMatchObject([
      { kind: 'meeting', answer: 'earlier' },
    ])
    await change(scope, { preferences: { focus: true } }, 22)
    const held = (await read(scope, 32)).items.find((item) => item.kind === 'meeting')

    expect(held).toMatchObject({ urgent: false, held: true })
  })

  test('a changed meeting always shows and takes no answer', async () => {
    const scope = await person()
    const soon = await triggerFor(scope, 'Agenda', 'google-calendar.event_starting_soon', {
      minutesBeforeStart: 15,
    })
    const updated = await triggerFor(scope, 'Mudanças', 'google-calendar.event_updated', {})

    for (const [index, event_id] of ['a', 'b', 'c'].entries()) {
      await noteBergaComposioEvent(
        soon,
        { event: 'google-calendar.event_starting_soon', event_id },
        at(index * 20),
      )
      const item = (await read(scope, index * 20)).items.find((entry) => entry.kind === 'meeting')

      if (item) await change(scope, { answer: { id: item.id, answer: 'never' } }, index * 20)
    }
    expect((await read(scope, 41)).learned).toMatchObject([{ answer: 'never' }])
    await noteBergaComposioEvent(
      updated,
      { event: 'google-calendar.event_updated', event_id: 'c' },
      at(42),
    )
    const changed = (await read(scope, 42)).items.find((item) => item.kind === 'meeting_changed')

    expect(changed).toBeDefined()
    expect(changed?.answers).toBeUndefined()
    await expect(
      change(scope, { answer: { id: changed!.id, answer: 'never' } }, 42),
    ).rejects.toThrow('not found')
  })

  test('a rule ends with its Trigger or its filter, and survives a rename or a pause', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')
    const rules = async () => (await read(scope, 3)).learned

    await answerNext(scope, news, 'never', 1)
    await answerNext(scope, news, 'never', 2)
    await agentTriggers().updateOne(
      { _id: news._id },
      { $set: { name: 'Notícias', enabled: false }, $inc: { configRevision: 1 } },
    )
    expect(await rules()).toMatchObject([{ name: 'Notícias' }])
    await agentTriggers().updateOne(
      { _id: news._id },
      { $set: { 'composio.config.query': 'label:Faturas' } },
    )
    expect(await rules()).toEqual([])
    await agentTriggers().updateOne(
      { _id: news._id },
      { $set: { 'composio.config.query': 'label:Boletins' } },
    )
    expect(await rules()).toHaveLength(1)
    await agentTriggers().deleteOne({ _id: news._id })
    expect(await rules()).toEqual([])
  })

  test('only the owner teaches, and a card already gone is simply not found', async () => {
    const [alice, bob] = [await person(), await person()]
    const news = await triggerFor(alice, 'Boletins')

    await mail(news, 1)
    const id = (await card(alice, 1, 'Boletins'))!.id
    const body = { answer: { id, answer: 'never' } }

    await expect(change(bob, body, 1)).rejects.toThrow('not found')
    await expect(
      change({ ...alice, teamId: new ObjectId().toHexString() }, body, 1),
    ).rejects.toThrow('not found')
    expect(await card(alice, 1, 'Boletins')).toBeDefined()
    await expect(change(alice, body, 3 * nextDay)).rejects.toThrow('not found')
    await expect(change(alice, { answer: { id: 'digest.x', answer: 'never' } }, 1)).rejects.toThrow(
      'not found',
    )
  })

  test('the rule after the limit is refused and its card stays', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Boletins')
    const others = await Promise.all(
      Array.from({ length: 2 }, (_, index) => triggerFor(scope, `Outro ${String(index)}`)),
    )

    await answerNext(scope, others[0]!, 'never', 1)
    await answerNext(scope, others[0]!, 'never', 2)
    const doc = await briefPreferences().findOne(scope)
    const rule = doc!.learning!.rules[0]!

    // Copies of a live rule fill the list without twenty Triggers.
    await briefPreferences().updateOne(scope, {
      $set: { 'learning.rules': Array.from({ length: MAX_RULES }, () => rule) },
    })
    await answerNext(scope, news, 'never', 3)
    await expect(answerNext(scope, news, 'never', 4)).rejects.toThrow('Undo a learned rule')
    expect(await card(scope, 4, 'Boletins')).toBeDefined()
  })

  test('only ids and answers are kept, and they leave with the account', async () => {
    const scope = await person()
    const news = await triggerFor(scope, 'Segredo')

    await answerNext(scope, news, 'never', 1)
    await answerNext(scope, news, 'never', 2)
    const doc = await briefPreferences().findOne(scope)

    expect(JSON.stringify(doc?.learning)).not.toContain('Segredo')
    const entry = BERGA_TEAM_DATA.find((e) => e.collection === 'mexerica_berga_brief_preferences')

    expect(entry?.holds).toContain('learned')
    await entry!.eraseAccount!(scope.userId)
    expect(await briefPreferences().findOne(scope)).toBeNull()
  })
})
