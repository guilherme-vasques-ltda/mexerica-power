import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  bergaRequest,
  parseAutopilotAudit,
  parseAutopilotDiagnose,
  parseAutopilotProposals,
  parseAutopilotRuleAnswer,
  parseAutopilotRules,
  parseAutopilotRulesSuggest,
  parseAutopilotSend,
  parseAutopilotActivity,
  parseAutopilotSettings,
  parseBrief,
  parseRouteView,
  parseTower,
} from './contract.ts'
import { stepLabel, stepReason } from './labels.ts'
import { parseAttention } from './parse-attention.ts'

import type { BergaOperation } from './contract.ts'

const team = '64b7f0c2a1b2c3d4e5f60718'

test('pause controls require the exact tower version and validated operations', () => {
  const pause = {
    id: 'r',
    revision: 3,
    state: 'paused',
    pendingCount: 1,
    runningCount: 0,
    waitingCount: 0,
    startingCount: 0,
    uncertainCount: 0,
  }
  const page = { items: [], requests: [{ id: 'r', status: 'running', pause }] }

  for (const requestPause of [undefined, 0, 2, '1'])
    assert.equal(parseTower({ ...page, requestPause }).requests[0]?.pause, undefined)
  assert.deepEqual(parseTower({ ...page, requestPause: 1 }).requests[0]?.pause, pause)
  for (const kind of ['pause', 'resume'] as const) {
    assert.deepEqual(bergaRequest(team, { kind, id: 'r', expectedRevision: 3 }), {
      method: 'POST',
      path: `/teams/${team}/berga/requests/r/${kind}`,
      body: { expectedRevision: 3 },
    })
    assert.throws(() => bergaRequest(team, { kind, id: '../r', expectedRevision: 3 }))
    assert.throws(() => bergaRequest(team, { kind, id: 'r', expectedRevision: -1 }))
  }
})

test('a failed step names its reason in the app only for a code the app knows', () => {
  const [request] = parseTower({
    items: [],
    requests: [
      {
        id: 'r1',
        title: 'R',
        steps: [
          {
            botId: 'b',
            title: 'A',
            status: 'failed',
            reason: 'Server text',
            reasonCode: 'stalled_after_retry',
          },
          {
            botId: 'b',
            title: 'B',
            status: 'failed',
            reason: 'Server text',
            reasonCode: 'unknown_code',
          },
          { botId: 'b', title: 'C', status: 'running' },
        ],
      },
    ],
  }).requests
  const [coded, unknown, quiet] = request.steps

  assert.equal(coded.reasonCode, 'stalled_after_retry')
  assert.equal(
    stepReason(coded),
    'The step stopped twice without a result, even after one automatic retry.',
  )
  assert.equal(unknown.reasonCode, undefined)
  assert.equal(stepReason(unknown), 'Server text')
  assert.equal(stepReason(quiet), undefined)
})

test('a step outcome and held flag are optional: absent falls back to status, malformed is dropped', () => {
  const outcome = {
    kind: 'incomplete',
    summary: 'Faltou acesso',
    evidence: 'Checou a pasta\nLinha 2',
    remaining: 'Liberar a pasta',
    at: '2026-12-19T12:00:00Z',
  }
  const page = parseTower({
    items: [],
    requests: [
      {
        id: 'r1',
        title: 'R',
        steps: [
          { botId: 'b', title: 'Com desfecho', status: 'blocked', outcome, held: true },
          { botId: 'b', title: 'Servidor antigo', status: 'done' },
          { botId: 'b', title: 'Inválido', status: 'done', outcome: { kind: 'other' } },
          { botId: 'b', title: 'Sem evidência', status: 'ready', reasonCode: 'missing_outcome' },
        ],
      },
    ],
  })
  const [full, old, broken, missing] = page.requests[0]!.steps

  assert.deepEqual(full?.outcome, outcome)
  assert.equal(full?.held, true)
  assert.equal(stepLabel(full!), 'Incomplete')
  assert.equal(old?.outcome, undefined)
  assert.equal(stepLabel(old!), 'Delivered')
  assert.equal(broken?.outcome, undefined)
  assert.equal(stepLabel(broken!), 'Delivered')
  assert.equal(missing?.reasonCode, 'missing_outcome')
  assert.equal(stepReason(missing!), 'It finished without evidence.')
})

test('every operation maps to its route under /teams/:teamId/berga', () => {
  const base = `/teams/${team}/berga`

  assert.deepEqual(bergaRequest(team, { kind: 'capabilities' }), {
    method: 'GET',
    path: `${base}/capabilities`,
  })
  assert.deepEqual(bergaRequest(team, { kind: 'chat', locale: 'pt-BR' }), {
    method: 'POST',
    path: `${base}/chat`,
    body: { locale: 'pt-BR' },
  })
  assert.equal(bergaRequest(team, { kind: 'tower' }).path, `${base}/tower`)
  assert.equal(
    bergaRequest(team, { kind: 'tower', cursor: 'a/b?c=d&e' }).path,
    `${base}/tower?cursor=a%2Fb%3Fc%3Dd%26e`,
  )
  assert.deepEqual(bergaRequest(team, { kind: 'stop', id: 'req-1' }), {
    method: 'POST',
    path: `${base}/requests/req-1/stop`,
    body: {},
  })
  assert.deepEqual(bergaRequest(team, { kind: 'answer', id: 'p1', accept: true }), {
    method: 'POST',
    path: `${base}/proposals/p1/answer`,
    body: { accept: true },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'answer', id: 'p1', accept: 'draft' }), {
    method: 'POST',
    path: `${base}/proposals/p1/answer`,
    body: { accept: 'draft' },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'dismiss', id: 'n1' }), {
    method: 'PUT',
    path: `${base}/brief`,
    body: { dismissId: 'n1' },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'opened', id: 's.sig-1.soon' }), {
    method: 'PUT',
    path: `${base}/brief`,
    body: { openedId: 's.sig-1.soon' },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'route', botId: 'bot1' }), {
    method: 'GET',
    path: `${base}/bots/bot1/route`,
  })
  assert.deepEqual(
    bergaRequest(team, { kind: 'setRoute', botId: 'bot1', revision: 3, policy: null }),
    { method: 'PUT', path: `${base}/bots/bot1/route`, body: { revision: 3, policy: null } },
  )
})

test('no free path crosses: bad ids, kinds and values are refused', () => {
  const bad: unknown[] = [
    ['../admin', { kind: 'brief' }],
    [team, { kind: 'stop', id: '../../x' }],
    [team, { kind: 'route', botId: 'a/b' }],
    [team, { kind: 'answer', id: 'p1', accept: 'yes' }],
    [team, { kind: 'setRoute', botId: 'b', revision: -1, policy: null }],
    [team, { kind: 'setRoute', botId: 'b', revision: 1, policy: [] }],
    [team, { kind: 'preferences', preferences: { quietStart: 1440 } }],
    [team, { kind: 'preferences', preferences: { quietEnd: 7.5 } }],
    [team, { kind: 'opened', id: 'x'.repeat(201) }],
    [team, { kind: 'raw', path: '/admin' }],
    [team, null],
  ]

  for (const [teamId, op] of bad as [string, BergaOperation][])
    assert.throws(() => bergaRequest(teamId, op), JSON.stringify(op))
})

test('preferences keep only the known fields', () => {
  const op = {
    kind: 'preferences',
    preferences: {
      focus: true,
      digest: false,
      quietStart: 1320,
      admin: true,
      timeZone: 'America/Sao_Paulo',
    },
  } as unknown as BergaOperation

  assert.deepEqual(bergaRequest(team, op).body, {
    preferences: { focus: true, digest: false, quietStart: 1320, timeZone: 'America/Sao_Paulo' },
  })
})

test('the daily choice travels both ways, and stays absent on an older server', () => {
  assert.deepEqual(
    bergaRequest(team, { kind: 'preferences', preferences: { keepDaily: true } }).body,
    { preferences: { keepDaily: true } },
  )
  const summary = { id: 'digest.2099-01-01', title: 'T' }
  const now = parseBrief({
    items: [{ ...summary, keepDaily: true }],
    preferences: { keepDaily: false },
  })
  const older = parseBrief({ items: [summary], preferences: {} })

  assert.equal(now.items[0].keepDaily, true)
  assert.equal(now.preferences.keepDaily, false)
  assert.equal('keepDaily' in older.items[0], false)
  assert.equal('keepDaily' in older.preferences, false)
})

test('the tower keeps contract fields only and hides a teammate’s computer', () => {
  const page = parseTower({
    items: [
      {
        sessionId: 's1',
        title: 'Check',
        source: 'task',
        status: 'weird',
        updatedAt: 'x',
        owned: 1,
      },
      { title: 'no id' },
    ],
    nextCursor: null,
    requests: [{ id: 'r1', title: 'R', steps: [{ botId: 'b', title: 'S', status: 'done' }] }],
    bots: [
      { botId: 'mine', name: 'Inbox', access: 'delegate', runtime: 'Mac', rule: 'Only Mac' },
      { botId: 'theirs', name: 'Agenda', access: 'group', runtime: 'Their Mac', rule: 'secret' },
    ],
    proposals: [
      { id: 'p', name: 'Inbox', role: 'Read mail', kind: 'handoff', botId: 'b' },
      {
        id: 'lp-legacy',
        name: 'Ignore me',
        role: '',
        kind: 'loop_control',
        operation: 'pause',
        loopId: '507f1f77bcf86cd799439011',
      },
    ],
    loopProposals: [
      {
        id: 'lp',
        name: 'Check PR',
        role: '',
        kind: 'loop_control',
        operation: 'pause',
        loopId: '507f1f77bcf86cd799439011',
        summary: {
          reason: 'Check PR',
          status: 'active',
          checks: 2,
          maxChecks: 8,
          nextCheckAt: '2026-12-11T11:00:00Z',
          deadlineAt: '2026-12-18T10:00:00Z',
        },
      },
      { id: 'lp-bad', name: 'Bad', role: '', kind: 'loop_control', operation: 'invalid' },
      { id: 'not-loop', name: 'Wrong', role: '', kind: 'bot' },
    ],
    asOf: '2026-12-11T10:00:00Z',
  })

  assert.equal(page.items.length, 1)
  assert.equal(page.items[0].status, 'unknown')
  assert.equal(page.items[0].owned, false)
  assert.equal(page.bots[0].runtime, 'Mac')
  assert.equal(page.bots[1].runtime, undefined)
  assert.equal(page.bots[1].rule, undefined)
  assert.equal(page.proposals.length, 2)
  assert.equal(page.proposals[0].kind, 'handoff')
  assert.equal(page.proposals[1].kind, 'loop_control')
  assert.equal(page.proposals[1].operation, 'pause')
  assert.equal(page.proposals[1].loopSummary?.checks, 2)
  assert.throws(() => parseTower({ nope: true }))
})

test('brief and route views parse defensively', () => {
  const brief = parseBrief({
    items: [{ id: 'n', title: 'T', urgent: true, verified: ['x', 1], source: 'mail?' }],
    preferences: { quietStart: 23, quietEnd: 2000 },
    sources: { calendar: 'watching', email: 'bogus' },
  })

  assert.equal(brief.items[0].urgent, true)
  assert.equal(brief.items[0].held, false)
  assert.deepEqual(brief.items[0].verified, ['x'])
  assert.equal(brief.items[0].source, undefined)
  // Minutes after midnight: 23 is 00:23; out of range falls back to 08:00.
  assert.equal(brief.preferences.quietStart, 23)
  assert.equal(brief.preferences.quietEnd, 480)
  assert.equal(brief.preferences.calendar, false)
  assert.equal(brief.preferences.digest, true)
  assert.deepEqual(brief.sources, { calendar: 'watching', email: 'off', git: 'off' })
  assert.equal(brief.interrupt, true)

  const view = parseRouteView({
    botId: 'b',
    revision: 2,
    rule: 'Only Mac',
    policy: { runtimeIds: ['r1'], maxRunsPerMonth: 20 },
    runtimes: [{ runtimeId: 'r1', label: 'Mac', ready: true, allowed: true }],
    usage: { month: '2026-12', runs: 3, unmeasuredTurns: 1 },
    receipts: [{ at: 'x', reason: 'Chosen' }],
  })

  assert.deepEqual(view.policy?.runtimeIds, ['r1'])
  assert.equal(view.policy?.maxRunsPerMonth, 20)
  assert.equal(view.usage.runs, 3)
  assert.equal(view.runtimes[0].ready, true)
})

test('what Berga learned parses defensively, and an older server sends none', () => {
  const item = { id: 's.1.n1', title: 'T' }
  const brief = parseBrief({
    items: [{ ...item, answers: ['never', 'maybe', 'earlier'] }, item],
    later: [item, { title: 'no id' }],
    learned: [
      { id: 'mail:1:a', kind: 'mail', name: 'Boletins', answer: 'never', silenced: 2 },
      { id: 'x', kind: 'decisions', answer: 'never' },
      { id: 'y', kind: 'mail', answer: 'maybe' },
    ],
    ruleCreated: 'mail:1:a',
  })

  assert.deepEqual(brief.items[0].answers, ['earlier', 'never'])
  assert.equal(brief.items[1].answers, undefined)
  assert.equal(brief.later.length, 1)
  assert.deepEqual(brief.learned, [
    { id: 'mail:1:a', kind: 'mail', name: 'Boletins', answer: 'never', silenced: 2 },
  ])
  assert.equal(brief.ruleCreated, 'mail:1:a')
  const old = parseBrief({ items: [item] })

  assert.equal(old.learned, undefined)
  assert.deepEqual(old.later, [])
})

test('an answer, an undo and what the summary told become one brief write each', () => {
  const path = `/teams/${team}/berga/brief`
  const id = 's.1.n1'

  assert.deepEqual(bergaRequest(team, { kind: 'briefAnswer', id, answer: 'later' }), {
    method: 'PUT',
    path,
    body: { answer: { id, answer: 'later' } },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'undoBriefRule', id: 'mail:1:a' }).body, {
    undoRule: 'mail:1:a',
  })
  assert.deepEqual(bergaRequest(team, { kind: 'opened', id: 'digest.d', told: [id] }).body, {
    openedId: 'digest.d',
    told: [id],
  })
  assert.deepEqual(bergaRequest(team, { kind: 'dismiss', id }).body, { dismissId: id })
  assert.throws(() => bergaRequest(team, { kind: 'briefAnswer', id, answer: 'maybe' } as never))
  assert.throws(() => bergaRequest(team, { kind: 'dismiss', id, told: ['../x'] }))
})

test('written replies preserve the exact words and confirmation is a separate scoped write', () => {
  const id = 's.1.n1'
  const token = '15779a96-1ac8-4f4f-9b0e-a1be2e6df213'
  const revision = 'f'.repeat(64)
  const text = '  Não quero.  '
  const confirmation = { kind: 'confirmNoticeReply', id, token, accept: true } as const
  const notice = { id, answers: ['never'], replyRevision: revision }
  const subject = { kind: 'mail', name: 'Boletins' }

  assert.deepEqual(bergaRequest(team, { kind: 'noticeReply', id, revision, text }).body, {
    noticeReply: { id, revision, text },
  })
  assert.deepEqual(bergaRequest(team, confirmation).body, {
    confirmNoticeReply: { id, token, accept: true },
  })
  assert.throws(() => bergaRequest(team, { ...confirmation, token: 'not-a-confirmation' }))
  const brief = parseBrief({
    items: [notice, { ...notice, urgent: true }, { id, answers: ['never'] }],
    noticeReply: { status: 'confirm', token, subject },
  })

  assert.deepEqual(
    brief.items.map(({ replyRevision }) => replyRevision),
    [revision, undefined, undefined],
  )
  assert.deepEqual(brief.noticeReply, { status: 'confirm', token, subject })
})

test('autonomy accepts only a rule digest, a safe revision and an explicit decision', () => {
  const id = 'ab'.repeat(32)
  const op = { kind: 'autonomy', id, revision: 3, decision: 'enable', prompt: 'private' } as const

  assert.deepEqual(bergaRequest(team, op), {
    method: 'POST',
    path: `/teams/${team}/berga/autonomy/${id}/answer`,
    body: { revision: 3, decision: 'enable' },
  })
  for (const change of [
    { id: '../tower' },
    { id: 'z'.repeat(64) },
    { id: id.slice(1) },
    { decision: true },
    { decision: 'allow' },
    { revision: -1 },
    { revision: 0.1 },
    { revision: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => bergaRequest(team, { ...op, ...change } as BergaOperation))
})

test('tower drops unreviewable suggestions and unknown reads, preserving exact handoff text', () => {
  const base = {
    id: 'b'.repeat(64),
    revision: 2,
    status: 'suggested',
    kind: 'handoff',
    origin: 'Agenda',
    originSessionId: 'private',
    target: 'Inbox',
    title: '  Title  ',
    prompt: '  Details\n  with spacing  ',
    uses: 0,
    approvedAt: [1, 2, 3, 4, 5].map((day) => new Date(2026, 1, day).toISOString()),
  }
  const rules = [
    { ...base, approvedAt: [] },
    { ...base, secret: 'private' },
    { ...base, prompt: undefined },
    { ...base, revision: -1 },
    { ...base, status: 'yes' },
    { ...base, kind: 'read', tool: 'unknown' },
  ]
  const page = parseTower({ items: [], autonomy: { days: 30, maxUses: 10, rules } })

  assert.deepEqual(page.autonomy?.rules, [base])
  assert.equal(
    parseTower({ items: [], autonomy: { days: 31, maxUses: 10, rules } }).autonomy,
    undefined,
  )
  assert.equal(parseTower({ items: [] }).autonomy, undefined)
})

test('the per-Bot fields are optional both ways and never carry the private text', () => {
  const id = 'c'.repeat(64)
  const rule = {
    id,
    revision: 1,
    status: 'paused',
    kind: 'read',
    tool: 'berga_directory',
    origin: 'Agenda',
    originSessionId: 'agenda',
    uses: 0,
    approvedAt: [],
    changedAt: '2026-12-09T14:00:00Z',
  }
  const entry = {
    id,
    kind: 'handoff',
    origin: 'Agenda',
    originSessionId: 'agenda',
    target: 'Inbox',
    approvedAt: ['2026-12-09T14:00:00Z'],
    changedAt: '2026-12-09T14:00:00Z',
  }
  const parse = (extra: object) =>
    parseTower({ items: [], autonomy: { days: 30, maxUses: 10, rules: [rule], ...extra } }).autonomy

  assert.deepEqual(parse({}), { days: 30, maxUses: 10, rules: [rule] })
  assert.deepEqual(
    parse({
      learning: [
        { ...entry, title: 'private', prompt: 'private', fingerprint: 'private' },
        { ...entry, id: '../tower' },
        { ...entry, originSessionId: '' },
        { ...entry, target: undefined },
        { ...entry, kind: 'read', tool: 'unknown' },
      ],
      originIds: ['agenda', 7],
    }),
    { days: 30, maxUses: 10, rules: [rule], learning: [entry], originIds: ['agenda'] },
  )
  assert.equal(parse({ rules: [{ ...rule, status: 'learning' }] })?.rules.length, 0)
})

test('the brief suggestion flag is read-only and never counts as an interruption', () => {
  const brief = parseBrief({ items: [], autonomySuggested: true })

  assert.equal(brief.autonomySuggested, true)
  assert.equal(brief.interrupt, false)
  assert.equal('autonomySuggested' in brief.preferences, false)
  assert.equal(parseBrief({ items: [], autonomySuggested: 'true' }).autonomySuggested, undefined)
  assert.throws(() =>
    bergaRequest(team, {
      kind: 'preferences',
      preferences: { autonomySuggested: true },
    } as unknown as BergaOperation),
  )
})

test('autopilot diagnostic routes validate digest ids and parse defensively', () => {
  const id = 'cd'.repeat(32)

  assert.deepEqual(bergaRequest(team, { kind: 'autopilotProposals' }), {
    method: 'GET',
    path: `/teams/${team}/berga/autopilot/proposals`,
  })
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotDiagnose', locale: 'pt-BR' }), {
    method: 'POST',
    path: `/teams/${team}/berga/autopilot/diagnose`,
    body: { locale: 'pt-BR' },
  })
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotDismiss', id }), {
    method: 'POST',
    path: `/teams/${team}/berga/autopilot/proposals/${id}/dismiss`,
    body: {},
  })
  assert.throws(() =>
    bergaRequest(team, { kind: 'autopilotDismiss', id: '../bad' } as BergaOperation),
  )

  const parsed = parseAutopilotProposals({
    proposals: [
      {
        id,
        sessionId: 's1',
        taskTitle: 'Run tests',
        verdict: 'nudge',
        reasonCode: 'awaiting_confirmation',
        summary: 'Asked whether to run tests.',
        suggestedReply: 'Yes, run tests.',
        confidence: 'high',
        analyzedAt: '2026-12-13T10:00:00Z',
        extra: 'dropped',
      },
      {
        id: 'ee'.repeat(32),
        sessionId: 's2',
        taskTitle: 'Deploy',
        verdict: 'needs_user',
        reasonCode: 'needs_decision',
        summary: 'Needs deploy confirmation.',
        suggestedReply: 'should be stripped',
        confidence: 'medium',
        analyzedAt: '2026-12-13T10:00:00Z',
      },
      // Nudge without suggestedReply is dropped.
      {
        id: 'ff'.repeat(32),
        sessionId: 's3',
        taskTitle: 'Broken',
        verdict: 'nudge',
        reasonCode: 'awaiting_confirmation',
        summary: 'Missing reply.',
        confidence: 'low',
      },
    ],
  })

  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].suggestedReply, 'Yes, run tests.')
  assert.equal('extra' in parsed[0], false)
  assert.equal(parsed[1].suggestedReply, undefined)

  const diagnosed = parseAutopilotDiagnose({ checked: 2, created: 1, failed: 1, proposals: [] })

  assert.deepEqual(diagnosed, { checked: 2, created: 1, failed: 1, proposals: [] })
  assert.throws(() => parseAutopilotProposals({ nope: true }))
})

test('assisted requests send only the edited reply and locale to the proposal route', () => {
  const id = 'ab'.repeat(32)
  const path = `/teams/${team}/berga/autopilot/proposals/${id}/send`
  const untrusted = {
    kind: 'autopilotSend',
    id,
    mode: 'auto',
    authorization: { grantId: 'untrusted' },
    sender: { type: 'user', id: 'owner' },
    sessionId: 'other',
  } as const

  assert.deepEqual(bergaRequest(team, untrusted), { method: 'POST', path, body: {} })
  const reply = 'x'.repeat(500)

  assert.deepEqual(bergaRequest(team, { ...untrusted, reply: `  ${reply}  ` }), {
    method: 'POST',
    path,
    body: { reply },
  })
  for (const bad of [null, 123, ['Run tests'], {}, '']) {
    assert.throws(() => bergaRequest(team, { ...untrusted, reply: bad } as BergaOperation))
  }
  assert.deepEqual(
    bergaRequest(team, { kind: 'autopilotSend', id, reply: '  Run tests  ', locale: 'pt-BR' }),
    {
      method: 'POST',
      path: `/teams/${team}/berga/autopilot/proposals/${id}/send`,
      body: { reply: 'Run tests', locale: 'pt-BR' },
    },
  )
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotAudit' }), {
    method: 'GET',
    path: `/teams/${team}/berga/autopilot/audit`,
  })
  assert.throws(() => bergaRequest(team, { kind: 'autopilotSend', id, reply: '   ' }))
  assert.throws(() => bergaRequest(team, { kind: 'autopilotSend', id, reply: 'x'.repeat(501) }))
  assert.throws(() => bergaRequest(team, { kind: 'autopilotSend', id: '../bad' } as BergaOperation))
})

test('assisted receipts require all fields and audit entries reject unknown values', () => {
  const id = 'ab'.repeat(32)
  const receipt = {
    ok: true,
    id,
    sessionId: 's1',
    messageId: `berga-autopilot-${id}`,
    sentAt: '2026-12-13T12:00:00Z',
    mode: 'assisted',
  }

  assert.deepEqual(parseAutopilotSend({ ...receipt, reply: 'private' }), receipt)
  for (const invalid of [
    { ok: false },
    { id: '../bad' },
    { sessionId: '  ' },
    { messageId: null },
    { sentAt: '' },
    { mode: 'manual' },
  ]) {
    assert.throws(() => parseAutopilotSend({ ...receipt, ...invalid }))
  }
  assert.throws(() => parseAutopilotAudit({ entries: {} }))
  const duplicate = {
    id: 'a3',
    proposalId: id,
    sessionId: 's1',
    taskTitle: 'Run tests',
    mode: 'assisted',
    outcome: 'refused_duplicate',
    reasonCode: 'awaiting_confirmation',
    detailCode: 'berga_autopilot_already_sent',
    messageId: receipt.messageId,
    createdAt: receipt.sentAt,
  }
  const audit = parseAutopilotAudit({
    entries: [
      {
        id: 'a1',
        proposalId: id,
        sessionId: 's1',
        taskTitle: 'Run tests',
        mode: 'assisted',
        outcome: 'sent_assisted',
        reasonCode: 'awaiting_confirmation',
        messageId: `berga-autopilot-${id}`,
        createdAt: '2026-12-13T12:00:00Z',
      },
      {
        id: 'a2',
        proposalId: id,
        sessionId: 's1',
        taskTitle: 'Run tests',
        mode: 'assisted',
        outcome: 'timed_out',
        reasonCode: 'awaiting_confirmation',
        detailCode: 'berga_autopilot_timeout',
        createdAt: '2026-12-13T12:01:00Z',
      },
      { ...duplicate, reply: 'private', sender: 'owner' },
      { ...duplicate, proposalId: 'invalid' },
      { ...duplicate, mode: 'manual' },
      { ...duplicate, reasonCode: 'unknown' },
      { ...duplicate, outcome: 'unknown' },
      null,
    ],
  })

  assert.equal(audit.length, 3)
  assert.deepEqual(audit[2], duplicate)
  assert.equal(audit[0].outcome, 'sent_assisted')
  assert.equal(audit[1].outcome, 'timed_out')
})

test('autopilot schedule settings validate bounds, revisions and parse defensively', () => {
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotSettings' }), {
    method: 'GET',
    path: `/teams/${team}/berga/autopilot/settings`,
  })
  assert.deepEqual(
    bergaRequest(team, {
      kind: 'autopilotSetSettings',
      settings: {
        revision: 0,
        scheduleEnabled: true,
        intervalMinutes: 60,
        dailyScanLimit: 12,
        locale: 'pt-BR',
        extra: 'dropped',
      } as never,
    }),
    {
      method: 'PUT',
      path: `/teams/${team}/berga/autopilot/settings`,
      body: {
        revision: 0,
        scheduleEnabled: true,
        intervalMinutes: 60,
        dailyScanLimit: 12,
        locale: 'pt-BR',
      },
    },
  )
  for (const bad of [
    null,
    {},
    { revision: 0 },
    { revision: -1, scheduleEnabled: true },
    { revision: 0, scheduleEnabled: 'yes' },
    { revision: 0, intervalMinutes: 10 },
    { revision: 0, dailyScanLimit: 0 },
    { revision: 0, dailyScanLimit: 25 },
    { revision: 0, locale: 'bad locale!' },
  ]) {
    assert.throws(() =>
      bergaRequest(team, {
        kind: 'autopilotSetSettings',
        settings: bad,
      } as unknown as BergaOperation),
    )
  }

  const parsed = parseAutopilotSettings({
    scheduleEnabled: true,
    paused: false,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    scansToday: 3,
    scansRemainingToday: 5,
    revision: 2,
    quietNow: false,
    focusNow: true,
    nextScanAt: '2026-12-13T14:30:00Z',
    lastSkipReason: 'focus',
    extra: 'ignored',
  })

  assert.deepEqual(parsed, {
    scheduleEnabled: true,
    paused: false,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    scansToday: 3,
    scansRemainingToday: 5,
    autonomousEnabled: false,
    dailyAutoSendLimit: 3,
    cooldownMinutes: 60,
    autoSendsToday: 0,
    autoSendsRemainingToday: 3,
    revision: 2,
    quietNow: false,
    focusNow: true,
    nextScanAt: '2026-12-13T14:30:00Z',
    lastSkipReason: 'focus',
  })
  assert.throws(() =>
    parseAutopilotSettings({ scheduleEnabled: true, paused: false, intervalMinutes: 5 }),
  )
})

const scheduleWrite = (settings: unknown) =>
  bergaRequest(team, { kind: 'autopilotSetSettings', settings } as BergaOperation)

test('schedule IPC passes only writable fields and handles missing counters and future skip reasons', () => {
  const patch = { revision: 3, paused: false, intervalMinutes: 120, dailyScanLimit: 1 }

  assert.deepEqual(
    scheduleWrite({
      ...patch,
      userId: 'other',
      teamId: 'other',
      scansToday: 0,
      scanLeaseId: 'lease',
      autoSend: true,
    }).body,
    patch,
  )
  for (const invalid of [
    { revision: 1, autoSend: true },
    { revision: 0, paused: 1 },
    { revision: 1.5, paused: false },
    { revision: Number.MAX_SAFE_INTEGER + 1, paused: true },
    { revision: 1, dailyScanLimit: 4.5 },
    { revision: 0, intervalMinutes: '15' },
  ])
    assert.throws(() => scheduleWrite(invalid), /Invalid autopilot settings/)

  const raw = {
    ...patch,
    scheduleEnabled: true,
    scansToday: 3,
    quietNow: true,
    focusNow: 'false',
    lastSkipReason: 'future',
  }

  assert.deepEqual(parseAutopilotSettings(raw), {
    ...patch,
    scheduleEnabled: true,
    scansToday: 3,
    scansRemainingToday: 0,
    autonomousEnabled: false,
    dailyAutoSendLimit: 3,
    cooldownMinutes: 60,
    autoSendsToday: 0,
    autoSendsRemainingToday: 3,
    quietNow: true,
    focusNow: false,
  })
  for (const invalid of [
    { paused: null },
    { scheduleEnabled: 1 },
    { revision: -1 },
    { revision: 0.1 },
    { intervalMinutes: '30' },
    { dailyScanLimit: 25 },
    { dailyScanLimit: 1.5 },
  ])
    assert.throws(
      () => parseAutopilotSettings({ ...raw, ...invalid }),
      /Invalid autopilot settings/,
    )
})

test('bounded autonomy settings IPC validates caps, cooldowns, and audit refusal outcomes', () => {
  const autoPatch = {
    revision: 4,
    autonomousEnabled: true,
    dailyAutoSendLimit: 2,
    cooldownMinutes: 120 as const,
  }

  assert.deepEqual(scheduleWrite(autoPatch), {
    method: 'PUT',
    path: `/teams/${team}/berga/autopilot/settings`,
    body: autoPatch,
  })
  for (const bad of [
    { revision: 1, autonomousEnabled: 'yes' },
    { revision: 1, dailyAutoSendLimit: 0 },
    { revision: 1, dailyAutoSendLimit: 4 },
    { revision: 1, dailyAutoSendLimit: 11 },
    { revision: 1, cooldownMinutes: 45 },
  ])
    assert.throws(() => scheduleWrite(bad), /Invalid autopilot settings/)

  // A server one version behind may still report the older, higher limits.
  for (const older of [5, 10]) {
    const { dailyAutoSendLimit, autoSendsRemainingToday } = parseAutopilotSettings({
      scheduleEnabled: true,
      paused: false,
      intervalMinutes: 30,
      dailyScanLimit: 8,
      autonomousEnabled: true,
      dailyAutoSendLimit: older,
      autoSendsToday: 0,
      autoSendsRemainingToday: older,
      revision: 1,
    })

    assert.deepEqual(
      { dailyAutoSendLimit, autoSendsRemainingToday },
      {
        dailyAutoSendLimit: 3,
        autoSendsRemainingToday: 3,
      },
    )
  }

  // If scheduleEnabled is false, parser forces autonomousEnabled false defensively.
  assert.equal(
    parseAutopilotSettings({
      scheduleEnabled: false,
      paused: false,
      intervalMinutes: 30,
      dailyScanLimit: 8,
      autonomousEnabled: true,
      dailyAutoSendLimit: 5,
      cooldownMinutes: 120,
      autoSendsToday: 2,
      autoSendsRemainingToday: 3,
      revision: 1,
    }).autonomousEnabled,
    false,
  )

  const id = 'ab'.repeat(32)
  const parsedAudit = parseAutopilotAudit({
    entries: [
      {
        id: 'aud-1',
        proposalId: id,
        sessionId: 'sess-1',
        taskTitle: 'Task 1',
        mode: 'auto',
        outcome: 'refused_policy',
        reasonCode: 'needs_decision',
        detailCode: 'reason_not_allowed',
        createdAt: '2026-12-13T14:00:00Z',
      },
      {
        id: 'aud-2',
        proposalId: id,
        sessionId: 'sess-2',
        taskTitle: 'Task 2',
        mode: 'auto',
        outcome: 'refused_cooldown',
        reasonCode: 'awaiting_confirmation',
        createdAt: '2026-12-13T14:01:00Z',
      },
      {
        id: 'aud-3',
        proposalId: id,
        sessionId: 'sess-3',
        taskTitle: 'Task 3',
        mode: 'auto',
        outcome: 'refused_budget',
        reasonCode: 'transient_failure',
        createdAt: '2026-12-13T14:02:00Z',
      },
    ],
  })

  assert.deepEqual(
    parsedAudit.map((entry) => entry.outcome),
    ['refused_policy', 'refused_cooldown', 'refused_budget'],
  )
})

test('operational rule requests and parsers enforce strict ids, revisions, decisions, and evidence quotes', () => {
  const id = 'cd'.repeat(32)

  assert.deepEqual(bergaRequest(team, { kind: 'autopilotRules' }), {
    method: 'GET',
    path: `/teams/${team}/berga/autopilot/rules`,
  })
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotSuggestRules', locale: 'pt-BR' }), {
    method: 'POST',
    path: `/teams/${team}/berga/autopilot/rules/suggest`,
    body: { locale: 'pt-BR' },
  })

  for (const bad of [
    { kind: 'autopilotAnswerRule', id: '../bad', revision: 1, decision: 'enable' },
    { kind: 'autopilotAnswerRule', id, revision: 1, decision: 'auto' },
  ]) {
    assert.throws(() => bergaRequest(team, bad as BergaOperation))
  }

  const rule = {
    id,
    kind: 'boundary',
    status: 'suggested',
    title: 'Hold billing changes',
    instruction: 'Mark tasks involving billing as needs_user.',
    evidence: [
      {
        sessionId: 'sess-1',
        at: '2026-12-13T12:00:00Z',
        text: 'Always ask me before touching billing.',
      },
    ],
    revision: 1,
    createdAt: '2026-12-13T12:00:00Z',
    updatedAt: '2026-12-13T12:00:00Z',
  }
  const parsedList = parseAutopilotRules({
    rules: [
      rule,
      { ...rule, id: 'ee'.repeat(32), evidence: [] },
      { ...rule, id: 'ff'.repeat(32), status: 'enabled', evidence: [] },
    ],
    maxEnabled: 12,
    memoryPaused: true,
  })

  assert.equal(parsedList.rules.length, 2)
  assert.equal(parsedList.rules[1]?.id, 'ff'.repeat(32))
  assert.deepEqual(parsedList.rules[1]?.evidence, [])
  assert.equal(parsedList.maxEnabled, 12)
  assert.equal(parsedList.memoryPaused, true)

  const parsedSuggest = parseAutopilotRulesSuggest({
    suggested: 1,
    rules: [rule],
    maxEnabled: 12,
    memoryPaused: false,
  })

  assert.equal(parsedSuggest.suggested, 1)
  assert.equal(parsedSuggest.rules[0]?.id, id)

  const parsedAnswer = parseAutopilotRuleAnswer({
    ok: true,
    rule: { ...rule, status: 'enabled', revision: 2, enabledAt: '2026-12-13T12:01:00Z' },
  })

  assert.equal(parsedAnswer.rule.status, 'enabled')
  assert.equal(parsedAnswer.rule.enabledAt, '2026-12-13T12:01:00Z')
  assert.throws(() => parseAutopilotRules({ rules: 'nope' }))
  assert.throws(() => parseAutopilotRuleAnswer({ ok: false, rule }))
})

test('rule IPC strips untrusted fields and refuses unsafe revisions on every decision', () => {
  const id = 'de'.repeat(32)

  for (const decision of ['dismiss', 'revoke', 'enable'] as const) {
    const op = {
      kind: 'autopilotAnswerRule' as const,
      id,
      decision,
      revision: 7,
      teamId: 'other',
      userId: 'other',
      evidence: ['private'],
      status: 'enabled',
    }

    assert.deepEqual(bergaRequest(team, op), {
      method: 'POST',
      path: `/teams/${team}/berga/autopilot/rules/${id}/answer`,
      body: { decision, revision: 7 },
    })
    for (const revision of [-1, 0, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', null]) {
      assert.throws(() => bergaRequest(team, { ...op, revision } as BergaOperation))
    }
  }
})

test('rule parsing keeps redacted active and closed receipts and omits private evidence pointers', () => {
  const at = '2026-12-13T12:00:00Z'
  const rule = {
    id: 'ab'.repeat(32),
    title: 'Check billing',
    instruction: 'Hold billing tasks for review.',
    kind: 'boundary',
    status: 'suggested',
    revision: 3,
    createdAt: at,
    updatedAt: at,
    evidence: [],
  }
  const quote = { sessionId: 'session', text: 'Always ask before billing.', at }
  const extra = { ...quote, hash: 'private hash', messageObjectId: 'private id' }
  const result = parseAutopilotRulesSuggest({
    suggested: -2,
    maxEnabled: -8,
    memoryPaused: 'false',
    rules: [
      { ...rule, evidence: [extra], teamId: 'private', userId: 'private', evidenceKey: 'private' },
      rule,
      { ...rule, status: 'enabled', id: 'bc'.repeat(32) },
      { ...rule, evidence: [null, {}, 'no', { ...quote, text: '  ' }] },
      ...[0, -2, 1.5, Number.MAX_SAFE_INTEGER + 1].map((revision) => ({
        ...rule,
        revision,
        evidence: [extra],
      })),
      { ...rule, status: 'unknown', evidence: [extra] },
    ],
  })

  assert.deepEqual(result, {
    suggested: 0,
    maxEnabled: 12,
    memoryPaused: false,
    rules: [
      { ...rule, evidence: [quote] },
      { ...rule, status: 'enabled', id: 'bc'.repeat(32) },
    ],
  })
  for (const status of ['dismissed', 'revoked', 'enabled']) {
    const receipt = { ok: true, rule: { ...rule, status } }

    assert.deepEqual(parseAutopilotRuleAnswer(receipt), receipt)
  }
  assert.throws(() => parseAutopilotRuleAnswer({ ok: true, rule }))
})

test('a tower row keeps who asked, its project and its pull requests, and drops what is unsafe', () => {
  const page = parseTower({
    items: [
      {
        sessionId: 's1',
        title: 'Ship',
        status: 'working',
        updatedAt: '2026-12-17T10:00:00Z',
        owned: true,
        requester: { userId: 'u1', name: 'Ana', avatarUrl: 'https://cdn.example/a.png' },
        project: { id: 'p1', name: 'Site' },
        prs: [
          { number: 12, state: 'merged', url: 'https://github.com/o/r/pull/12', repo: 'o/r' },
          { number: 13, state: 'open', url: 'http://github.com/o/r/pull/13' },
          { number: -1, state: 'open', url: 'https://github.com/o/r/pull/1' },
          { number: 14, state: 'draft', url: 'https://github.com/o/r/pull/14' },
        ],
      },
      {
        sessionId: 's2',
        title: 'Teammate',
        status: 'done',
        updatedAt: '2026-12-17T09:00:00Z',
        requester: { userId: 'u2', name: 'Duda', avatarUrl: 'http://plain.example/a.png' },
        project: { id: 'p2' },
      },
    ],
  })
  const [mine, theirs] = page.items

  assert.deepEqual(mine.requester, {
    userId: 'u1',
    name: 'Ana',
    avatarUrl: 'https://cdn.example/a.png',
  })
  assert.deepEqual(mine.project, { id: 'p1', name: 'Site' })
  assert.deepEqual(mine.prs, [
    { number: 12, state: 'merged', url: 'https://github.com/o/r/pull/12', repo: 'o/r' },
  ])
  assert.deepEqual(theirs.requester, { userId: 'u2', name: 'Duda' }, 'only https avatars')
  assert.equal(theirs.project, undefined, 'a project needs its name')
  assert.equal(theirs.prs, undefined)
})

test('a tower row from an older server has no requester, project or pull requests', () => {
  const [item] = parseTower({
    items: [{ sessionId: 's1', title: 'Old', status: 'working', updatedAt: '', owned: true }],
  }).items

  assert.equal(item.requester, undefined)
  assert.equal(item.project, undefined)
  assert.equal(item.prs, undefined)
})

test('the late mark and the unread pause are read from a new server and absent from an old one', () => {
  const old = {
    scheduleEnabled: true,
    paused: true,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    revision: 2,
  }
  const guards = {
    unreadPauseLimit: 0,
    unreadPauseDays: 7,
    pausedReason: 'unread_notices',
    pausedAt: '2026-12-20T12:00:00Z',
    pausedUnread: 5,
    lastScanDueAt: '2026-12-19T02:00:00Z',
  }
  const read = parseAutopilotSettings({ ...old, ...guards })

  for (const [key, value] of Object.entries(guards)) {
    assert.equal(read[key as keyof typeof read], value)
    assert.ok(!(key in parseAutopilotSettings(old)))
  }
  const odd = parseAutopilotSettings({
    ...old,
    unreadPauseLimit: 4,
    unreadPauseDays: 2,
    pausedReason: 'other',
  })

  assert.ok(!('unreadPauseLimit' in odd || 'unreadPauseDays' in odd || 'pausedReason' in odd))
  assert.deepEqual(parseAutopilotActivity({ entries: [] }), { entries: [], events: [] })
})

test('the unread limits travel only with a value the server accepts', () => {
  const save = (settings: Record<string, unknown>) =>
    bergaRequest(team, { kind: 'autopilotSetSettings', settings: { revision: 1, ...settings } })

  assert.deepEqual(save({ unreadPauseLimit: 0, unreadPauseDays: 1 }).body, {
    revision: 1,
    unreadPauseLimit: 0,
    unreadPauseDays: 1,
  })
  assert.throws(() => save({ unreadPauseLimit: 4 }))
  assert.throws(() => save({ unreadPauseDays: 0 }))
})

test('the monthly question is read whole and answered only with keep or pause', () => {
  const askedAt = '2026-12-22T12:00:00.000Z'
  const item = {
    key: `autopilot-review:${askedAt}`,
    kind: 'autopilot_review',
    title: 'Automatic checks',
    scans: 182,
    opened: 0,
    at: askedAt,
  }

  assert.deepEqual(parseAttention({ items: [item, { ...item, kind: 'later_kind' }] }), [item])
  assert.deepEqual(bergaRequest(team, { kind: 'autopilotReview', askedAt, decision: 'keep' }), {
    method: 'POST',
    path: `/teams/${team}/berga/autopilot/review`,
    body: { askedAt, decision: 'keep' },
  })
  for (const bad of [
    { askedAt, decision: 'delete' },
    { askedAt: 'soon', decision: 'keep' },
  ])
    assert.throws(() =>
      bergaRequest(team, { kind: 'autopilotReview', ...bad } as Parameters<typeof bergaRequest>[1]),
    )
})

test('only a running step may report a current usage hold', () => {
  const steps = [
    { status: 'running', usageHeld: true },
    { status: 'running' },
    { status: 'waiting', usageHeld: true },
    { status: 'completed', usageHeld: true },
    { status: 'running', usageHeld: 'true' },
  ]
  const [live, stopped] = parseTower({
    items: [],
    requests: [
      { id: 'one', status: 'running', steps },
      { id: 'two', status: 'stopped', steps },
    ],
  }).requests

  assert.equal(stepLabel(live!.steps[0]!), 'Usage limit reached')
  assert.deepEqual(
    live!.steps.map((step) => !!step.usageHeld),
    [true, false, false, false, false],
  )
  assert.equal(
    stopped!.steps.some((step) => step.usageHeld),
    false,
  )
})

test("a step's project is read only with its id and name", () => {
  const [request] = parseTower({
    items: [],
    requests: [
      {
        id: 'one',
        status: 'running',
        steps: [
          { project: { id: 'p1', name: 'Loja Aurora' } },
          { project: { id: 'p1', name: '  ' } },
          { project: 'Loja Aurora' },
          {},
        ],
      },
    ],
  }).requests

  assert.deepEqual(
    request!.steps.map((step) => step.project),
    [{ id: 'p1', name: 'Loja Aurora' }, undefined, undefined, undefined],
  )
})

test('reviewer evidence comes from the structured step, with only the exact reported model confirmed', () => {
  const requestedModel = 'reviewer-b'
  const request = parseTower({
    items: [],
    requests: [
      {
        id: 'r1',
        steps: [
          { reviewer: { requestedModel, confirmedModel: requestedModel } },
          {
            reviewer: { requestedModel, confirmedModel: 'other' },
            route: { model: requestedModel },
          },
          { route: { model: requestedModel } },
        ],
      },
    ],
  }).requests[0]!

  assert.deepEqual(request.steps[0]?.reviewer, { requestedModel, confirmedModel: requestedModel })
  assert.deepEqual(request.steps[1]?.reviewer, { requestedModel, confirmedModel: null })
  assert.equal(request.steps[2]?.reviewer, undefined)
})
