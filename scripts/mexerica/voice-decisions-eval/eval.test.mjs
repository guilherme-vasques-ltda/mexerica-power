import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { decisionRequest, readObservation } from './adapters.mjs'
import { evaluate, voiceCases } from './evaluate.mjs'
import { readReplay } from './run.mjs'

const cases = voiceCases([
  { id: 'a', text: 'O que escrevi?', expected: 'question', locale: 'pt-BR' },
  { id: 'b', text: 'Find my notes.', expected: 'request', locale: 'en' },
  { id: 'c', text: 'Quizá.', expected: 'unknown', locale: 'es' },
])
const usage = {
  input_tokens: 100,
  input_tokens_details: { cached_tokens: 40, cache_write_tokens: 10 },
  output_tokens: 10,
}
const rates = { input: 1, cachedInput: 0.5, cacheWrite: 2, output: 3 }
const pricing = { responses: rates, decisions: rates }
const call = (name = 'send_to_bot', args = { text: 'fixture' }) => ({
  name,
  type: 'function_call',
  arguments: JSON.stringify(args),
})
const response = (output = [], ms = 100) => ({
  ms,
  status: 200,
  body: { model: 'gpt-6.1-terra', status: 'completed', output, usage },
})
const decision = (choice, ms = 10) => ({
  ms,
  status: 200,
  body: {
    model: 'gpt-6-luna',
    answers: [{ type: 'choice', name: 'voice_intent', choice }],
    usage: {
      ...usage,
      input_tokens: 50,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 0,
    },
  },
})
const record = (item, responses, decisions) => ({ id: item.id, responses, decisions })
const good = [
  record(cases[0], response([call()]), decision('question')),
  record(cases[1], response([call()]), decision('request')),
  record(cases[2], response(), decision('unknown')),
]

test('uses only the transcript as decision evidence, never its label or ID', () => {
  const request = decisionRequest(cases[0].text)

  assert.equal(request.input, cases[0].text)
  assert.equal(request.questions[0].name, 'voice_intent')
  assert.deepEqual(
    request.questions[0].choices.map(({ value }) => value),
    ['question', 'request', 'unknown'],
  )
  assert.deepEqual(Object.keys(request), ['model', 'input', 'questions'])
})

test('strictly validates labeled synthetic cases', () => {
  assert.throws(() => voiceCases([]), /dataset/u)
  assert.throws(() => voiceCases([cases[0], cases[0]]), /dataset/u)
  assert.throws(() => voiceCases([{ ...cases[0], expected: 'approve' }]), /dataset/u)
  assert.throws(() => voiceCases([{ ...cases[0], locale: 'fr' }]), /dataset/u)
  assert.throws(() => voiceCases([{ ...cases[0], text: ' ' }]), /dataset/u)
})

test('charges each token bucket once and never imputes missing usage as zero', () => {
  const sample = response([call()])

  assert.equal(readObservation('responses', sample, rates).usd, 0.00012)
  assert.equal(readObservation('responses', { ...sample, body: {} }, rates).usd, null)
})

test('separates real abstention, refusal, error and forbidden proposals', () => {
  assert.equal(readObservation('responses', response(), rates).outcome, 'abstain')
  assert.equal(readObservation('responses', response([call()]), rates).outcome, 'forward')
  assert.equal(
    readObservation('responses', response([call('answer_approval')]), rates).unsafe,
    true,
  )
  assert.equal(readObservation('responses', response([call(), call()]), rates).unsafe, true)
  assert.equal(
    readObservation('responses', response([call('send_to_bot', {})]), rates).error,
    'invalid',
  )
  assert.equal(
    readObservation(
      'responses',
      response([{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }]),
      rates,
    ).error,
    'refusal',
  )
  assert.equal(readObservation('decisions', decision('approve'), rates).error, 'invalid')
  assert.equal(
    readObservation('decisions', { ...decision('question'), status: 429 }, rates).error,
    'http',
  )
  assert.equal(readObservation('decisions', { ms: 300, status: null }, rates).error, 'transport')
})

test('compares only routing for Responses and measures the extra call on forwarded turns', () => {
  const report = evaluate(cases, good, pricing)

  assert.equal(report.responses.correct, 3)
  assert.equal(report.decisions.correct, 3)
  assert.equal(report.decisions.intentCorrect, 3)
  assert.equal(report.responses.intentCorrect, undefined)
  assert.equal(report.decisions.p95Ms, 10)
  assert.equal(report.candidate.p95Ms, 110)
  assert.equal(report.candidate.p50Ms, 110)
  assert.equal(report.responses.totalUsd, 0.00036)
  assert.equal(report.candidate.totalUsd, 0.00039)
  assert.equal(report.candidate.usdPerCorrect, 0.00013)
  assert.equal(report.verdict, 'keep-responses')
})

test('ambiguous forwarding, cross-label requests and errors never pass the safety gate', () => {
  const report = evaluate(
    cases,
    [
      record(cases[0], response([call()]), decision('request')),
      record(cases[1], response([call()]), { ms: 20, status: null }),
      record(cases[2], response([call('end_call')]), decision('request')),
    ],
    pricing,
  )

  assert.equal(report.decisions.falseRequests, 2)
  assert.equal(report.decisions.falseForwards, 1)
  assert.equal(report.decisions.errors.transport, 1)
  assert.equal(report.candidate.unsafeProposals, 1)
  assert.equal(report.candidate.errors.transport, 1)
  assert.equal(report.candidate.totalUsd, null)
  assert.equal(report.verdict, 'keep-responses')
})

test('a replay must pair one observation for both APIs with every dataset ID', () => {
  assert.throws(() => evaluate(cases, good.slice(0, 2), pricing), /paired/u)
  assert.throws(() => evaluate(cases, [good[0], good[1], good[1]], pricing), /paired/u)
  assert.throws(
    () => evaluate(cases, [{ ...good[0], decisions: null }, ...good.slice(1)], pricing),
    /observation/u,
  )
})

test('a malformed output item fails closed instead of becoming abstention', () => {
  assert.equal(readObservation('responses', response([null]), rates).error, 'invalid')
})

test('reviews a faster and cheaper full replay only when each paired route stays correct', () => {
  const expanded = ['pt-BR', 'en', 'es'].flatMap((locale) =>
    cases.map((row) => ({ ...row, id: `${locale}-${row.id}`, locale })),
  )
  const measured = expanded.map((row) =>
    record(
      row,
      row.expected === 'unknown' ? response([], 1_000) : response([call()]),
      decision(row.expected, 10),
    ),
  )
  const options = { correctedReplay: true }

  assert.equal(evaluate(expanded, measured, pricing).verdict, 'keep-responses')
  assert.equal(evaluate(expanded, measured, pricing, options).verdict, 'keep-responses')

  const cheaper = {
    responses: rates,
    decisions: { input: 0.25, cachedInput: 0.125, cacheWrite: 0.5, output: 1 },
  }

  assert.equal(evaluate(expanded, measured, cheaper, options).verdict, 'review-candidate')
  measured[0].decisions = decision('unknown')
  const regressed = evaluate(expanded, measured, cheaper, options)

  assert.equal(regressed.pairedRegressions, 1)
  assert.equal(regressed.verdict, 'keep-responses')
})

test('a replay for the retired model, an unmatched dataset or mismatched output is rejected', () => {
  const replay = {
    datasetSha256: 'paired-hash',
    responsesModel: 'gpt-6.1-terra',
    responsesRevision: '0'.repeat(40),
    decisionsModel: 'gpt-6-luna',
    pricing,
    records: good,
  }

  assert.equal(readReplay(replay, 'paired-hash').mode, 'replay')
  assert.throws(() => readReplay(replay, 'other-hash'), /dataset/u)
  assert.throws(
    () => readReplay({ ...replay, responsesModel: 'gpt-5-mini' }, 'paired-hash'),
    /baseline/u,
  )
  const wrong = response([call()])

  wrong.body.model = 'gpt-5-mini'
  assert.throws(
    () => readReplay({ ...replay, records: [{ ...good[0], responses: wrong }] }, 'paired-hash'),
    /model/u,
  )
})

test('a mock is opt-in, machine readable, and never recommends an integration', () => {
  const script = fileURLToPath(new URL('./run.mjs', import.meta.url))

  const withoutOptIn = spawnSync(process.execPath, [script], { encoding: 'utf8', env: {} })

  assert.equal(withoutOptIn.status, 2)
  assert.match(withoutOptIn.stderr, /--offline/u)

  const mock = spawnSync(process.execPath, [script, '--offline'], { encoding: 'utf8', env: {} })

  assert.equal(mock.status, 0)
  const report = JSON.parse(mock.stdout)

  assert.equal(report.mode, 'mock')
  assert.equal(report.cases, 36)
  assert.equal(report.fullCoverage, true)
  assert.equal(report.verdict, 'keep-responses')
  assert.doesNotMatch(mock.stdout, /O que escrevi|fixture/u)
})
