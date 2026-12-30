import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { before, beforeEach, mock, test } from 'node:test'

const HOUR = 3_600_000
const shown: string[] = []
const called: string[] = []
let gate: typeof import('./notice-gate.ts')
let calendly: typeof import('./calendly-notices.ts')

class FakeNotification {
  static readonly isSupported = () => true
  readonly title: string
  constructor(options: { title: string }) {
    Object.assign(this, options)
    const { title } = options

    this.title = title
  }
  on() {}
  show() {
    shown.push(this.title)
  }
}

before(async () => {
  mock.module('electron', {
    namedExports: { Notification: FakeNotification },
  })
  mock.module('./notice-silence.ts', { namedExports: { refreshNoticeSilence: async () => {} } })
  mock.module('./clock-format.ts', {
    namedExports: { clockSettings: async () => ({ format: '24h', system: 'h23' }) },
  })
  mock.module('../main/deep-links.ts', { namedExports: { openAppPath: async () => {} } })
  mock.module('../main/i18n.ts', {
    namedExports: { t: (text: string) => text, activeLocaleCode: () => 'en' },
  })
  mock.module('../atlas/client.ts', {
    namedExports: {
      call: async (method: string, path: string) => {
        called.push(`${method} ${path}`)

        return {
          notices: [
            {
              id: 'n1',
              teamId: 'team-a',
              accountId: 'account-a',
              kind: 'booked',
              eventName: 'Intro',
              guest: 'Ana',
              start: '2026-12-23T12:00:00.000Z',
              previousStart: null,
              timezone: null,
              createdAt: '2026-12-22T12:00:00.000Z',
            },
          ],
        }
      },
    },
  })
  gate = await import('./notice-gate.ts')
  calendly = await import('./calendly-notices.ts')
})
beforeEach(() => {
  shown.length = 0
  called.length = 0
  gate.setSilencedUntil(null)
})

const inMs = (ms: number) => new Date(Date.now() + ms).toISOString()
const opens = (kind: Parameters<typeof gate.openNotice>[0]) =>
  gate.openNotice(kind, { title: kind }) !== null

test('a silence holds every notice except a Bot waiting and account security', () => {
  gate.setSilencedUntil(inMs(HOUR))
  for (const kind of ['finished', 'failed', 'mention', 'computer', 'other'] as const)
    assert.equal(opens(kind), false, kind)
  assert.equal(opens('needs_you'), true)
  assert.equal(opens('security'), true)
})

test('a silence that ended rings again with nobody turning it off', () => {
  gate.setSilencedUntil(inMs(-1))
  assert.equal(opens('finished'), true)
})

test('a silenced booking notice is marked seen, so it does not come back at the end', async () => {
  gate.setSilencedUntil(inMs(HOUR))
  await calendly.announceCalendlyNotices()
  assert.deepEqual(shown, [])
  assert.ok(called.includes('POST /mexerica-calendly/notices/seen'))
  gate.setSilencedUntil(null)
  await calendly.announceCalendlyNotices()
  assert.deepEqual(shown, ['New Calendly booking'])
})

test('no system notification is raised outside the gate', () => {
  const allowed = [
    'electron/mexerica/notice-gate.ts',
    // The person just asked to turn notifications on: this one raises the system prompt.
    'electron/main/notification-permission.ts',
    // Says the microphone is on after the person's own shortcut; it has no sound.
    'src/mexerica/voice/GlobalDictationHost.tsx',
  ]
  const root = new URL('../../', import.meta.url)
  const raising = globSync('{electron,src}/**/*.{ts,tsx}', { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !/\.test\.tsx?$/.test(file))
    .filter((file) =>
      /new (?:electron\.)?Notification\(/.test(readFileSync(new URL(file, root), 'utf8')),
    )

  assert.deepEqual(raising.sort(), allowed.sort())
})

test('system notices keep the language and hide credentials and email', () => {
  const options = {
    title: 'Reunião com ana@example.com',
    body: 'Bearer abcdef123456',
    subtitle: 'token ghp_ABCdef0123456789',
  }
  const notice = gate.openNotice('other', options)

  assert.equal(notice?.title, 'Reunião com [redacted_email]')
  assert.equal(notice?.body, 'Bearer [redacted]')
  assert.equal(notice?.subtitle, 'token [redacted_key]')
  assert.equal(options.title, 'Reunião com ana@example.com')
})
