import { describe, expect, test } from 'bun:test'

import { actionTarget, allowsAction, nativeAction, parseTarget, permissionBasis } from './rule'

const read = (path?: string) => ({ kind: 'read_folder' as const, path })
const folder = { kind: 'read_folder' as const, target: '/Users/ana/Reports' }
const site = { kind: 'open_site' as const, target: 'example.com' }

describe('what a permission may name', () => {
  test('one folder by its full path', () => {
    expect(parseTarget('read_folder', ' /Users/ana/Reports/ ')).toBe('/Users/ana/Reports')
    expect(parseTarget('save_folder', 'c:\\Users\\ana\\Reports')).toBe('C:/Users/ana/Reports')
    expect(parseTarget('save_folder', '/workspace/out/daily')).toBe('/workspace/out/daily')
    expect(parseTarget('save_folder', '/Users/ana/Library/CloudStorage/Drive/Reports')).toBe(
      '/Users/ana/Library/CloudStorage/Drive/Reports',
    )
  })

  test.each([
    'Reports',
    '~/Reports',
    '/',
    '/Users',
    '/Users/ana',
    '/home/ana/',
    'C:\\',
    'C:\\Users\\ana',
    '/Users/ana/../..',
    '/Users/ana/.ssh',
    '/Users/ana/Reports/.git',
    '/Users/ana/Library/LaunchAgents',
    'C:\\Users\\ana\\AppData\\Roaming',
    '/etc/cron.d/jobs',
    '/usr/local/bin',
    '//server/share/reports',
    '/Users/ana/Re\nports',
  ])('never %p', (raw) => {
    expect(parseTarget('read_folder', raw)).toBeUndefined()
    expect(parseTarget('save_folder', raw)).toBeUndefined()
  })

  test('one public site by its exact name', () => {
    expect(parseTarget('open_site', 'Example.com')).toBe('example.com')
    expect(parseTarget('open_site', 'https://news.example.com/today?x=1')).toBe('news.example.com')
  })

  test.each([
    'localhost',
    'intranet',
    '127.0.0.1',
    '10.0.0.8',
    '169.254.169.254',
    '[::1]',
    'printer.local',
    '*.example.com',
    'example.com:8080',
    'https://user:pass@example.com',
    'ftp://example.com',
    'file:///etc/passwd',
    '',
  ])('never the site %p', (raw) => {
    expect(parseTarget('open_site', raw)).toBeUndefined()
  })
})

describe('what a permission lets through', () => {
  test('the folder and what is below it, by the real path', () => {
    expect(allowsAction(folder, read('/Users/ana/Reports/may.md'))).toBe(true)
    expect(allowsAction(folder, read('/Users/ana/Reports/2026/may.md'))).toBe(true)
  })

  test.each([
    undefined,
    '',
    'may.md',
    '/Users/ana/Reports',
    '/Users/ana/Reports2/may.md',
    '/Users/ana/Reports/../secret.md',
    '/Users/ana/secret.md',
    '/Users/ana/Reports/.env',
    '/Users/ana/Reports/.git/config',
  ])('never %p', (path) => {
    expect(allowsAction(folder, read(path))).toBe(false)
  })

  test('reading is not saving, and the other way around', () => {
    const path = '/Users/ana/Reports/may.md'

    expect(allowsAction(folder, { kind: 'save_folder', path })).toBe(false)
    expect(allowsAction({ ...folder, kind: 'save_folder' }, read(path))).toBe(false)
  })

  test('only the exact site', () => {
    expect(allowsAction(site, { kind: 'open_site', host: 'example.com' })).toBe(true)
    for (const host of ['www.example.com', 'example.com.evil.test', 'badexample.com', '127.0.0.1'])
      expect(allowsAction(site, { kind: 'open_site', host })).toBe(false)
  })
})

describe('which action a call is', () => {
  const call = (name: string, kind: string, rest = {}) => ({
    toolCallId: 't',
    title: 'x',
    name,
    kind,
    ...rest,
  })

  test('files by the real path alone, never the one the model wrote', () => {
    const rawInput = { file_path: '/Users/ana/Reports/link/a.md' }

    expect(nativeAction(call('Read', 'read', { rawInput, realPath: '/secret/a.md' }))).toEqual(
      read('/secret/a.md'),
    )
    expect(nativeAction(call('Write', 'edit', { rawInput }))).toEqual({
      kind: 'save_folder',
      path: undefined,
    })
  })

  test('sites by the address asked', () => {
    const fetchOf = (url: unknown) => nativeAction(call('WebFetch', 'fetch', { rawInput: { url } }))

    expect(fetchOf('https://Example.com/a')).toEqual({ kind: 'open_site', host: 'example.com' })
    expect(fetchOf('https://example.com@evil.test/')).toBeUndefined()
    expect(fetchOf('https://example.com:8443/')).toBeUndefined()
    expect(fetchOf(7)).toBeUndefined()
  })

  test('nothing for a command, another tool or a name that does not match its kind', () => {
    expect(nativeAction(call('Bash', 'execute', { realPath: '/a/b/c' }))).toBeUndefined()
    expect(nativeAction(call('mcp__x__Read', 'read', { realPath: '/a/b/c' }))).toBeUndefined()
    expect(nativeAction(call('Read', 'edit', { realPath: '/a/b/c' }))).toBeUndefined()
    expect(nativeAction(call('constructor', 'read', { realPath: '/a/b/c' }))).toBeUndefined()
  })
})

test('other instructions, another conversation or another computer is another basis', () => {
  const now = { messageTemplate: 'a', targetSessionId: 's', runtimeId: 'r' }

  expect(permissionBasis({ ...now })).toBe(permissionBasis(now))
  for (const change of [{ messageTemplate: 'b' }, { targetSessionId: 'z' }, { runtimeId: 'q' }])
    expect(permissionBasis({ ...now, ...change })).not.toBe(permissionBasis(now))
})

test('the files a Bot takes as its rules are read, never saved, alone', () => {
  const save = { ...folder, kind: 'save_folder' as const }
  const saves = (name: string) =>
    allowsAction(save, { kind: 'save_folder', path: `${folder.target}/${name}` })

  for (const name of [
    ...['CLAUDE.md', 'claude.MD', 'CLAUDE.local.md', 'AGENTS.md', 'sub/Agents.md'],
    ...['AGENT.md', 'HERMES.md', 'GEMINI.md'],
    ...['.claude/settings.json', '.CLAUDE/rules/x.md', 'sub/.claude/skills/a/SKILL.md'],
  ])
    expect(saves(name)).toBe(false)
  for (const name of ['may.md', 'sales-agents.md', 'CLAUDE.md.txt']) expect(saves(name)).toBe(true)
  expect(allowsAction(folder, read(`${folder.target}/CLAUDE.md`))).toBe(true)
  expect(actionTarget({ kind: 'save_folder', path: `${folder.target}/CLAUDE.md` })).toBeUndefined()
})

describe('what a card offers to allow for good', () => {
  test.each([
    ['/Users/ana/Reports/may.md', '/Users/ana/Reports'],
    ['C:\\Users\\ana\\Reports\\may.md', 'C:/Users/ana/Reports'],
    ['/Users/ana/may.md', undefined],
    ['/etc/hosts', undefined],
    ['/Users/ana/.ssh/config', undefined],
    ['/Users/ana/Reports/.env', undefined],
    [undefined, undefined],
  ])('the folder of %s', (path, target) => {
    const kind = 'save_folder' as const

    expect(actionTarget({ kind, path })).toEqual(target ? { kind, target } : undefined)
  })

  test('the exact site, never one of the local network', () => {
    const site = (host: string) => actionTarget({ kind: 'open_site', host })

    expect(site('news.example.com')).toEqual({ kind: 'open_site', target: 'news.example.com' })
    expect(site('localhost')).toBeUndefined()
    expect(site('192.168.0.1')).toBeUndefined()
  })
})
