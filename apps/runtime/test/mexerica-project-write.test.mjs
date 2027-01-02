import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { saveStaged, stagedChanges, warningsOf } from '../image/mexerica/project-files/changes.mjs'
import { writablePart } from '../image/mexerica/project-files/names.mjs'
import { mexericaProjectFiles } from '../image/mexerica/project-files/server.mjs'

const redact = (text) => text.replaceAll('SECRET', '[REDACTED:x]')
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-project-write-')))
test.after(() => rmSync(scratch, { recursive: true, force: true }))

function project() {
  const root = mkdtempSync(join(scratch, 'p-'))
  const folders = {
    base: join(root, 'base'),
    saved: join(root, 'saved'),
    staging: join(root, 'staging'),
  }
  const put = (name, text) => {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), text)
  }

  put('base/shop/app.js', 'const rate = 10\n')
  put('base/shop/keys.js', 'const key = "SECRET"\n')
  put('outside/x.txt', 'outside\n')
  mkdirSync(folders.staging)
  const files = mexericaProjectFiles(folders.base, redact, { staging: folders.staging })

  return { root, folders, files, put }
}
const at = (repo, path, content = 'x\n') => ({ repo, path, content })
const read = (folder, name) => readFileSync(join(folder, name), 'utf8')

test('without a staging folder there is no way to write', () => {
  const { folders } = project()
  const files = mexericaProjectFiles(folders.base, redact)

  assert.equal(files.write_file, undefined)
  assert.equal(files.edit_file, undefined)
})

test('a change is prepared aside, read back, and the copy is not touched', () => {
  const { folders, files } = project()

  files.edit_file({ repo: 'shop', path: 'app.js', old_text: '10', new_text: '8' })
  files.write_file(at('shop', 'lib/new.js'))
  assert.match(files.read_file({ repo: 'shop', path: 'app.js' }), /rate = 8/)
  assert.equal(files.list_files({ repo: 'shop' }), 'app.js\nkeys.js\nlib/')
  assert.equal(files.search_text({ repo: 'shop', text: 'rate = 8' }), 'app.js:1: const rate = 8')
  assert.equal(read(folders.base, 'shop/app.js'), 'const rate = 10\n')
  assert.equal(existsSync(folders.saved), false)
})

test('git, hooks, keys, links and outside paths are never written nor listed', () => {
  const { root, folders, files } = project()

  symlinkSync(join(root, 'outside'), join(folders.base, 'shop', 'away'))
  symlinkSync(join(root, 'outside'), join(folders.staging, 'shop'))
  assert.throws(() => files.write_file(at('shop', 'away/x.txt')))
  rmSync(join(folders.staging, 'shop'))
  for (const path of [
    '.git/config',
    '.Git/hooks/pre-commit',
    '.husky/pre-commit',
    '.githooks/x',
    '.gitattributes',
    '.env',
    '.env.local',
    '.npmrc',
    '../x.txt',
    'a:b',
    'a.',
    'away/x.txt',
  ])
    assert.throws(() => files.write_file(at('shop', path)), path)
  assert.throws(() => files.write_file(at('..', 'x.txt')))
  assert.equal(read(root, 'outside/x.txt'), 'outside\n')
  assert.deepEqual(stagedChanges(folders), [])
})

test('a file with a covered secret is not changed, and a guess at it says nothing', () => {
  const { files } = project()

  for (const old_text of ['SECRET', 'wrong'])
    assert.throws(
      () => files.edit_file({ repo: 'shop', path: 'keys.js', old_text, new_text: 'y' }),
      /holds secrets/,
    )
  assert.throws(() => files.write_file(at('shop', 'keys.js')), /holds secrets/)
  assert.throws(() => files.write_file(at('shop', 'a.js', '[REDACTED:x]')), /covered secret/)
})

test('what runs commands or hides characters starts unticked, and the summary closes it', () => {
  const { folders, files } = project()
  const sensitive = [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/settings.json',
    '.codex/config.toml',
    '.mcp.json',
    '.vscode/tasks.json',
    '.envrc',
    '.github/workflows/x.yml',
    'package.json',
    'package-lock.json',
    'Cargo.lock',
    'Makefile',
    'Dockerfile',
    'run.sh',
    'vite.config.ts',
    'scripts/a.js',
  ]

  for (const path of sensitive) files.write_file(at('shop', path))
  files.write_file(at('shop', 'tool', '#!/usr/bin/env node\n'))
  files.write_file(at('shop', 'bidi.js', 'a \u202E b\n'))
  files.write_file(at('shop', 'plain.js'))
  const changes = stagedChanges(folders)

  assert.deepEqual(
    changes.filter((one) => one.ticked).map((one) => one.key),
    ['shop/plain.js'],
  )
  assert.deepEqual(changes.find((one) => one.key === 'shop/bidi.js').warnings, ['hidden'])
  assert.throws(() => files.write_file(at('shop', 'late.js')), /request is closed/)
})

test('a yes saves only what was shown, and a file changed meanwhile stays out', () => {
  const { folders, files, put } = project()

  files.write_file(at('shop', 'app.js', 'one\n'))
  files.write_file(at('shop', 'b.js', 'two\n'))
  files.write_file(at('shop', 'c.js', 'three\n'))
  files.write_file(at('shop', 'd.js', 'unticked\n'))
  const shown = new Map(stagedChanges(folders).map((one) => [one.key, one]))
  const yes = (key) => ({ key, shown: shown.get(key).shown, original: shown.get(key).original })

  put('saved/shop/app.js', 'changed meanwhile\n')
  writeFileSync(join(folders.staging, 'shop', 'c.js'), 'swapped after the summary\n')
  const result = saveStaged(folders, ['shop/app.js', 'shop/b.js', 'shop/c.js'].map(yes))

  assert.deepEqual(result, { saved: ['shop/b.js'], dropped: ['shop/app.js', 'shop/c.js'] })
  assert.equal(read(folders.saved, 'shop/app.js'), 'changed meanwhile\n')
  assert.equal(read(folders.saved, 'shop/b.js'), 'two\n')
  assert.equal(existsSync(join(folders.saved, 'shop', 'd.js')), false)
  assert.equal(read(folders.base, 'shop/app.js'), 'const rate = 10\n')
  assert.equal(existsSync(folders.staging), false)
})

test('neither a stale file nor another original passes a yes', () => {
  const { folders, files, put } = project()

  files.write_file(at('shop', 'app.js', 'one\n'))
  files.write_file(at('shop', 'b.js', 'two\n'))
  put('saved/shop/app.js', 'changed before the summary\n')
  const [app, b] = stagedChanges(folders)
  const result = saveStaged(folders, [
    { key: app.key, shown: app.shown, original: app.original },
    { key: b.key, shown: b.shown, original: app.original },
  ])

  assert.equal(app.stale, true)
  assert.deepEqual(result, { saved: [], dropped: ['shop/app.js', 'shop/b.js'] })
})

test('one request holds a limited number and size of files', () => {
  const { files } = project()

  assert.throws(() => files.write_file(at('shop', 'big', 'x'.repeat(2_000_001))), /too large/)
  for (let i = 0; i < 50; i++) files.write_file(at('shop', `f${i}`))
  assert.throws(() => files.write_file(at('shop', 'one-more')), /Too many files/)
})

test('whatever configures a tool or runs something starts unticked', () => {
  const careful = [
    'app/.agents/skills/a/SKILL.md',
    'app/.pi/extensions/x.ts',
    'app/.opencode/plugin/x.js',
    'app/opencode.json',
    'app/GEMINI.md',
    'app/.gemini/settings.json',
    'app/.cursor/rules/a.mdc',
    'app/lefthook.yml',
    'app/.gitlab-ci.yml',
    'app/.circleci/config.yml',
    'app/Jenkinsfile',
    'app/.devcontainer/devcontainer.json',
    'app/.idea/workspace.xml',
    'app/CMakeLists.txt',
    'app/bunfig.toml',
    'app/requirements.txt',
    'app/.anything-new',
    'app/.gitignore/x',
  ]
  const usual = ['app/.gitignore', 'app/web/.editorconfig', 'app/src/a.js', 'app/README.md']

  for (const key of careful) assert.deepEqual(warningsOf(key, null, 'x'), ['runs'], key)
  for (const key of usual) assert.deepEqual(warningsOf(key, null, 'x'), [], key)
})

test('characters that hide code are warned about, and an emoji is not', () => {
  const hiding = ['\r', '\u2028', '\u2029', '\uFE00', '\uFE0F', '\u{E0100}', '\u{E01EF}', '\u3164']
  for (const one of [
    ...hiding,
    '\u115F',
    '\u1160',
    '\uFFA0',
    '\u061C',
    '\u180E',
    '\u200B',
    '\u202E',
  ])
    assert.deepEqual(warningsOf('app/a.js', null, `// a${one}run()\n`), ['hidden'], escape(one))
  assert.deepEqual(warningsOf('app/a.js', null, 'ok ❤\uFE0F\r\nnext\r\n'), [])
})

test('a name with unseen or look-alike characters is no name', () => {
  for (const part of ['\u202Egpj.js', 'a\u200B.js', '.g\u200Cit', 'a\u3164', 'a\rb'])
    assert.equal(writablePart(part), false, escape(part))
  // Full width and other forms that fold into names treated with care.
  for (const part of [
    '\uFF0Egit',
    '\uFF0Eenv',
    'package.\uFF4Ason',
    'Ma\u212Aefile',
    '\uFF0Eclaude',
    'a\uFF0Fb',
  ])
    assert.equal(writablePart(part), false, escape(part))
  for (const part of ['cafe\u0301.md', '\uFF41.js', 'nota ❤\uFE0F.md'])
    assert.equal(writablePart(part), true, escape(part))
})
