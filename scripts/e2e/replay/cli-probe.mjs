import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [cli, root] = process.argv.slice(2)
for (const model of ['deepseek-v4.1-flash-free', 'big-pickle']) {
  const home = mkdtempSync(join(root, 'probe-'))
  const cwd = join(home, 'empty')
  mkdirSync(cwd)
  const modelId = `opencode/${model}`
  try {
    const result = spawnSync(cli, ['run', '--pure', '--model', modelId, '--title', 'Replay', '--format', 'json', '--', 'Responda somente 37.'], {
      cwd, encoding: 'utf8', timeout: 55_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
      env: {
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home,
        XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'),
        XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state'),
        OPENCODE_DISABLE_AUTOUPDATE: 'true', OPENCODE_DISABLE_LSP_DOWNLOAD: 'true',
        OPENCODE_DISABLE_PROJECT_CONFIG: 'true', OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true',
        OPENCODE_DISABLE_SHARE: 'true', OPENCODE_CONFIG_CONTENT: JSON.stringify({
          enabled_providers: ['opencode'], model: modelId, small_model: modelId, permission: { '*': 'deny' }, autoupdate: false,
        }),
      },
    })
    const events = (result.stdout ?? '').split('\n').flatMap((line) => {
      try { return [JSON.parse(line)] } catch { return [] }
    })
    const parts = events.filter(({ type }) => type === 'text').map(({ part }) => part?.text).join('').trim()
    const unexpected = events.some(({ part }) => part?.modelID && part.modelID !== model ||
      part?.providerID && part.providerID !== 'opencode' || Number(part?.cost ?? 0) > 0)
    const ok = result.status === 0 && parts === '37' && !unexpected
    console.log(JSON.stringify({
      model, ok, status: result.status, timeout: result.error?.code === 'ETIMEDOUT',
      text: Boolean(parts), toolCalls: events.filter(({ type }) => type === 'tool_use').length,
    }))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
