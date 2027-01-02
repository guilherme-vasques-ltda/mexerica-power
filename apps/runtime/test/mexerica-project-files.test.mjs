import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  cpSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { stageSecretRule } from '../../desktop/local-runtime/mexerica/secret-rule.mjs'
import { mexericaProjectFiles, PROJECT_TOOLS } from '../image/mexerica/project-files/server.mjs'
import {
  mexericaProjectCopy,
  mexericaProjectFilesListed,
  mexericaProjectFiles as addServer,
} from '../image/mexerica/project-files/turn.mjs'

const SECRET = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-project-files-')))
test.after(() => rmSync(scratch, { recursive: true, force: true }))

const staged = join(scratch, 'staged')
stageSecretRule(staged)
cpSync(
  fileURLToPath(new URL('../image/mexerica/project-files/names.mjs', import.meta.url)),
  join(staged, 'names.mjs'),
)
cpSync(
  fileURLToPath(new URL('../image/mexerica/project-files/server.mjs', import.meta.url)),
  join(staged, 'server.mjs'),
)
const { redact } = await import(join(staged, 'secret-rule.mjs'))

function copyOfProject() {
  const root = mkdtempSync(join(scratch, 'copy-'))
  const put = (name, text) => {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), text)
  }

  put('shop/src/app.js', 'const word = 1\n')
  put('shop/config.js', `const token = '${SECRET}'\n`)
  put('shop/.env', 'PLANTED=word\n')
  put('shop/.claude/settings.json', '{"word":1}\n')
  put('outside.txt', 'OUTSIDE word\n')
  symlinkSync(join(root, 'outside.txt'), join(root, 'shop', 'shortcut.txt'))
  linkSync(join(root, 'outside.txt'), join(root, 'shop', 'hard.txt'))

  return { root, files: mexericaProjectFiles(root, redact) }
}

const refused = (run) => assert.throws(run, /Only the files|no such file|ELOOP/)

test('reads the project, with secrets covered', () => {
  const { files } = copyOfProject()

  assert.match(files.read_file({ repo: 'shop', path: 'src/app.js' }), /const word = 1/)
  assert.match(files.read_file({ repo: 'shop', path: 'config.js' }), /REDACTED/)
  assert.doesNotMatch(files.read_file({ repo: 'shop', path: 'config.js' }), /a1B2c3D4/)
  assert.equal(files.search_text({ repo: 'shop', text: SECRET }), 'Nothing found.')
})

test('refuses .env, engine settings, git, other names of a file and anything outside', () => {
  const { files } = copyOfProject()

  for (const path of [
    '.env',
    '.ENV',
    '.claude/settings.json',
    '.Git/config',
    'GIT~1/config',
    'src/app.js:stream',
    'src/app.js.',
    '../outside.txt',
    '/etc/hosts',
    'src\\app.js',
    'shortcut.txt',
    'hard.txt',
  ])
    refused(() => files.read_file({ repo: 'shop', path }))
  refused(() => files.read_file({ repo: '..', path: 'outside.txt' }))
  refused(() => files.read_file({ repo: '.', path: 'outside.txt' }))
})

test('the list and the search never name what is closed', () => {
  const { files } = copyOfProject()

  assert.equal(files.list_files({ repo: 'shop' }), 'config.js\nhard.txt\nsrc/')
  assert.equal(files.search_text({ repo: 'shop', text: 'word' }), 'src/app.js:1: const word = 1')
})

for (const moment of ['checking', 'opened'])
  test(`a folder swapped for a shortcut while ${moment} reads nothing outside`, () => {
    const { root } = copyOfProject()

    mkdirSync(join(root, 'elsewhere'))
    writeFileSync(join(root, 'elsewhere', 'app.js'), 'OUTSIDE\n')
    let swapped = false
    const files = mexericaProjectFiles(root, redact, {
      [moment]: () => {
        if (swapped) return
        swapped = true
        renameSync(join(root, 'shop', 'src'), join(root, 'shop', 'was'))
        symlinkSync(join(root, 'elsewhere'), join(root, 'shop', 'src'))
        if (moment === 'opened') {
          // Put back before the check reads the names again: the file held is still the other one.
          rmSync(join(root, 'shop', 'src'))
          renameSync(join(root, 'shop', 'was'), join(root, 'shop', 'src'))
          rmSync(join(root, 'shop', 'src', 'app.js'))
          writeFileSync(join(root, 'shop', 'src', 'app.js'), 'new\n')
        }
      },
    })

    refused(() => files.read_file({ repo: 'shop', path: 'src/app.js' }))
  })

test('the staged server answers only its three tools', async () => {
  const { root } = copyOfProject()
  const child = spawn(process.execPath, [join(staged, 'server.mjs'), root])
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const call = async (method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`)

    return JSON.parse((await lines.next()).value).result
  }

  try {
    assert.deepEqual(
      (await call('tools/list')).tools.map((tool) => tool.name),
      PROJECT_TOOLS.map((tool) => tool.name),
    )
    assert.equal(PROJECT_TOOLS.length, 3)
    for (const name of ['write_file', 'toString'])
      assert.equal((await call('tools/call', { name })).isError, true)
    const missing = await call('tools/call', {
      name: 'read_file',
      arguments: { repo: 'shop', path: 'gone' },
    })

    assert.doesNotMatch(missing.content[0].text, /mexerica-project-files/)
  } finally {
    child.kill()
  }
})

const OWNER = 'a'.repeat(32)
const WANTED = `${'b'.repeat(24)}/${'c'.repeat(8)}-${'d'.repeat(4)}-${'e'.repeat(4)}-${'f'.repeat(4)}-${'1'.repeat(12)}`

test('the computer adds the server only over its own copy, for a toolless turn', async () => {
  const data = mkdtempSync(join(scratch, 'data-'))
  const env = {
    MEXERICA_PROJECT_FOLDERS_FILE: join(data, 'folders.json'),
    MEXERICA_PROJECT_FOLDERS_OWNER: OWNER,
  }

  assert.equal(await mexericaProjectCopy(WANTED, env), null)
  mkdirSync(join(data, 'mexerica-project-copies', OWNER, WANTED, 'shop'), { recursive: true })
  assert.deepEqual((await mexericaProjectCopy(WANTED, env)).repos, ['shop'])
  assert.equal(await mexericaProjectCopy('../..', env), null)
  Object.assign(process.env, env)
  const turn = (more) => ({
    env: { MEXERICA_PROJECT_FILES: WANTED, ...more },
    mcpServers: {},
    systemPrompt: 'x',
  })
  const other = turn({})

  await addServer(other, 'other', '/server.mjs')
  assert.deepEqual(other.mcpServers, {})
  const options = turn({ MEXERICA_TOOLLESS_TURN: '1' })

  await addServer(options, 'mine', '/server.mjs')
  assert.deepEqual(Object.keys(options.mcpServers), ['mexerica_files'])
  const [hook] = options.hooks.PreToolUse[0].hooks

  assert.deepEqual(await hook({ tool_name: 'mcp__mexerica_files__read_file' }), {})
  assert.equal((await hook({ tool_name: 'Bash' })).hookSpecificOutput.permissionDecision, 'deny')
  mexericaProjectFilesListed('mine', ['mcp__mexerica_files__list_files'])
  assert.throws(() => mexericaProjectFilesListed('mine', ['WebSearch']), /only the project files/)
})
