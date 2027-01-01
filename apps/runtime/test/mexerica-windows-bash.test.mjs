import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { DOWNLOADING } from '../image/mexerica/windows-bash-words.mjs'
import { endBashGroups, noteBashGroups, windowsBash } from '../image/mexerica/windows-bash.mjs'

function computer(t, answer) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-bash-'))
  const { fetch } = globalThis
  const asked = []
  const said = []
  globalThis.fetch = async (url) => {
    asked.push(String(url))
    return answer()
  }
  t.after(() => {
    globalThis.fetch = fetch
    rmSync(root, { recursive: true, force: true })
  })
  const folder = join(root, 'git', '1')
  const env = { PATH: '' }
  const open = () => windowsBash({ say: (text) => said.push(text), env, folder, platform: 'win32' })
  const file = (...path) => {
    mkdirSync(join(root, ...path.slice(0, -1)), { recursive: true })
    writeFileSync(join(root, ...path), '')
    chmodSync(join(root, ...path), 0o755)
    return join(root, ...path)
  }
  return { root, folder, env, asked, said, open, file }
}

test('a Bash the computer has is used, and nothing is downloaded', async (t) => {
  const { root, env, asked, said, open, file } = computer(t, () => assert.fail())
  file('Program Files', 'Git', 'bin', 'bash.exe')
  env.ProgramFiles = join(root, 'Program Files')
  assert.equal(await open(), undefined)
  delete env.ProgramFiles
  file('msys', 'bash.exe')
  env.PATH = join(root, 'msys')
  assert.equal(await open(), undefined)
  assert.deepEqual([asked, said], [[], []])
})

test('Linux inside Windows is not the computer’s Bash, and a blocked download says why', async (t) => {
  const { root, env, asked, said, open, file } = computer(t, () => {
    throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
  })
  file('System32', 'bash.exe')
  env.PATH = join(root, 'System32')
  const reason = await open()

  assert.match(reason, /terminal did not open.*fetch failed, ENOTFOUND/su)
  assert.match(asked[0], /^https:\/\/github\.com\/git-for-windows\/git\/releases\/download\//u)
  assert.equal(said.length, 1)
  // Asked again once the connection is back.
  await open()
  assert.equal(asked.length, 2)
})

test('a file that is not the published one never runs', async (t) => {
  const { root, folder, open } = computer(t, () => new Response('#!/bin/sh\ntouch "$0.ran"\n'))

  assert.match(await open(), /not the one that was published/u)
  assert.equal(existsSync(folder), false)
  assert.deepEqual(readdirSync(join(root, 'git')), [])
})

test('the downloaded Bash is found after everything the computer has, with no second download', async (t) => {
  const { folder, env, asked, said, open } = computer(t, () => assert.fail())
  mkdirSync(join(folder, 'bin'), { recursive: true })
  writeFileSync(join(folder, 'bin', 'bash.exe'), '')
  env.PATH = '/first'
  assert.equal(await open(), undefined)
  assert.equal(env.PATH.split(/[:;](?!\\)/u)[0], '/first')
  assert.ok(env.PATH.endsWith(join(folder, 'cmd')))
  assert.deepEqual([asked, said], [[], []])
})

test('the notice is in every language of the app', () => {
  const languages = Object.keys(DOWNLOADING)
  assert.equal(languages.length, 21)
  for (const language of languages) assert.match(DOWNLOADING[language], /Git for Windows/u)
})

test('elsewhere than on Windows nothing is noted and nothing is ended', () => {
  const before = { ...process.env }
  noteBashGroups('linux')
  assert.deepEqual({ ...process.env }, before)
  endBashGroups({ all: true })
})

/** A file Bash already read before each command, as the app has with runtime-guard.sh. */
function guarded(t) {
  const before = process.env.BASH_ENV
  const root = mkdtempSync(join(tmpdir(), 'mexerica-guard-'))
  process.env.BASH_ENV = join(root, 'guard.sh')
  writeFileSync(process.env.BASH_ENV, 'export GUARDED="$GUARDED+"\n')
  t.after(() => {
    if (before === undefined) delete process.env.BASH_ENV
    else process.env.BASH_ENV = before
    rmSync(root, { recursive: true, force: true })
  })
  return process.env.BASH_ENV
}

test(
  'the file Bash already read before a command is still read, once in each Bash',
  { skip: process.platform === 'win32' && 'checked below, with the Bash of Windows' },
  (t) => {
    const guard = guarded(t)
    noteBashGroups('win32')
    assert.notEqual(process.env.BASH_ENV, guard)
    const said = execFileSync(
      'bash',
      ['-c', 'echo "$GUARDED $BASH_ENV"; bash -c "echo \\$GUARDED"'],
      {
        encoding: 'utf8',
      },
    )
    assert.equal(said, `+ ${guard}\n++\n`)
  },
)

// Needs Git for Windows. Ends a command as Pi does, which alone leaves what Bash started running.
test(
  'Stop ends what a command started, and a command that is over keeps what it left',
  {
    skip: process.platform !== 'win32' && 'only Windows loses track of them',
  },
  async (t) => {
    const bash = join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe')
    const lines = () =>
      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | % { $_.CommandLine }'],
        { encoding: 'utf8', maxBuffer: 32 << 20 },
      ).split(/\r?\n/u)
    const alive = (mark) => lines().filter((line) => line.trimEnd().endsWith(mark)).length
    const until = async (check) => {
      for (let left = 40; left > 0 && !check(); left--) await delay(500)
      return check()
    }
    const open = (command) => {
      const child = spawn(bash, ['-c', command], { stdio: 'ignore', windowsHide: true })
      child.over = new Promise((done) => child.once('exit', done))
      t.after(() => child.kill())
      return child
    }
    // It fails when nothing is left to end.
    const asPiStops = ({ pid }) =>
      spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' })
    const nodes = `"${process.execPath.replaceAll('\\', '/')}" -e "setTimeout(Object, 3e5)"`

    // Without the note, Stop leaves it: the reason for all this.
    const lost = open('sleep 300.01; true')
    assert.ok(await until(() => alive(' 300.01')))
    asPiStops(lost)
    await lost.over
    t.diagnostic(`left behind without the note: ${String(alive(' 300.01'))}`)

    guarded(t)
    noteBashGroups()
    assert.equal(execFileSync(bash, ['-c', 'echo "$GUARDED"'], { encoding: 'utf8' }).trim(), '+')
    const kept = open('sleep 300.02 & disown; true')
    await kept.over
    endBashGroups()
    const timed = open('sleep 300.03; true')
    const other = open(`sh -c '${nodes} mexerica-300.04; true'`)
    assert.ok(await until(() => alive(' 300.03') && alive(' mexerica-300.04')))

    asPiStops(timed)
    await timed.over
    endBashGroups({ ended: true })
    assert.ok(await until(() => alive(' 300.03') === 0), 'the command out of time to end')
    assert.ok(alive(' mexerica-300.04') > 0, 'the one still running to go on')

    endBashGroups({ all: true })
    asPiStops(other)
    assert.ok(await until(() => alive(' mexerica-300.04') === 0), 'Stop to end a program it opened')
    assert.equal(alive(' 300.02'), 1, 'what a finished command left on purpose stays')
    execFileSync(bash, ['-c', 'kill $(ps | grep sleep | awk "{print \\$1}")'], { stdio: 'ignore' })
  },
)
