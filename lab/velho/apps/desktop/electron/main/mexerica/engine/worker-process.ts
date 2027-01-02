import { spawn } from 'node:child_process'
import path from 'node:path'

export function startWorker(home: string) {
  return spawn(process.execPath, ['--input-type=module', '-'], {
    cwd: home,
    env: {
      ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
      ELECTRON_RUN_AS_NODE: '1',
      HOME: home,
      USERPROFILE: home,
      TMPDIR: home,
      TEMP: home,
      TMP: home,
      XDG_DATA_HOME: path.join(home, 'data'),
      XDG_CONFIG_HOME: path.join(home, 'config'),
      XDG_CACHE_HOME: path.join(home, 'cache'),
      XDG_STATE_HOME: path.join(home, 'state'),
    },
    stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  })
}
