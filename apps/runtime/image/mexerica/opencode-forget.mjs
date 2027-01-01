// Mexerica: OpenCode 2.x also keeps a prompt its provider refused, and gives the runtime no HTTP
// endpoint to delete it with. Its own `api` command reaches the session, where a committed revert
// takes the prompt and what followed it out of the history. No files are touched.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { cmdLaunchOptions, cmdShell } from '../cmd-shell.mjs'

const runFile = promisify(execFile)
const OUTPUT = new Set(['text', 'reasoning', 'tool'])

/** A turn OpenCode 2.x failed for a usage or rate limit. */
export const openCode2Refused = (error) =>
  Boolean(error?.data?.errorName?.startsWith('provider.')) && [402, 429].includes(error.data.status)

/**
 * Takes a refused prompt back out of the session's history, unless the turn wrote anything or
 * ran a tool. Says whether the prompt is gone.
 */
export async function forgetOpenCode2Prompt(env, sessionId, cwd, since) {
  const api = async (...args) => {
    const command = cmdShell(env.NUPHOS_AGENT_EXECUTABLE || 'opencode', [
      'api',
      '--standalone',
      ...args,
    ])
    const { stdout } = await runFile(command.file, command.args, {
      ...cmdLaunchOptions(command, env),
      cwd,
      timeout: 10_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    })

    return stdout
  }
  const session = `/api/session/${encodeURIComponent(sessionId)}`
  try {
    const { data } = JSON.parse(await api('GET', `${session}/message?limit=20&order=desc`))
    const turn = data.filter((message) => message.time.created >= since)
    const prompt = turn.findLast((message) => message.type === 'user')
    const answered = turn.some((message) => message.content?.some(({ type }) => OUTPUT.has(type)))
    if (!prompt || answered) return false
    const boundary = JSON.stringify({ messageID: prompt.id, files: false })
    await api('POST', `${session}/revert/stage`, '-d', boundary)
    await api('POST', `${session}/revert/commit`)

    return true
  } catch {
    return false
  }
}
