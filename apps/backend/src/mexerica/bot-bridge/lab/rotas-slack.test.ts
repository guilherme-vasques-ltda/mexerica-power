import { expect, test } from 'bun:test'

type Thread = {
  team: string
  workspace: string
  channel: string
  root: string
  author: string
}
type Request = Thread & { id: string; enqueuedAt: number; state: 'open' | 'paused' | 'revoked' }
type Reply = Omit<Thread, 'root'> & { root?: string; ts: string; text: string }
type Result = { id: string; reply: Reply; delay: number }

const sameThread = (request: Thread, reply: Reply) =>
  request.team === reply.team &&
  request.workspace === reply.workspace &&
  request.channel === reply.channel &&
  request.root === reply.root

function replies(requests: Request[]) {
  const saved = new Map<string, Result>()
  const review = new Set<string>()

  function correlate(reply: Reply, observedAt: number) {
    const event = `${reply.team}:${reply.workspace}:${reply.channel}:${reply.ts}`
    const matches = requests.filter((request) => sameThread(request, reply))
    const [request] = matches

    if (!reply.root || matches.length > 1) {
      review.add(event)

      return 'review'
    }
    if (
      request?.state !== 'open' ||
      request.author !== reply.author ||
      observedAt < request.enqueuedAt
    )
      return 'rejected'
    const previous = saved.get(request.id)

    if (previous) {
      if (previous.reply.ts === reply.ts && previous.reply.text === reply.text) return 'duplicate'
      review.add(event)

      return 'review'
    }
    saved.set(request.id, {
      id: request.id,
      reply: { ...reply },
      delay: observedAt - request.enqueuedAt,
    })

    return 'saved'
  }

  return {
    event: correlate,
    poll: (items: Reply[], observedAt: number) =>
      items.map((reply) => correlate(reply, observedAt)),
    reviewCount: () => review.size,
    results: () => [...saved.values()],
  }
}

function latency(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const midpoint = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 ? sorted[midpoint]! : (sorted[midpoint - 1]! + sorted[midpoint]!) / 2
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]

  return { median, p95 }
}

test('Dots replies observed via Slack require the exact team, thread and author across events and polls', () => {
  const context = {
    team: 'team',
    workspace: 'workspace',
    channel: 'private-channel',
    author: 'approved-dots',
  }
  const first: Request = { ...context, id: 'first', root: '10.01', enqueuedAt: 100, state: 'open' }
  const second: Request = {
    ...context,
    id: 'second',
    root: '10.02',
    enqueuedAt: 200,
    state: 'open',
  }
  const paused: Request = {
    ...context,
    id: 'paused',
    root: '10.03',
    enqueuedAt: 200,
    state: 'open',
  }
  const revoked: Request = {
    ...context,
    id: 'revoked',
    root: '10.04',
    enqueuedAt: 200,
    state: 'open',
  }
  const ambiguous: Request = { ...first, id: 'ambiguous-a', root: '10.05' }
  const lab = replies([
    first,
    second,
    paused,
    revoked,
    ambiguous,
    { ...ambiguous, id: 'ambiguous-b' },
  ])
  const replyFirst = { ...context, root: first.root, ts: '11.01', text: 'Synthetic first answer' }
  const replySecond = {
    ...context,
    root: second.root,
    ts: '11.02',
    text: 'Synthetic second answer',
  }

  expect(lab.event({ ...replyFirst, ts: '11.07', root: undefined }, 250)).toBe('review')
  expect(lab.event({ ...replyFirst, root: ambiguous.root, ts: '11.05' }, 250)).toBe('review')
  for (const wrong of [
    { team: 'different-team' },
    { workspace: 'different-workspace' },
    { channel: 'different-channel' },
    { root: 'different-root' },
    { author: 'different-author' },
  ]) {
    expect(lab.event({ ...replyFirst, ...wrong }, 250)).toBe('rejected')
  }
  expect(lab.event(replyFirst, 99)).toBe('rejected')
  expect(lab.results()).toEqual([])
  expect(lab.event(replySecond, 400)).toBe('saved')
  expect(lab.poll([replySecond, replyFirst], 500)).toEqual(['duplicate', 'saved'])
  expect(lab.event(replyFirst, 600)).toBe('duplicate')
  expect(lab.poll([{ ...replyFirst, text: 'Conflicting content' }], 700)).toEqual(['review'])
  paused.state = 'paused'
  revoked.state = 'revoked'
  expect(lab.event({ ...replyFirst, root: paused.root }, 800)).toBe('rejected')
  expect(lab.poll([{ ...replyFirst, root: revoked.root }], 800)).toEqual(['rejected'])
  const results = lab.results()

  expect(results).toEqual([
    { id: 'second', reply: replySecond, delay: 200 },
    { id: 'first', reply: replyFirst, delay: 400 },
  ])
  expect(lab.reviewCount()).toBe(3)
  expect(latency(results.map(({ delay }) => delay))).toEqual({ median: 300, p95: 400 })
})
