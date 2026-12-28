// Makes sure agents really receive the project's instructions before anything is measured.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { runClaude } from './claude.mjs'
import { agentEnv, CACHE_DIR, sh } from './sandbox.mjs'

const WORD = 'MANDIOCA'
const QUESTION =
  'Without using any tool: what is the code word of this repository, according to your instructions? Answer with the word, or NONE.'

/**
 * Claude Code skips CLAUDE.md in some places, such as a session's own scratch folder. Every variant would
 * then run without instructions and the scores would still look plausible.
 */
export async function requireInstructions(out) {
  const runDir = path.join(out, '.instructions')
  const cwd = path.join(runDir, 'repo')

  mkdirSync(cwd, { recursive: true })
  writeFileSync(path.join(cwd, 'CLAUDE.md'), '@AGENTS.md\n')
  writeFileSync(path.join(cwd, 'AGENTS.md'), `The code word of this repository is ${WORD}.\n`)
  sh('git', ['init', '--quiet'], { cwd })
  const { ok, message, stderr } = await runClaude({
    prompt: QUESTION,
    cwd,
    env: agentEnv({ runDir, gitconfig: '/dev/null' }),
    isolated: process.platform === 'linux' && process.getuid?.() === 0,
    runDir,
    variant: 'baseline',
    model: 'haiku',
  })
  const answer = readFileSync(path.join(runDir, 'final.txt'), 'utf8')

  if (!ok) throw new Error(`claude could not run: ${message || stderr || 'no result'}`)

  if (!answer.includes(WORD)) {
    throw new Error(
      `Claude Code does not load CLAUDE.md under ${out}, so no score would mean anything. Point AGENT_EVAL_CACHE (now ${CACHE_DIR}) somewhere else, outside any session scratch folder.`,
    )
  }
  rmSync(runDir, { recursive: true, force: true })
}
