// The shared table of cases (packages/redaction/src/cases.ts), run against what the window sends.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

import { REDACTION_CASES, caseProblems } from '../../../../../packages/redaction/src/cases.ts'

import { driveFolderFilter } from '../drive/contract.ts'

import { redactErrorEvent } from './errorEvent.ts'

import type { CaptureResult } from 'posthog-js'

const event = (name: string, properties: Record<string, unknown>) =>
  ({ uuid: 'u', event: name, properties }) as unknown as CaptureResult

describe('redactErrorEvent', () => {
  for (const c of REDACTION_CASES) {
    test(`${c.name} never leaves in an exception`, () => {
      const out = redactErrorEvent(
        event('$exception', {
          token: 'phc_project',
          $exception_list: [
            { type: 'Error', value: c.input, stacktrace: { frames: [{ filename: c.input }] } },
          ],
          $current_url: c.input,
        }),
      )
      const props = out?.properties as Record<string, unknown>
      const list = props.$exception_list as {
        value: string
        stacktrace: { frames: { filename: string }[] }
      }[]

      for (const text of [list[0].value, list[0].stacktrace.frames[0].filename, props.$current_url])
        assert.deepEqual(caseProblems(c, String(text)), [])
    })

    test(`${c.name} never leaves in a renderer_error`, () => {
      const out = redactErrorEvent(event('renderer_error', { message: c.input, source: 'chat' }))

      assert.deepEqual(caseProblems(c, String(out?.properties.message)), [])
      assert.equal(out?.properties.source, 'chat')
    })
  }

  test('keeps the project key PostHog needs to accept the event', () => {
    const out = redactErrorEvent(event('$exception', { token: 'phc_project', $exception_list: [] }))

    assert.equal(out?.properties.token, 'phc_project')
  })

  test('leaves product events and an empty event alone', () => {
    const props = { path: '/Users/ana/x' }

    assert.deepEqual(redactErrorEvent(event('chat_sent', props))?.properties, props)
    assert.equal(redactErrorEvent(null), null)
  })

  test('a pageview never carries a page title, and its addresses are cleaned', () => {
    const out = redactErrorEvent(
      event('$pageview', {
        token: 'phc_project',
        title: 'Conversa com maria@exemplo.com',
        $current_url: 'mexerica://chat?with=maria@exemplo.com',
        pathname: '/home/ana/notes',
        scope_kind: 'chat',
      }),
    )
    const props = out?.properties as Record<string, unknown>

    assert.equal('title' in props, false)
    assert.doesNotMatch(JSON.stringify(props), /maria@exemplo\.com|\/home\/ana/)
    assert.equal(props.scope_kind, 'chat')
    assert.equal(props.token, 'phc_project')
  })

  test('a pageview never carries the Drive folder a project opens', () => {
    const filter = encodeURIComponent(driveFolderFilter('Clientes/Aurora Confidencial'))
    const pathname = `/teams/team-a/drive/${filter}`
    const props = redactErrorEvent(
      event('$pageview', { $current_url: `https://app.example.test${pathname}?x=1`, pathname }),
    )?.properties as Record<string, unknown>

    assert.doesNotMatch(JSON.stringify(props), /Clientes|Aurora|Confidencial/)
    assert.equal(props.pathname, '/teams/team-a/drive/browse%3Afolder')
    assert.equal(props.$current_url, 'https://app.example.test/teams/team-a/drive/browse%3Afolder')
  })

  test('a pageview strips the full link payload including folder names and account IDs', () => {
    const path =
      '/teams/team-a/drive/' +
      encodeURIComponent('browse:link:["personal","owner","Contas/Projetos",null]')
    const eventData = redactErrorEvent(event('$pageview', { pathname: path }))

    assert.equal(eventData?.properties.pathname, '/teams/team-a/drive/browse%3Alink')
  })

  test('a pageview address keeps only the listed parameters', () => {
    const cases = [
      ['/teams/a/files?path=Example%2Fplan.pdf', '/teams/a/files'],
      ['/teams/a/browser?url=https%3A%2F%2Fexample.test%2Fx', '/teams/a/browser'],
      ['/teams/a/agent/s?artifact=one&version=2&new=x#part', '/teams/a/agent/s?version=2'],
      ['/teams/a/connectors?add-modal-opened=1', '/teams/a/connectors?add-modal-opened=1'],
      [
        'https://app.example.test/teams/a/home#a?version=2',
        'https://app.example.test/teams/a/home',
      ],
      ['/teams/a/home', '/teams/a/home'],
    ]

    for (const [address, expected] of cases) {
      const props = redactErrorEvent(
        event('$pageview', { $current_url: address, pathname: address }),
      )?.properties

      assert.equal(props?.$current_url, expected)
      assert.equal(props?.pathname, expected)
    }
  })

  test('posthog-js runs it on every event before sending', () => {
    const source = readFileSync(new URL('../../lib/analytics.ts', import.meta.url), 'utf8')

    assert.match(
      source,
      /before_send: \(event\) => skipPersonProcessing\(redactErrorEvent\(event\)\)/,
    )
  })
})
