import assert from 'node:assert/strict'
import test from 'node:test'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'

import { withGeminiOriginalPdf } from './gemini-original-pdf.ts'
import { originalPdfFixture } from './test-original-pdf.ts'

const route = {
  protocol: 'google-generate-content',
  savedFormat: 'openai-chat',
  provider: 'google',
  credentials: 'api-key',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-helium',
}
const grant = {
  projectId: 'fixture-project',
  countryCode: 'BR',
  credentialRevision: 'credential',
  termsRevision: 'terms',
  termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
  billing: 'declared-active',
} as const

async function fixture() {
  const found = await originalPdfFixture(route, 'generate-content')
  const profile = found.state.profile
  const observation = profile?.observation
  const access = observation?.access

  assert.ok(profile && observation && access)

  found.state.profile = {
    ...profile,
    observation: {
      ...observation,
      access: {
        ...access,
        project: grant.projectId,
        region: grant.countryCode,
      },
    },
  }

  return found
}

const noBody = () => assert.fail('an unapproved operation must not expose the PDF body')

test('Gemini prepares the selected PDF as inline data without hosted files, cache or tools', async () => {
  const { bytes, options, state } = await fixture()
  let checks = 0

  await withGeminiOriginalPdf(
    {
      ...options,
      googleAuthority: async () => {
        checks++

        return grant
      },
    },
    (body) => {
      assert.deepEqual(body.contents, [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: Buffer.from(bytes).toString('base64'),
              },
            },
            { text: options.prompt },
          ],
        },
      ])
      assert.ok(body.systemInstruction.parts[0].text)
      assert.doesNotMatch(
        JSON.stringify(body),
        /fixture-project|local-version|cachedContent|fileData|tools/u,
      )
    },
  )
  assert.equal(checks, 2)
  assert.equal(state.releases, 1)
})

test('Gemini refuses missing, inactive, mismatched or outdated authority before file access', async () => {
  for (const stale of [
    null,
    { ...grant, billing: 'verified-inactive' } as const,
    { ...grant, projectId: 'other-project' },
    { ...grant, credentialRevision: 'other-credential' },
    { ...grant, termsRevision: 'other-revision' },
    { ...grant, termsVersion: 'old-terms' },
  ]) {
    const { options, state } = await fixture()

    await assert.rejects(
      withGeminiOriginalPdf({ ...options, googleAuthority: async () => stale }, noBody),
      {
        code: 'unavailable',
      },
    )
    assert.equal(state.opens, 0)
  }
})

test('Gemini rechecks Google authority after reading and refuses after revocation', async () => {
  const { options, state } = await fixture()

  await assert.rejects(
    withGeminiOriginalPdf(
      { ...options, googleAuthority: async () => (state.opens ? null : grant) },
      noBody,
    ),
    { code: 'unavailable' },
  )
  assert.equal(state.opens, 1)
  assert.equal(state.releases, 1)
})
