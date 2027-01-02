// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const source = import.meta.dirname
const helpers = [
  'skyberga-guard',
  'skyberga-overlay',
  'skyberga-capture',
  'skyberga-ocr',
  'skyberga-asr',
  'skyberga-voice',
  'skyberga-executor',
  'skyberga-fixture',
]
if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('Skyberga smoke requires arm64 macOS')
}
const supplied = process.argv[2]
const out = supplied ?? mkdtempSync(join(tmpdir(), 'skyberga-smoke-'))
const binary = (name) => join(out, name)
const FIXTURE_BUNDLE_ID = 'computer.mexerica.skyberga.fixture'
/**
 * The fixture as a minimal app bundle, so it has a bundle id like any app a person uses.
 * The executor refuses a process without one (MEP-988), so a bare binary cannot be the target.
 */
function bundledFixture() {
  const contents = join(out, 'SkybergaFixture.app', 'Contents')
  const executable = join(contents, 'MacOS', 'skyberga-fixture')

  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  copyFileSync(binary('skyberga-fixture'), executable)
  writeFileSync(
    join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${FIXTURE_BUNDLE_ID}</string>
<key>CFBundleName</key><string>Skyberga Fixture</string>
<key>CFBundleExecutable</key><string>skyberga-fixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
`,
  )

  return executable
}
const run = (name, args, options = {}) =>
  execFileSync(binary(name), args, { timeout: 5000, ...options })
try {
  if (!supplied) {
    for (const helper of helpers) {
      execFileSync(
        '/usr/bin/xcrun',
        [
          'swiftc',
          '-target',
          'arm64-apple-macosx14.0',
          ...(helper === 'skyberga-capture' || helper === 'skyberga-ocr'
            ? ['-parse-as-library']
            : []),
          join(source, helper + '.swift'),
          '-o',
          binary(helper),
        ],
        { stdio: 'inherit' },
      )
    }
    execFileSync(
      '/usr/bin/xcrun',
      [
        'swiftc',
        '-target',
        'arm64-apple-macosx14.0',
        '-D',
        'SKYBERGA_TEST',
        join(source, 'skyberga-overlay.swift'),
        '-o',
        binary('overlay-test'),
      ],
      { stdio: 'inherit' },
    )
  }
  for (const helper of helpers) {
    const test = helper === 'skyberga-overlay' ? 'overlay-test' : helper
    run(test, ['--self-test'], { stdio: 'inherit' })
  }
  const permissions = JSON.parse(run('skyberga-capture', ['--permissions'], { encoding: 'utf8' }))
  console.log('Screen Recording: ' + (permissions.screenRecording ? 'granted' : 'pending'))
  console.log('Accessibility: ' + (permissions.accessibility ? 'granted' : 'pending'))
  if (!permissions.screenRecording) {
    console.log('Live FixtureApp capture skipped: Screen Recording pending')
  } else {
    const fixture = spawn(bundledFixture(), { stdio: ['pipe', 'pipe', 'inherit'] })
    const exited = once(fixture, 'exit')
    const lines = createInterface({ input: fixture.stdout })
    try {
      const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(5000) })
      const request = JSON.parse(line)
      async function sample(grid) {
        let failure
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            return run('skyberga-capture', [], {
              maxBuffer: 24 * 1024 * 1024,
              input: JSON.stringify({ ...request, grid }) + '\n',
              stdio: ['pipe', 'pipe', 'pipe'],
            })
          } catch (error) {
            failure = error
            if (String(error.stderr).trim() !== 'windowBinding') throw error
            await delay(200)
          }
        }
        throw failure
      }
      const grid = await sample(true)
      assert.equal(grid.length, 256 * 160 * 4)
      // The fixture requests 12pt of padding surrounding its own window.
      let outside = 0,
        lit = 0
      for (let x = 0; x < 256; x++) {
        for (const y of [0, 159]) {
          const at = (y * 256 + x) * 4
          outside++
          if (grid[at] || grid[at + 1] || grid[at + 2]) lit++
        }
      }
      assert.equal(lit, 0)
      assert.ok(grid.some((byte, index) => index % 4 !== 3 && byte > 0))
      grid.fill(0)
      const png = await sample(false)
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
      png.fill(0)
      console.log('Live FixtureApp capture: ' + lit + '/' + outside + ' padding samples lit (0%)')
      if (permissions.accessibility) {
        const digest = (value) => createHash('sha256').update(value).digest('hex')
        const action = {
          pid: request.process.pid,
          startTime: request.process.startTime,
          windowId: request.windowId,
          mode: 'background',
          action: 'click',
          role: 'AXCheckBox',
          bounds: request.actionBounds,
          controlIdentity: {
            identifier: digest('fixture-change'),
            title: digest('Change canvas'),
            description: null,
            label: digest('Change canvas'),
          },
          button: 'left',
          eventTag: 31,
        }
        async function execute(args) {
          const executor = spawn(binary('skyberga-executor'), {
            stdio: ['pipe', 'pipe', 'inherit'],
          })
          const exited = once(executor, 'exit')
          const events = createInterface({ input: executor.stdout })
          const deadline = AbortSignal.timeout(3000)
          try {
            const [ready] = await once(events, 'line', { signal: deadline })
            const clock = /^ready ([0-9]+)$/.exec(ready)
            assert.ok(clock)
            const receipt = once(events, 'line', { signal: deadline })
            executor.stdin.end(
              JSON.stringify({
                ...action,
                ...args,
                deadlineNs: String(BigInt(clock[1]) + 900_000_000n),
              }) + '\n',
            )
            return JSON.parse((await receipt)[0])
          } finally {
            events.close()
            const timer = setTimeout(() => executor.kill('SIGKILL'), 500)
            await exited
            clearTimeout(timer)
          }
        }
        assert.deepEqual(await execute({}), {
          verified: true,
          via: 'ax-press',
          observedSummary: 'state_changed',
        })
        console.log('Live FixtureApp background AX press: state_changed')
        const communicate = async (command) => {
          const reading = once(lines, 'line', { signal: AbortSignal.timeout(2000) })
          fixture.stdin.write(command + '\n')
          const [response] = await reading
          return JSON.parse(response)
        }
        const before = await communicate('presses')
        assert.deepEqual(await communicate('replace'), { replaced: true })
        assert.deepEqual(await execute({}), { verified: false })
        assert.deepEqual(await communicate('presses'), before)
        console.log('Live FixtureApp replacement rejected: same frame and role, no extra press')
        const typed = await execute({
          action: 'type_text',
          role: 'AXTextField',
          bounds: request.textBounds,
          controlIdentity: {
            identifier: digest('fixture-plain'),
            title: null,
            description: null,
            label: null,
          },
          text: 'São Paulo',
        })
        assert.equal(typed.verified, true)
        assert.equal(typed.observedSummary, 'value_changed')
        console.log('Live FixtureApp background Portuguese text: value_changed via ' + typed.via)

        const secure = await communicate('secure')
        assert.equal(secure.focused, true)
        if (secure.secureInput) {
          await assert.rejects(
            sample(true),
            (error) => String(error.stderr).trim() === 'secureInput',
          )
        }
        const paste = await execute({
          mode: 'act',
          action: 'paste',
          text: 'fixture only',
          bounds: request.windowBounds,
        })
        assert.deepEqual(paste, { verified: false })
        console.log(
          'Live FixtureApp secure field rejects paste (Secure Input: ' + secure.secureInput + ')',
        )

        const focusOf = (pid) => {
          try {
            return JSON.parse(
              run('skyberga-guard', ['--focus', String(pid), String(request.windowId)], {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
              }),
            )
          } catch (error) {
            return { exit: error.status }
          }
        }
        const pid = request.process.pid
        const secureFocus = focusOf(pid)
        assert.equal((await communicate('plain')).focused, true)
        const plainFocus = focusOf(pid)
        assert.equal((await communicate('blur')).focused, true)
        const noneFocus = focusOf(pid)
        process.kill(pid, 'SIGSTOP')
        let stoppedFocus
        try {
          stoppedFocus = focusOf(pid)
        } finally {
          process.kill(pid, 'SIGCONT')
        }
        const finder = Number(
          execFileSync('/usr/bin/pgrep', ['-x', 'Finder'], { encoding: 'utf8' }).split('\n')[0],
        )
        const otherFocus = focusOf(finder)
        console.log(
          'Live FixtureApp guard focus: ' +
            JSON.stringify({ secureFocus, plainFocus, noneFocus, stoppedFocus, otherFocus }),
        )
        assert.deepEqual(secureFocus, { focus: 'control', role: 'AXSecureTextField' })
        assert.deepEqual(plainFocus, {
          focus: 'control',
          role: 'AXTextField',
          label: 'Ordinary text',
        })
        assert.equal(noneFocus.focus, 'none')
        assert.equal(noneFocus.role, 'AXWindow')
        assert.equal(stoppedFocus.focus, 'error')
        assert.ok(Number.isInteger(stoppedFocus.code) && stoppedFocus.code !== 0)
        assert.deepEqual(otherFocus, { exit: 1 })
        console.log(
          'Live FixtureApp guard focus: control without AXValue, secure by role, none, AX error ' +
            stoppedFocus.code +
            ' on a stopped app, other app refused',
        )

        const openedPractice = await communicate('practice')
        assert.equal(openedPractice.mode, 'practice')
        assert.equal(openedPractice.listCount, 3)
        const savedPractice = await communicate('practice:save')
        assert.equal(savedPractice.status, 'Saved')
        const silentEnabled = await communicate('practice:silent')
        assert.equal(silentEnabled.silentSave, true)
        const silentSaved = await communicate('practice:save')
        assert.equal(silentSaved.status, 'Ready')
        assert.equal(silentSaved.saveCount, 2)
        const dialogOpened = await communicate('practice:dialog')
        assert.equal(dialogOpened.dialogOpen, true)
        const dialogClosed = await communicate('practice:dialog')
        assert.equal(dialogClosed.dialogOpen, false)
        console.log(
          'Live FixtureApp Practice board: save, silent false-positive and modal dialog verified',
        )
      }
    } finally {
      lines.close()
      fixture.stdin.end('\n')
      const timer = setTimeout(() => fixture.kill('SIGKILL'), 750)
      await exited
      clearTimeout(timer)
    }
  }
  if (!permissions.accessibility) console.log('Live input checks skipped: Accessibility pending')
} finally {
  if (!supplied) rmSync(out, { recursive: true, force: true })
}
