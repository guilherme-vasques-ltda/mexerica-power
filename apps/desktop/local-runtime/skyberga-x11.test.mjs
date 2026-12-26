// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const helper = fileURLToPath(new URL('./mexerica/skyberga-x11.py', import.meta.url))
const python = '/usr/bin/python3'
const linux = process.platform === 'linux' && existsSync(python)
const screen = linux && ['/usr/bin/Xvfb', '/usr/bin/xvfb-run', '/usr/bin/xauth'].every(existsSync)

test('XWayland and remote displays are not a local X11 session', { skip: !linux }, () => {
  for (const env of [
    { DISPLAY: ':1', WAYLAND_DISPLAY: 'wayland-0' },
    { DISPLAY: ':1', XDG_SESSION_TYPE: 'wayland' },
    { DISPLAY: 'remote:1' },
  ]) {
    const result = spawnSync(python, ['-I', helper, '--surface'], { env, timeout: 2000 })

    assert.equal(result.status, 1)
    assert.equal(result.stderr.length, 0)
    assert.equal(result.stdout.length, 0)
  }
})

test(
  'the X11 guard refuses another executable and retires the armed child on heartbeat loss',
  { skip: !screen },
  () => {
    const run = spawnSync(
      'xvfb-run',
      [
        '-a',
        python,
        '-I',
        '-c',
        `
import json, os, pathlib, shutil, subprocess, sys, tempfile
with tempfile.TemporaryDirectory() as directory:
    folder = pathlib.Path(directory)
    helper = pathlib.Path(sys.argv[1])
    for file in [helper, helper.with_name('x11_surface.py')]:
        shutil.copy(file, folder)
    driver = folder / 'cua-driver'
    shutil.copy('/bin/sleep', driver)
    with subprocess.Popen([sys.executable, '-I', folder / helper.name, '/unused'],
                          stdout=subprocess.PIPE, stdin=subprocess.PIPE, text=True) as guard:
        def command(op, **fields):
            print(json.dumps(dict(op=op, id=1, sessionId='s', generation=1, **fields)), file=guard.stdin, flush=True)
        def reply():
            return json.loads(guard.stdout.readline())
        assert reply()['tapActive']
        command('scope', phase='acting')
        with subprocess.Popen(['/bin/sleep','3']) as other, subprocess.Popen([driver,'3']) as child:
            command('arm', pid=other.pid)
            assert reply()['ok'] is False and other.poll() is None
            other.terminate()
            command('heartbeat')
            command('arm', pid=child.pid)
            assert reply()['ok']
            assert reply()['event']['type'] == 'tapLost'
            assert child.wait(timeout=1) == -9
        guard.stdin.close()
        assert guard.wait(timeout=1) == 0
`,
        helper,
      ],
      { timeout: 10000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } },
    )

    assert.equal(run.status, 0, run.stderr)
  },
)
