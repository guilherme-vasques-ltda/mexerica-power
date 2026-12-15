// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { cmdLaunchOptions, cmdShell } from '../image/cmd-shell.mjs'

const switches = ['/d', '/e:on', '/v:off', '/s', '/c']
const toml = 'cli_auth_credentials_store="file"'
const mcp = JSON.stringify({ mcpServers: { ação: { args: ['a & b', 'C:\\my dir\\'] } } })

test('an ordinary executable is launched as it is', () => {
  assert.deepEqual(cmdShell('/usr/local/bin/dsh', ['--version'], 'linux'), {
    file: '/usr/local/bin/dsh',
    args: ['--version'],
    shell: false,
  })
  assert.deepEqual(cmdShell('C:\\Program Files\\nodejs\\node.exe', undefined, 'win32'), {
    file: 'C:\\Program Files\\nodejs\\node.exe',
    args: [],
    shell: false,
  })
})

test('a .cmd is quoted for the shell it needs', () => {
  // Without the quotes cmd.exe splits this at its spaces and reports dsh missing (#5250).
  const command = cmdShell(
    'C:\\Program Files\\nodejs\\dsh.cmd',
    [
      '--profile',
      'acp',
      '--patch',
      'C:\\Users\\Ada Lovelace\\AppData\\Local\\Temp\\sign-in.patch.yml',
    ],
    'win32',
  )

  assert.deepEqual(command.args, [
    ...switches,
    '""C:\\Program Files\\nodejs\\dsh.cmd" "--profile" "acp" "--patch" "C:\\Users\\Ada Lovelace\\AppData\\Local\\Temp\\sign-in.patch.yml""',
  ])
  assert.equal(command.shell, false)
  assert.equal(command.windowsVerbatimArguments, true)
})

test('an argument of its own keeps the quotes it carries', () => {
  // Cmd's two passes turn ^^^" into ^" and then ", leaving CRT's backslash in place.
  const command = cmdShell('codex.cmd', ['-c', toml], 'win32')

  assert.deepEqual(command.args, [
    ...switches,
    '""codex.cmd" "-c" ^^^"cli_auth_credentials_store^^^=\\^^^"file\\^^^"^^^""',
  ])
})

test('only the final Windows path component determines whether this is a batch launcher', () => {
  const cases = [
    ['foo.cmd', 'foo.cmd'],
    ['foo.BaT...', 'foo.bat'],
    ['C:\\ spaced .\\foo.CMD .', 'C:\\ spaced .\\foo.cmd'],
    ['C:/dir/ foo.bAt.  ', 'C:/dir/ foo.bat'],
    ['\\\\server\\share\\foo.BAT', '\\\\server\\share\\foo.bat'],
  ]

  for (const [file, target] of cases) {
    const command = cmdShell(file, [], 'win32')
    assert.deepEqual(command.args, [...switches, '""' + target + '""'])
    assert.equal(command.windowsVerbatimArguments, true)
  }

  for (const file of [
    'foo.cmd.exe',
    'foo.cmd\\tool.exe',
    'foo.cmd\\',
    'foo.command',
    'foo.bat\t',
  ]) {
    assert.deepEqual(cmdShell(file, [], 'win32'), { file, args: [], shell: false })
  }
  for (const file of ['./foo.cmd', './foo.BAT .']) {
    assert.deepEqual(cmdShell(file, [], 'linux'), { file, args: [], shell: false })
  }
})

test('direct launches preserve line breaks in file names and arguments', () => {
  const args = ['a\nb', 'c\rd', 'e\r\nf']
  for (const [file, platform] of [
    ['/usr/bin/printf', 'linux'],
    ['./line\nbreak.cmd', 'linux'],
    ['C:\\tools\\printf.exe', 'win32'],
    ['C:\\tools\\line\rbreak.exe', 'win32'],
  ]) {
    assert.deepEqual(cmdShell(file, args, platform), { file, args, shell: false })
  }
})

test('Windows batch launchers reject line breaks without including the input', () => {
  for (const file of ['cli.cmd', 'cli.bat']) {
    for (const separator of ['\r', '\n']) {
      const secret = 'secret-value' + separator
      assert.throws(() => cmdShell(secret + file, [], 'win32'), {
        name: 'TypeError',
        message: /^file (?:(?!secret-value).)*$/u,
      })
      assert.throws(() => cmdShell(file, ['valid', secret], 'win32'), {
        name: 'TypeError',
        message: /^args\[1\] (?:(?!secret-value).)*$/u,
      })
    }
  }
})

test('validates launcher inputs without including their contents in errors', () => {
  for (const platform of ['linux', 'win32']) {
    for (const file of ['', null, 42]) {
      assert.throws(() => cmdShell(file, [], platform), { name: 'TypeError', message: /^file /u })
    }
    for (const args of ['arg', null, { 0: 'arg', length: 1 }]) {
      assert.throws(() => cmdShell('cli', args, platform), {
        name: 'TypeError',
        message: /^args /u,
      })
    }
    for (const args of [[42], new Array(1)]) {
      assert.throws(() => cmdShell('cli', args, platform), {
        name: 'TypeError',
        message: /^args\[0\] /u,
      })
    }
    const secret = 'secret-value\0'
    assert.throws(() => cmdShell(secret, [], platform), {
      name: 'TypeError',
      message: /^file (?:(?!secret-value).)*$/u,
    })
    assert.throws(() => cmdShell('cli', ['valid', secret], platform), {
      name: 'TypeError',
      message: /^args\[1\] (?:(?!secret-value).)*$/u,
    })
  }

  for (const file of ['C:\\dir"\\foo.cmd', '\\\\?\\C:\\foo.cmd .', '\\\\.\\C:\\foo.bat']) {
    assert.throws(() => cmdShell(file, [], 'win32'), { name: 'TypeError', message: /^file /u })
  }
  assert.equal(cmdShell('/tmp/cli".cmd', [], 'linux').file, '/tmp/cli".cmd')
})

test('chooses an absolute cmd.exe under the host SystemRoot', (t) => {
  const env = { SystemRoot: 'D:\\WIN NT', ComSpec: 'd:/win nt/SYSTEM32/CMD.EXE' }
  t.mock.property(process, 'env', env)
  assert.equal(cmdShell('foo.cmd', [], 'win32').file, 'd:\\win nt\\SYSTEM32\\CMD.EXE')

  for (const comSpec of [
    'cmd.exe',
    '\\Windows\\System32\\cmd.exe',
    'D:\\temp\\cmd.exe',
    'D:\\WIN NT\\System32\\tool.exe',
  ]) {
    env.ComSpec = comSpec
    assert.equal(cmdShell('foo.cmd', [], 'win32').file, 'D:\\WIN NT\\System32\\cmd.exe')
  }

  env.ComSpec = 'cmd.exe'
  for (const root of [
    undefined,
    'Windows',
    '\\Windows',
    '\\\\server\\share',
    'D:\\temp\\..\\Windows',
    'D:\\Windows. ',
  ]) {
    env.SystemRoot = root
    assert.equal(cmdShell('foo.cmd', [], 'win32').file, 'C:\\Windows\\System32\\cmd.exe')
  }
})

test('serializes JSON, trailing backslashes, empty arguments, Unicode and shell metacharacters', () => {
  const command = cmdShell(
    'foo.bat',
    [mcp, 'C:\\some dir\\', '', 'café 東京 😀', '& | > < ( ) ^', 'before\\"&^= after\\', '"'],
    'win32',
  )
  const serialized = [
    '""foo.bat"',
    '^^^"{\\^^^"mcpServers\\^^^":{\\^^^"ação\\^^^":{\\^^^"args\\^^^":[\\^^^"a^^^ ^^^&^^^ b\\^^^"^^^,\\^^^"C:\\\\my^^^ dir\\\\\\\\\\^^^"]}}}^^^"',
    '"C:\\some dir\\\\"',
    '""',
    '"café 東京 😀"',
    '"& | > < ( ) ^"',
    '^^^"before\\\\\\^^^"^^^&^^^^^^^=^^^ after\\\\^^^"',
    '^^^"\\^^^"^^^""',
  ]
  assert.deepEqual(command.args, [...switches, serialized.join(' ')])
  assert.deepEqual(cmdLaunchOptions(command), { shell: false, windowsVerbatimArguments: true })
})

test('percent shielding applies to both the batch path and arguments in a restricted environment', (t) => {
  const inherited = { HOST_ONLY: 'credential', MEXERICA_CMD_PERCENT: 'old value' }
  t.mock.property(process, 'env', inherited)
  const command = cmdShell('100% %VAR%.cmd', ['%VAR%', '!VAR!', '%%', '%1'], 'win32')
  const percent = '%MEXERICA_CMD_PERCENT%'
  assert.deepEqual(command.args, [
    ...switches,
    '""100' +
      percent +
      ' ' +
      percent +
      'VAR' +
      percent +
      '.cmd" "' +
      percent +
      'VAR' +
      percent +
      '" "!VAR!" "' +
      percent +
      percent +
      '" "' +
      percent +
      '1""',
  ])
  assert.deepEqual(command.envPatch, { MEXERICA_CMD_PERCENT: '%' })

  const restricted = Object.freeze({
    VAR: 'must not expand',
    mexerica_cmd_percent: 'case collision',
  })
  assert.deepEqual(cmdLaunchOptions(command, restricted), {
    shell: false,
    windowsVerbatimArguments: true,
    env: { VAR: 'must not expand', MEXERICA_CMD_PERCENT: '%' },
  })
  assert.deepEqual(cmdLaunchOptions(command, {}).env, { MEXERICA_CMD_PERCENT: '%' })
  assert.deepEqual(cmdLaunchOptions(command).env, {
    HOST_ONLY: 'credential',
    MEXERICA_CMD_PERCENT: '%',
  })
  assert.equal(inherited.MEXERICA_CMD_PERCENT, 'old value')

  const direct = cmdShell('node.exe', [], 'win32')
  assert.deepEqual(cmdLaunchOptions(direct), { shell: false })
  assert.equal(cmdLaunchOptions(direct, restricted).env, restricted)
})

if (process.platform === 'win32') {
  for (const extension of ['cmd', 'bat']) {
    test('a Windows .' + extension + ' launcher forwards literal arguments to Node', (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'mexerica batch %MEP_TEST_VAR% ! ^ & (test) '))
      t.after(() => rmSync(dir, { recursive: true, force: true }))
      writeFileSync(join(dir, 'argv.cjs'), 'console.log(JSON.stringify(process.argv.slice(2)))')

      const file = join(dir, 'launcher.' + extension)
      writeFileSync(file, '@"%MEP_TEST_NODE%" "%~dp0argv.cjs" %*\r\n')
      const args = [
        '-c',
        toml,
        '--mcp-config',
        mcp,
        'C:\\some dir\\',
        '',
        'café 東京 😀',
        '& | > < ( ) ^',
        'before\\"&^= after\\',
        '"',
        '""',
        'tab\tspace "quoted" end',
        '%MEP_TEST_VAR%',
        '!MEP_TEST_VAR!',
        '%% %1 %* %PATH%',
      ]
      const command = cmdShell(file + ' . ', args)
      const env = {
        MEP_TEST_NODE: process.execPath,
        MEP_TEST_VAR: 'must not expand',
        MEXERICA_CMD_PERCENT: 'must be overridden',
        SystemRoot: process.env.SystemRoot,
      }

      const stdout = execFileSync(command.file, command.args, {
        ...cmdLaunchOptions(command, env),
        encoding: 'utf8',
        timeout: 10_000,
        windowsHide: true,
      })
      assert.deepEqual(JSON.parse(stdout), args)
    })
  }
}
