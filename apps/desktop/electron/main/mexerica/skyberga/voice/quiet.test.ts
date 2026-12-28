// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createQuiet } from './quiet.ts'

/** Stands in for `osascript`, with the volume in a file. The shell around it is the real one. */
function mac(volume: string) {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-quiet-'))
  const file = join(dir, 'volume')
  const osascript = join(dir, 'osascript')

  writeFileSync(file, volume)
  writeFileSync(
    osascript,
    `#!/bin/sh
case "$2" in
  'set volume output volume '*) printf %s "\${2##* }" > '${file}';;
  *) cat '${file}';;
esac
`,
  )
  chmodSync(osascript, 0o755)

  return {
    osascript,
    volume: () => readFileSync(file, 'utf8'),
    change: (next: string) => {
      writeFileSync(file, next)
    },
    async reaches(wanted: string) {
      const end = Date.now() + 5000

      while (this.volume() !== wanted && Date.now() < end)
        await new Promise((resolve) => setTimeout(resolve, 10))
      assert.equal(this.volume(), wanted)
    },
    remove: () => {
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

test('the sound goes down while the person talks and comes back after, however often', async () => {
  const f = mac('60')
  const quiet = createQuiet({ platform: 'darwin', osascript: f.osascript })

  quiet.set(true)
  await f.reaches('18')
  // Down again before it was back up: the volume to go back to is still the person's.
  quiet.set(false)
  quiet.set(true)
  await settle()
  await f.reaches('18')
  await quiet.over()
  assert.equal(f.volume(), '60')
  f.remove()
})

test('a volume the person changed meanwhile, or a sound already off or low, is left alone', async () => {
  const f = mac('60')
  const quiet = createQuiet({ platform: 'darwin', osascript: f.osascript })

  quiet.set(true)
  await f.reaches('18')
  await settle()
  f.change('40')
  await quiet.over()
  assert.equal(f.volume(), '40')
  for (const volume of ['off', '10', 'missing value']) {
    f.change(volume)
    quiet.set(true)
    await settle()
    assert.equal(f.volume(), volume)
    await quiet.over()
    assert.equal(f.volume(), volume)
  }
  f.remove()
})

test('it comes back by itself when nobody ends it, and when the app is killed', async () => {
  const f = mac('50')
  const quiet = createQuiet({ platform: 'darwin', osascript: f.osascript, atMostMs: 300 })

  quiet.set(true)
  await f.reaches('15')
  await f.reaches('50')

  const module = fileURLToPath(new URL('./quiet.ts', import.meta.url))
  const app = spawn(
    process.execPath,
    [
      '--experimental-strip-types',
      '--input-type=module',
      '-e',
      `import { createQuiet } from ${JSON.stringify(module)}
       createQuiet({ platform: 'darwin', osascript: ${JSON.stringify(f.osascript)} }).set(true)
       setInterval(() => {}, 1000)`,
    ],
    { stdio: 'ignore' },
  )

  await f.reaches('15')
  await settle()
  app.kill('SIGKILL')
  await f.reaches('50')
  f.remove()
})

test('nothing runs away from macOS', async () => {
  const f = mac('50')
  const quiet = createQuiet({ platform: 'linux', osascript: f.osascript })

  quiet.set(true)
  await settle()
  assert.equal(f.volume(), '50')
  f.remove()
})
