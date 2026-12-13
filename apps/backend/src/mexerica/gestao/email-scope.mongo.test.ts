import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import { useEmail } from '@/lib/test/doubles/email'

const sent: { to: string; text: string }[] = []

useEmail({
  isEmailConfigured: () => true,
  sendEmail: (input) => {
    sent.push({ to: input.to, text: input.text })

    return Promise.resolve()
  },
})

const { consumeEmailOtp, requestEmailOtp, setupEmailOtpIndexes } = await import('@/lib/email-otp')

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const email = `owner.${randomBytes(5).toString('hex')}@example.com`
const later = () => new Date(Date.now() + 10 * 60_000)
const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? ''
const message = (label: string) => (code: string) => ({ subject: label, text: `${label} ${code}` })

describe.skipIf(!mongoEnabled)('codes for different purposes to the same address', () => {
  beforeAll(async () => {
    await connectDb()
    await setupEmailOtpIndexes()
  })

  afterAll(async () => {
    await db()
      .collection('email_otps')
      .deleteMany({ scope: { $in: ['link-1', 'gestao'] } })
    await closeDb()
  })

  test('a social-link code and a management code live side by side and each opens only its own door', async () => {
    await requestEmailOtp(
      email,
      '203.0.113.7',
      {},
      {
        id: 'link-1',
        expiresAt: later(),
        message: message('link'),
      },
    )
    await requestEmailOtp(
      email,
      '203.0.113.7',
      {},
      {
        id: 'gestao',
        kind: 'gestao',
        expiresAt: later(),
        message: message('gestao'),
      },
    )
    const link = codeIn(sent.find((mail) => mail.text.startsWith('link'))?.text ?? '')
    const gestao = codeIn(sent.find((mail) => mail.text.startsWith('gestao'))?.text ?? '')

    expect(link).toMatch(/^\d{6}$/)
    expect(gestao).toMatch(/^\d{6}$/)
    expect(
      await db()
        .collection('email_otps')
        .countDocuments({ scope: { $in: ['link-1', 'gestao'] } }),
    ).toBe(2)
    await expect(consumeEmailOtp(email, gestao, 'gestao', 'social-link')).rejects.toThrow()
    await expect(consumeEmailOtp(email, gestao, 'gestao', 'gestao')).resolves.toBeUndefined()
    await expect(consumeEmailOtp(email, link, 'link-1')).resolves.toBeUndefined()
  })

  test("one purpose's cooldown does not block the other", async () => {
    await requestEmailOtp(
      email,
      '203.0.113.8',
      {},
      {
        id: 'gestao',
        kind: 'gestao',
        expiresAt: later(),
        message: message('gestao'),
      },
    )
    await expect(
      requestEmailOtp(
        email,
        '203.0.113.8',
        {},
        {
          id: 'gestao',
          kind: 'gestao',
          expiresAt: later(),
          message: message('gestao'),
        },
      ),
    ).rejects.toThrow()
    await expect(
      requestEmailOtp(
        email,
        '203.0.113.8',
        {},
        {
          id: 'link-1',
          expiresAt: later(),
          message: message('link'),
        },
      ),
    ).resolves.toBeUndefined()
  })
})
