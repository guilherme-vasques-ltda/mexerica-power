import assert from 'node:assert/strict'
import { test } from 'node:test'

import { friendlyComputerName } from '../computers/computer-name.ts'

import { activityAction, activitySentence, activityStatus, requesterLabel } from './activityText.ts'

test('each recorded command becomes a kind and a plain sentence', () => {
  const cases: [string, string, string][] = [
    [
      '[browser] open https://www.capy.ai/docs',
      'browser',
      'opened a website in the browser (capy.ai)',
    ],
    [
      '[browser] navigate tab=2 https://example.com',
      'browser',
      'opened a website in the browser (example.com)',
    ],
    ['[browser] open not-a-url', 'browser', 'opened a website in the browser'],
    ['[browser] eval tab=2 (async()=>{return 1})()', 'browser', 'used the browser'],
    ['[browser] fill tab=1 #email <- notes/a.txt', 'browser', 'filled in a form in the browser'],
    ['[browser] phone dock', 'browser', 'looked at a page in the browser'],
    ['local_browser', 'browser', 'used the browser'],
    ['[computer-use] get_guide {}', 'computer', 'checked how to use the computer'],
    [
      '[computer-use] tool=list_apps category=observation target=redacted',
      'computer',
      'looked at the open apps',
    ],
    [
      '[computer-use] tool=screenshot category=observation target=redacted',
      'computer',
      'looked at the screen',
    ],
    [
      '[computer-use] tool=click category=input target=redacted',
      'computer',
      'clicked or typed on the computer',
    ],
    [
      '[computer-use] tool=launch_app category=app target=redacted',
      'computer',
      'opened an app on the computer',
    ],
    [
      '[computer-use] tool=js category=script target=redacted characters=12',
      'computer',
      'controlled the computer',
    ],
    ['[computer-use] chrome_read [REDACTED]', 'computer', 'controlled the computer'],
    ['vault_list', 'vault', 'checked the Vault list'],
    ['vault_get alice/note', 'vault', 'used an item from the Vault'],
    ['local_upload "/tmp/report.pdf"', 'files', 'copied a file from this computer'],
    ['local_download --overwrite "/tmp/a.csv"', 'files', 'saved a file on this computer'],
    ['git status', 'terminal', 'ran a command in the terminal'],
    ['', 'terminal', 'ran a command in the terminal'],
  ]

  for (const [command, kind, text] of cases) {
    const sentence = activitySentence({ command, outcome: 'ok' }, 'Mike')

    assert.equal(sentence.kind, kind, command)
    assert.equal(sentence.text, `The Agent Mike ${text}`, command)
  }
})

test('a sentence never shows the raw command or its arguments', () => {
  const secret = '[browser] eval tab=2 document.cookie'

  assert.doesNotMatch(activitySentence({ command: secret, outcome: 'ok' }).text, /cookie|eval/)
  assert.doesNotMatch(
    activitySentence({ command: 'vault_get alice/github-token', outcome: 'ok' }).text,
    /alice|github/,
  )
  assert.equal(activityAction('curl https://example.com').kind, 'terminal')
})

test('what did not run is told as a request, by an unnamed Bot when the Bot is unknown', () => {
  assert.equal(
    activitySentence({
      command: '[computer-use] tool=list_apps category=observation',
      outcome: 'rejected',
    }).text,
    'An Agent asked to see the open apps',
  )
  assert.equal(
    activitySentence({ command: 'vault_list', outcome: 'unknown' }, '  ').text,
    'An Agent asked to check the Vault list',
  )
})

const status = (outcome: Parameters<typeof activityStatus>[0]['outcome'], extra = {}) =>
  activityStatus({ outcome, exitCode: null, reason: null, ...extra })

test('activityStatus says the result in words', () => {
  assert.deepEqual(status('ok', { exitCode: 0 }), { label: 'Done', tone: 'success' })
  assert.deepEqual(status('ok'), { label: 'Done', tone: 'success' })
  assert.deepEqual(status('ok', { exitCode: 2 }), {
    label: 'Finished with an error',
    tone: 'warning',
  })
  assert.deepEqual(status('ok', { reason: 'browser_error' }), {
    label: 'Finished with an error',
    tone: 'warning',
  })
  assert.deepEqual(status('timeout'), { label: 'Not done: it took too long', tone: 'error' })
  assert.deepEqual(status('device_offline'), {
    label: 'Not done: the computer was offline',
    tone: 'error',
  })
  assert.deepEqual(status('rejected'), { label: 'Not done: no permission', tone: 'neutral' })
  assert.deepEqual(status('rejected', { reason: 'device_unavailable' }), {
    label: 'Not done: the computer was not available',
    tone: 'neutral',
  })
  assert.deepEqual(status('rejected', { reason: 'not_team_member' }), {
    label: 'Not done: no longer in the team',
    tone: 'neutral',
  })
  assert.deepEqual(status('error', { reason: 'unsupported' }), {
    label: 'Not done: the app needs an update',
    tone: 'error',
  })
  assert.deepEqual(status('error', { reason: 'dispatch_failed' }), {
    label: 'Not done: something failed',
    tone: 'error',
  })
  assert.deepEqual(status('unknown'), { label: 'No details', tone: 'neutral' })
})

test('requesterLabel names who asked without the word Trigger', () => {
  assert.equal(requesterLabel('user', true), 'You')
  assert.equal(requesterLabel('user', false), 'Someone on your team')
  assert.equal(requesterLabel('trigger', false), 'An automatic rule')
  assert.equal(requesterLabel('automation', false), 'A scheduled job')
  assert.equal(requesterLabel('database-alert', false), 'A database alert')
})

test('friendlyComputerName reads a network name as words and keeps a typed name', () => {
  assert.equal(friendlyComputerName('MacBook-Pro-de-Ana.local'), 'MacBook Pro de Ana')
  assert.equal(friendlyComputerName('Anas-MacBook-Air.local'), 'Anas MacBook Air')
  assert.equal(friendlyComputerName('DESKTOP-4F2K9QZ'), 'DESKTOP 4F2K9QZ')
  assert.equal(friendlyComputerName('studio_mac.lan'), 'studio mac')
  assert.equal(friendlyComputerName('Ana’s laptop'), 'Ana’s laptop')
  assert.equal(friendlyComputerName('Mac-mini da sala'), 'Mac-mini da sala')
  assert.equal(friendlyComputerName('workstation'), 'workstation')
  assert.equal(friendlyComputerName('.local'), '.local')
})
