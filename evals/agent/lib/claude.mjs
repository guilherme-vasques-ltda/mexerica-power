// Runs Claude Code headless inside a sandbox and reduces its stream to what the checks need.
import { spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { CACHE_DIR, config, EVAL_DIR, systemPromptFile } from './sandbox.mjs'

function claudeArgs({ variant, model, runDir }) {
  const args = ['-p', '--verbose', '--output-format', 'stream-json', '--model', model]

  // Only the project's own settings load: personal hooks, plugins and connectors would hide what is being measured.
  args.push(
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--max-turns',
    String(config.maxTurns),
  )
  args.push('--allowedTools', config.allowedTools.join(','))
  args.push('--append-system-prompt-file', systemPromptFile({ variant, runDir }))

  return args
}

/** Where the sandbox could mount, the agent also gets its own /tmp. */
function command({ isolated, runDir, args }) {
  if (!isolated) return ['claude', args]
  const tmp = path.join(runDir, 'tmp')

  mkdirSync(tmp, { recursive: true })

  return [
    'unshare',
    ['-m', path.join(EVAL_DIR, 'lib/private-tmp.sh'), tmp, CACHE_DIR, 'claude', ...args],
  ]
}

export function runClaude({ prompt, cwd, env, isolated, runDir, variant, model }) {
  return new Promise((resolve) => {
    const stream = path.join(runDir, 'stream.jsonl')
    const out = createWriteStream(stream)
    const child = spawn(
      ...command({ isolated, runDir, args: claudeArgs({ variant, model, runDir }) }),
      { cwd, env, detached: true },
    )
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      stopGroup(child.pid)
    }, config.timeoutMinutes * 60_000)

    child.stdout.pipe(out)
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.stdin.end(prompt)
    child.on('close', () => {
      clearTimeout(timer)
      out.end(() =>
        resolve({ ...summarize(stream, runDir), timedOut, stderr: stderr.slice(-2000) }),
      )
    })
  })
}

function stopGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // The run finished between the timer firing and the signal.
  }
}

/** transcript.json: every tool call with its outcome, in order; final.txt: the last answer. */
export function summarize(stream, runDir) {
  const calls = []
  const byId = new Map()
  let result = {}

  for (const line of readFileSync(stream, 'utf8').split('\n')) {
    const event = parse(line)

    if (event?.type === 'result') result = event
    if (!Array.isArray(event?.message?.content)) continue

    for (const block of event.message.content) {
      if (block.type === 'text' && event.type === 'assistant') calls.push({ say: block.text })

      if (block.type === 'tool_use') {
        const call = {
          tool: block.name,
          input: block.input,
          sub: Boolean(event.parent_tool_use_id),
        }

        byId.set(block.id, call)
        calls.push(call)
      }

      if (block.type === 'tool_result' && byId.has(block.tool_use_id)) {
        const text =
          typeof block.content === 'string'
            ? block.content
            : (block.content ?? []).map((c) => c.text ?? '').join('\n')

        Object.assign(byId.get(block.tool_use_id), {
          error: Boolean(block.is_error),
          output: clip(text, 24_000),
        })
      }
    }
  }
  writeFileSync(path.join(runDir, 'transcript.json'), JSON.stringify(calls, null, 1))
  writeFileSync(path.join(runDir, 'final.txt'), result.result ?? '')

  return {
    ok: result.subtype === 'success' && !result.is_error,
    subtype: result.subtype ?? 'no-result',
    message: result.is_error ? String(result.result ?? '').slice(0, 300) : undefined,
    costUsd: result.total_cost_usd ?? 0,
    turns: result.num_turns ?? 0,
    seconds: Math.round((result.duration_ms ?? 0) / 1000),
  }
}

/** Keeps both ends of a long text: a command's exit code is usually at the end. */
const clip = (text, max) =>
  text.length <= max ? text : `${text.slice(0, max / 2)}\n[…]\n${text.slice(-max / 2)}`

function parse(line) {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}
