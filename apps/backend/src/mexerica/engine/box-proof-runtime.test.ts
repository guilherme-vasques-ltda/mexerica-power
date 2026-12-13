import { spawnSync } from 'node:child_process'

import { expect, test } from 'bun:test'

import { verifyLiveRuntime } from './box-proof-runtime'

const fixture = `
import json, os, socket, subprocess, sys, tempfile, threading
mode = sys.argv[1]
with tempfile.TemporaryDirectory() as root:
    path = root + '/proof.sock'
    server = socket.socket(socket.AF_UNIX)
    server.bind(path)
    os.chmod(path, 0o600)
    server.listen()
    def answer():
        peer, _ = server.accept()
        with peer:
            data = peer.makefile('rb').read(513)
            if not data: return
            challenge = json.loads(data)['challenge']
            reply = dict(version=1, challenge=challenge, hostPid=os.getpid(), protected=True, pi=True)
            if mode == 'replayed': reply['challenge'] = 'old'
            if mode == 'wrong-pid': reply['hostPid'] += 1
            if mode == 'unprotected': reply['protected'] = False
            if mode == 'no-pi': reply['pi'] = False
            if mode == 'wrong-type': reply['pi'] = 1
            peer.sendall(json.dumps(reply).encode())
    threading.Thread(target=answer, daemon=True).start()
    parent = os.getppid() if mode != 'unrelated' else os.getpid()
    result = subprocess.run([sys.executable, '-I', '-S', '-c', sys.stdin.read(), path,
                             str(os.getuid()), str(parent)], capture_output=True, timeout=4)
    sys.exit(result.returncode)
`

test.skipIf(process.platform !== 'linux' || !process.getuid?.())(
  'the live host must have the service parent, socket identity and a fresh protected Pi response',
  () => {
    for (const mode of [
      'valid',
      'replayed',
      'wrong-pid',
      'unrelated',
      'unprotected',
      'no-pi',
      'wrong-type',
    ]) {
      const result = spawnSync('/usr/bin/python3', ['-I', '-S', '-c', fixture, mode], {
        input: verifyLiveRuntime.join('\n'),
        timeout: 5000,
      })

      expect(result.error).toBeUndefined()
      expect(result.status).toBe(mode === 'valid' ? 0 : 1)
    }
  },
)
