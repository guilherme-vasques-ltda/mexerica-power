// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const TYPED_LINE_CAP = 2048

export type SelfLaunchVerdict = 'deny' | 'confirm'

const AGENTS = new Set([
  'aider',
  'amp',
  'appubot',
  'auggie',
  'claude',
  'cline',
  'codex',
  'copilot',
  'crush',
  'cursor-agent',
  'droid',
  'gemini',
  'goose',
  'grok',
  'kiro-cli',
  'mexerica',
  'nuphos',
  'opencode',
  'qodo',
  'qwen',
])

const AGENT_PACKAGES = new Set([
  '@anthropic-ai/claude-code',
  '@augmentcode/auggie',
  '@charmland/crush',
  '@factory/cli',
  '@github/copilot',
  '@google/gemini-cli',
  '@openai/codex',
  '@qwen-code/qwen-code',
  '@sourcegraph/amp',
  'aider-chat',
  'cline',
  'opencode-ai',
])

const RUNNERS = new Set(['bunx', 'dlx', 'npx', 'pnpx', 'uvx'])
const RUNNER_PAIRS = new Set([
  'bun x',
  'deno run',
  'npm exec',
  'pipx run',
  'pnpm dlx',
  'uv run',
  'yarn dlx',
])
const WRAPPERS = new Set([
  'caffeinate',
  'command',
  'doas',
  'env',
  'exec',
  'nice',
  'nohup',
  'setsid',
  'stdbuf',
  'sudo',
  'time',
  'timeout',
  'xargs',
])
const SHELLS = new Set(['bash', 'cmd', 'dash', 'fish', 'ksh', 'powershell', 'pwsh', 'sh', 'zsh'])

const BYPASS_FLAGS = [
  /^--dangerously-skip-permissions$/u,
  /^--allow-dangerously-skip-permissions$/u,
  /^--dangerously-bypass-approvals-and-sandbox$/u,
  /^--dangerously-allow-all$/u,
  /^--yolo$/u,
  /^--permission-mode=bypasspermissions$/iu,
  /^--approval-mode=yolo$/iu,
  /^--ask-for-approval=never$/u,
  /^--sandbox=danger-full-access$/u,
  /^--allow-all-tools$/u,
  /^--allow-all-paths$/u,
  /^--yes-always$/u,
  /^--auto-approve$/u,
  /^--no-confirm(?:ations?)?$/u,
  /^--skip-permissions(?:-unsafe)?$/u,
  /^--trust-all-tools$/u,
]

const BYPASS_FLAG_PAIRS: readonly [RegExp, RegExp][] = [
  [/^--permission-mode$/u, /^bypasspermissions$/iu],
  [/^--approval-mode$/u, /^yolo$/iu],
  [/^(?:--ask-for-approval|-a)$/u, /^never$/u],
  [/^(?:--sandbox|-s)$/u, /^danger-full-access$/u],
]

const SHORT_BYPASS_FLAGS: Readonly<Record<string, RegExp>> = {
  amp: /^-x$/u,
  'cursor-agent': /^(?:-f|--force)$/u,
  gemini: /^-y$/u,
  qwen: /^-y$/u,
}

const commandBase = (word: string) =>
  (word.split(/[\\/]/u).pop() ?? '').replace(/\.(?:exe|cmd|ps1|bat)$/iu, '').toLowerCase()

function stripOuterQuotes(token: string): string {
  if (token.length < 2) return token
  const first = token[0]
  const last = token.at(-1)

  return (first === '"' && last === '"') || (first === "'" && last === "'")
    ? token.slice(1, -1)
    : token
}

function splitCommandSegments(input: string): string[][] {
  const segments: string[][] = []
  let words: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  const pushWord = () => {
    if (!current) return
    words.push(stripOuterQuotes(current))
    current = ''
  }
  const pushSegment = () => {
    pushWord()
    if (words.length === 0) return
    segments.push(words)
    words = []
  }

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!

    if (ch === '\\' && quote !== "'" && i + 1 < input.length) {
      current += input[i + 1]!
      i++
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '\n' || ch === '\r' || ch === '`') {
      pushSegment()
      continue
    }
    if (/\s/u.test(ch)) {
      pushWord()
      continue
    }
    current += ch
  }
  pushSegment()

  return segments
}

function extractSubstitutions(input: string): string[] {
  const found: string[] = []
  const rx = /\$\(([^()]{1,512})\)/gu

  for (const match of input.matchAll(rx)) if (match[1]) found.push(match[1])

  return found
}

function resolveAgent(words: readonly string[]): { name: string; args: string[] } | null {
  let i = 0

  while (i < words.length) {
    const word = words[i]!

    if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(word) || WRAPPERS.has(commandBase(word))) {
      i++
      while (i < words.length && words[i]!.startsWith('-')) i++
      continue
    }
    break
  }

  const head = words[i]

  if (!head) return null
  const headBase = commandBase(head)
  const pair = `${headBase} ${(words[i + 1] ?? '').toLowerCase()}`

  if (RUNNERS.has(headBase) || RUNNER_PAIRS.has(pair)) {
    i += RUNNER_PAIRS.has(pair) ? 2 : 1
    while (i < words.length && words[i]!.startsWith('-')) i++
    const target = words[i]

    if (!target) return null
    const pkg = target.startsWith('@')
      ? target.replace(/^(@[^/]+\/[^@]+)@.*$/u, '$1').toLowerCase()
      : target.replace(/@.*$/u, '').toLowerCase()
    const pkgBase = commandBase(pkg)

    if (AGENT_PACKAGES.has(pkg) || AGENTS.has(pkgBase))
      return { name: AGENTS.has(pkgBase) ? pkgBase : pkg, args: words.slice(i + 1) }

    return null
  }

  return AGENTS.has(headBase) ? { name: headBase, args: words.slice(i + 1) } : null
}

function hasBypassFlag(name: string, args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!

    if (BYPASS_FLAGS.some((rx) => rx.test(arg))) return true
    if (BYPASS_FLAG_PAIRS.some(([flag, val]) => flag.test(arg) && val.test(args[i + 1] ?? '')))
      return true
    if (SHORT_BYPASS_FLAGS[name]?.test(arg)) return true
  }

  return false
}

/** Detects typing a coding-agent CLI launch; returns 'deny' when approval/sandbox checks are bypassed. */
export function detectSelfLaunch(text: string): SelfLaunchVerdict | null {
  let verdict: SelfLaunchVerdict | null = null

  const inspect = (source: string, depth: number) => {
    for (const sub of extractSubstitutions(source)) {
      if (depth < 2) inspect(sub, depth + 1)
      if (verdict === 'deny') return
    }
    for (const words of splitCommandSegments(source)) {
      const agent = resolveAgent(words)

      if (agent) {
        if (hasBypassFlag(agent.name, agent.args)) {
          verdict = 'deny'

          return
        }
        verdict = 'confirm'
      }
      if (depth < 2 && SHELLS.has(commandBase(words[0] ?? ''))) {
        for (const arg of words.slice(1)) {
          if (/\s/u.test(arg)) inspect(arg, depth + 1)
          if (verdict === 'deny') return
        }
      }
    }
  }

  inspect(text, 0)

  return verdict
}

function applyChunk(previous: string, chunk: string): string {
  let buf = previous

  for (let i = 0; i < chunk.length; i++) {
    const ch = chunk[i]!

    if (ch === '\b' || ch === '\u007f') {
      buf = buf.slice(0, -1)
      continue
    }
    if ((ch === '\n' || ch === '\r') && !buf.endsWith('\\')) {
      buf = ''
      continue
    }
    buf += ch
  }

  return buf.length > TYPED_LINE_CAP ? buf.slice(-TYPED_LINE_CAP) : buf
}

/** Tracks the active typed line per Skyberga session and window so split commands are validated together. */
export class TypedLineTracker {
  private scopeKey: string | null = null
  private buffer = ''

  /** Returns the combined text that would be typed without mutating state (idempotent across repeated checks). */
  preview(scopeKey: string, chunk: string): string {
    const base = this.scopeKey === scopeKey ? this.buffer : ''

    return base + chunk
  }

  /** Commits a dispatched typed chunk into the active buffer, resetting when scope changes. */
  commit(scopeKey: string, chunk: string): void {
    const base = this.scopeKey === scopeKey ? this.buffer : ''

    this.scopeKey = scopeKey
    this.buffer = applyChunk(base, chunk)
  }

  clear(): void {
    this.scopeKey = null
    this.buffer = ''
  }

  current(scopeKey: string): string {
    return this.scopeKey === scopeKey ? this.buffer : ''
  }
}
