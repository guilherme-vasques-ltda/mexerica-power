import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'bun:test'

import { getSystemPrompt, renderPromptTemplate } from './system-prompt'

describe('renderPromptTemplate', () => {
  it('renders provided variables and empties unknown placeholders', () => {
    const out = renderPromptTemplate('test.md', 'Budget {{max_output_tokens}} tokens{{unknown}}.', {
      max_output_tokens: 32000,
    })

    expect(out).toBe('Budget 32000 tokens.')
  })

  it('is not fooled by the variable name appearing as prose', () => {
    // The regression this guards: the prompt text mentions the variable in
    // prose but the {{placeholder}} itself is gone, so the model never sees
    // its output budget. renderPromptTemplate logs an error in that case —
    // here we only assert the render itself leaves prose intact.
    const out = renderPromptTemplate(
      'test.md',
      'Respect max_output_tokens at all times.',
      { max_output_tokens: 32000 },
      ['max_output_tokens'],
    )

    expect(out).toBe('Respect max_output_tokens at all times.')
  })
})

describe('vendored prompt files', () => {
  it('system prompt renders with no placeholders left', async () => {
    const resolved = await getSystemPrompt('en')

    expect(resolved.prompt).not.toContain('{{')
    expect(resolved.prompt.length).toBeGreaterThan(1000)
  })

  // The moved S3 and IAM rules apply only once the agent loads the aws skill, so its
  // description has to name those cases.
  it('the aws skill description names the cases moved into it', () => {
    const skill = readFileSync(
      new URL('./builtin-skills/skills/aws/SKILL.md', import.meta.url),
      'utf8',
    )
    const description = skill.match(/^description: (.*)$/m)?.[1] ?? ''

    expect(description).toContain('/s3-buckets/')
    expect(description).toContain('AccessDenied on the BYOC role')
  })

  it('includes OTP guidance', async () => {
    const { prompt } = await getSystemPrompt('en')

    expect(prompt).toContain('OTP / 2FA')
    expect(prompt).toContain('have the user enter it directly in the service')
    expect(prompt).toContain('Never ask them to send the code to you in chat or on a decision card')
  })
})
