import { describe, expect, test } from 'bun:test'

import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'

import { askedChanges } from './changes'
import { withFileChanges } from './request'
import { changesTitle } from '../../../../../packages/file-changes/src/title.ts'

const diff = (path: string, oldText: string | null, newText: string, _meta?: object) => ({
  type: 'diff',
  path,
  oldText,
  newText,
  ...(_meta ? { _meta } : {}),
})

describe('what a request changes in its files', () => {
  test('only the changed lines, with their surroundings and numbers', () => {
    const lines = Array.from({ length: 40 }, (_, at) => `line ${String(at + 1)}`)
    const after = lines.with(1, 'second').with(29, 'thirtieth')
    const [change] =
      askedChanges([diff('/w/a.txt', `${lines.join('\n')}\n`, `${after.join('\n')}\n`)]) ?? []

    expect(change).toMatchObject({ path: '/w/a.txt', status: 'modified' })
    expect(change?.patch.split('\n')).toEqual([
      '@@ -1,5 +1,5 @@',
      ' line 1',
      '-line 2',
      '+second',
      ' line 3',
      ' line 4',
      ' line 5',
      '@@ -27,7 +27,7 @@',
      ' line 27',
      ' line 28',
      ' line 29',
      '-line 30',
      '+thirtieth',
      ' line 31',
      ' line 32',
      ' line 33',
    ])
  })

  test('a new file, a deleted one and a lost final line break', () => {
    expect(
      askedChanges([
        diff('/w/new.txt', null, 'a\n'),
        diff('/w/empty.txt', null, ''),
        diff('/w/old.txt', 'b\n', '', { kind: 'delete' }),
        diff('/w/end.txt', 'c\n', 'c'),
      ]),
    ).toEqual([
      { path: '/w/new.txt', status: 'added', patch: '@@ -0,0 +1,1 @@\n+a' },
      { path: '/w/empty.txt', status: 'added', patch: '' },
      { path: '/w/old.txt', status: 'deleted', patch: '@@ -1,1 +0,0 @@\n-b' },
      {
        path: '/w/end.txt',
        status: 'modified',
        patch: '@@ -1,1 +1,1 @@\n-c\n+c\n\\ No newline at end of file',
      },
    ])
  })

  test("a moved file says where it was, and Codex's own diff stands in for a lost text", () => {
    expect(
      askedChanges([
        diff('/w/b.txt', 'a\n', 'a\n', { kind: 'update', previousPath: '/w/a.txt' }),
        diff('/w/c.txt', null, '', { kind: 'update', patch: '@@ -1 +1 @@\n-x\n+y\n' }),
      ]),
    ).toEqual([
      { path: '/w/b.txt', status: 'renamed', previousPath: '/w/a.txt', patch: '' },
      { path: '/w/c.txt', status: 'modified', patch: '@@ -1 +1 @@\n-x\n+y\n' },
    ])
  })

  test('one file that cannot be shown leaves the whole request without its files', () => {
    const good = diff('/w/a.txt', 'a\n', 'b\n')

    for (const bad of [
      { type: 'diff', path: '/w/b.txt' },
      diff('/w/same.txt', 'a\n', 'a\n'),
      diff('/w/\u202Etxt.exe', 'a\n', 'b\n'),
      diff('/w/raw.txt', null, '', { kind: 'update', patch: 'no hunk here' }),
    ])
      expect(askedChanges([good, bad])).toEqual([])
    expect(askedChanges([])).toBeUndefined()
    expect(askedChanges(undefined)).toBeUndefined()
  })
})

describe("a notice apart from the request, as Codex's", () => {
  const counted = (files: number) => diff('/w/a.txt', 'a\n', 'b\n', { kind: 'update', files })

  test('is believed only when it counts its files and brings them all', () => {
    expect(askedChanges([counted(1)], true)).toHaveLength(1)
    expect(askedChanges([counted(2)], true)).toEqual([])
    expect(askedChanges([diff('/w/a.txt', 'a\n', 'b\n', { kind: 'update' })], true)).toEqual([])
  })
})

describe('the request that carries them', () => {
  const changes = askedChanges([diff('/w/a.txt', 'a\n', 'b\n')])!
  const request = {
    sessionId: 's',
    toolCall: { toolCallId: 'c', title: UNNAMED, kind: 'edit' },
    options: [],
  }

  test('takes them from the earlier notice, with a title', () => {
    expect(withFileChanges(request, { fileChanges: changes }).toolCall).toMatchObject({
      title: 'Edit a.txt',
      changes,
    })
    expect(changesTitle([...changes, ...changes])).toBe('Edit 2 files')
  })

  test('stays as it came with no files, with an input of its own, or for a connector', () => {
    const own = {
      ...request,
      toolCall: { ...request.toolCall, rawInput: { file_path: '/w/a.txt' } },
    }

    expect(withFileChanges(request)).toBe(request)
    expect(withFileChanges(own, { fileChanges: changes })).toBe(own)
    expect(withFileChanges(request, { fileChanges: changes, mcpToolId: 'mcp__x__edit' })).toBe(
      request,
    )
  })

  test('its own diffs count alone, even when they cannot be shown', () => {
    const unreadable = { ...request, toolCall: { ...request.toolCall, diffs: [] } }

    expect(withFileChanges(unreadable, { fileChanges: changes })).toBe(unreadable)
    expect(withFileChanges(request, { fileChanges: [] })).toBe(request)
  })

  test('stays without a name when it also opens a folder to later writes', () => {
    const wide = { ...request, toolCall: { ...request.toolCall, grantRoot: true as const } }

    expect(withFileChanges(wide, { fileChanges: changes })).toBe(wide)
  })
})
