import { expect, mock, spyOn, test } from 'bun:test'

import * as database from '@/lib/db'
import * as preferences from '@/mexerica/area-preferences/store'
import * as availability from '@/mexerica/personal-notes/availability'

import { briefWords } from './brief-copy'
import { DEFAULT_PREFERENCES } from './brief-policy'
import { defaultDeps } from './brief-reads'
import { signalDraft } from './brief-signal-card'

import type { BriefSignal } from './brief-store'

const scope = { teamId: 'team', userId: 'owner' }
const now = new Date('2027-01-08T12:00:00Z')
const startsAt = new Date('2027-01-08T12:10:00Z')
const signal: BriefSignal = {
  ...scope,
  key: 'cal:account:event',
  source: 'calendar',
  kind: 'meeting',
  consentRevision: 1,
  receivedAt: now,
  updatedAt: now,
  expiresAt: startsAt,
  startsAt,
}

test('a trigger name alone never looks up past notes, and a verified title stays with this meeting', async () => {
  const meetingPrep = mock(() => Promise.resolve({ bullets: ['Cost agreed'] }))
  const read = (meetingTitle?: string, status: 'ok' | 'paused' = 'ok') =>
    signalDraft(signal, {
      scope,
      preferences: { ...DEFAULT_PREFERENCES, calendar: true },
      revisions: { calendar: 1, email: 0, git: 0 },
      now,
      words: briefWords('en'),
      deps: {
        ...defaultDeps,
        trigger: () =>
          Promise.resolve({
            status,
            meetingTitle,
            name: 'Payroll',
            configRevision: 1,
            filter: 'abc',
          }),
        meetingPrep,
      },
    })

  expect((await read())?.detail).not.toContain('Cost agreed')
  await read('  ')
  await read('Atlas', 'paused')
  expect(meetingPrep).not.toHaveBeenCalled()
  expect((await read('Atlas'))?.detail).toContain('Cost agreed')
  expect(meetingPrep).toHaveBeenCalledWith(scope, 'Atlas')
})

const readRecap = () => defaultDeps.meetingPrep!(scope, 'Atlas')

test('Notes must still be enabled for the owner when a recap is returned', async () => {
  const enabled = spyOn(availability, 'personalNotesEnabled').mockReturnValue(false)
  const allowed = spyOn(preferences, 'personalAreaEnabled').mockResolvedValue(false)
  const cursor = {
    sort: () => cursor,
    limit: () => cursor,
    toArray: () =>
      Promise.resolve([{ noteId: '1', title: 'Atlas', body: 'Cost agreed', updatedAt: now }]),
  }
  const find = mock(() => cursor)
  const db = spyOn(database, 'db').mockReturnValue({ collection: () => ({ find }) } as never)

  try {
    expect(await readRecap()).toEqual({ bullets: [] })
    expect(allowed).not.toHaveBeenCalled()
    enabled.mockReturnValue(true)
    expect(await readRecap()).toEqual({ bullets: [] })
    expect(allowed).toHaveBeenCalledWith(scope, 'notes')
    expect(find).not.toHaveBeenCalled()
    allowed.mockResolvedValueOnce(true)
    expect(await readRecap()).toEqual({ bullets: [] })
    expect(find).toHaveBeenCalledTimes(1)
    allowed.mockResolvedValue(true)
    expect((await readRecap()).bullets[0]).toContain('Cost agreed')
  } finally {
    enabled.mockRestore()
    allowed.mockRestore()
    db.mockRestore()
  }
})
