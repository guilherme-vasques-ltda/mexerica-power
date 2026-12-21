import assert from 'node:assert/strict'
import test from 'node:test'

import { withClaudeOriginalPdf } from './claude-original-pdf.ts'
import { originalPdfFixture, pdfSelection as selection } from './test-original-pdf.ts'

const route = {
  protocol: 'anthropic-messages',
  savedFormat: 'anthropic-messages',
  provider: 'anthropic',
  credentials: 'api-key',
  baseUrl: 'https://api.anthropic.com/v1',
  model: 'claude-opus-5-5',
}
const fixture = () => originalPdfFixture(route, 'messages')
const noBody = () => assert.fail('a refused operation must not expose the PDF body')

test('Claude prepares one inline document with the same model, bytes and original page', async () => {
  const { bytes, options, state } = await fixture()
  const value = await withClaudeOriginalPdf(options, (body) => {
    assert.equal(body.model, route.model)
    assert.equal(body.messages[0].role, 'user')
    assert.deepEqual(body.messages[0].content[0], {
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: Buffer.from(bytes).toString('base64'),
      },
      citations: { enabled: true },
    })
    assert.deepEqual(body.messages[0].content.at(-1), { type: 'text', text: options.prompt })
    assert.doesNotMatch(
      JSON.stringify(body),
      /receipt|local-version|selected-file|cache_control|file_id/u,
    )

    return 'checked locally'
  })

  assert.equal(value, 'checked locally')
  assert.equal(state.opens, 1)
  assert.equal(state.releases, 1)
  await assert.rejects(withClaudeOriginalPdf(options, noBody), { code: 'consent_required' })
})

test('Claude blocks unapproved routes and revoked authority before opening a file', async () => {
  const { options, state } = await fixture()

  await assert.rejects(
    withClaudeOriginalPdf(
      { ...options, route: { ...route, baseUrl: 'https://proxy.invalid/v1' } },
      noBody,
    ),
    { code: 'unsupported' },
  )
  state.profile = null
  await assert.rejects(withClaudeOriginalPdf(options, noBody), { code: 'unavailable' })
  assert.equal(state.opens, 0)
})

test('Claude rejects a different account and observations without document proof', async () => {
  const { options, state } = await fixture()
  const access = options.access()
  const observation = access?.capability.observation

  assert.ok(access && observation)

  await assert.rejects(
    withClaudeOriginalPdf(
      { ...options, access: () => ({ ...access, account: 'another' }) },
      noBody,
    ),
    { code: 'unavailable' },
  )
  state.profile = {
    ...access.capability,
    observation: { ...observation, proofs: [] },
  }
  await assert.rejects(withClaudeOriginalPdf(options, noBody), { code: 'unavailable' })
  assert.equal(state.opens, 0)
})

test('Claude rejects a changed question for the same receipt before resolving the file', async () => {
  const { options, state } = await fixture()

  await assert.rejects(
    withClaudeOriginalPdf({ ...options, prompt: 'Different question' }, noBody),
    { code: 'consent_required' },
  )
  assert.equal(state.opens, 0)
})

test('Claude rejects a file that is no longer a valid unencrypted PDF', async () => {
  const { options, state } = await fixture()

  state.bytes = new TextEncoder().encode('%PDF-1.7\nThis is not a PDF')
  await assert.rejects(withClaudeOriginalPdf(options, noBody), { code: 'invalid_media' })
  assert.equal(state.releases, 1)
})

test('Claude rejects a cropped range before reading any source bytes', async () => {
  const { options, state } = await fixture()
  const selections = [{ ...selection, range: { ...selection.range, pageCount: 2 } }]

  await assert.rejects(withClaudeOriginalPdf({ ...options, selections }, noBody), {
    code: 'unsupported',
  })
  assert.equal(state.opens, 0)
})

test('Claude will not hand off bytes on cancellation or after authority changes', async () => {
  for (const abort of [false, true]) {
    const { options, controller, state } = await fixture()
    const resolve = async () => {
      const source = await options.resolve(options.scope, selection, options.signal)

      if (abort) controller.abort()
      else state.profile = null

      return source
    }

    await assert.rejects(
      withClaudeOriginalPdf({ ...options, resolve }, noBody),
      abort ? { name: 'AbortError' } : { code: 'unavailable' },
    )
    assert.equal(state.opens, 0)
    assert.equal(state.releases, 1)
  }
})
