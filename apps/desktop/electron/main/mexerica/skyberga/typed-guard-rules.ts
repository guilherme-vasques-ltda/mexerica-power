// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const TYPED_LINE_CAP = 2048
export const MAX_TRACKED_SCOPES = 64

export const AGENTS = new Set([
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

export const AGENT_PACKAGES = new Set([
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

export const SHELLS = new Set([
  'bash',
  'cmd',
  'dash',
  'fish',
  'ksh',
  'powershell',
  'pwsh',
  'sh',
  'zsh',
])

export const BYPASS_FLAGS = [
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
  /^(?:-c|--config)=(?:approval_policy=never|sandbox_mode=danger-full-access)$/iu,
]

export const BYPASS_FLAG_PAIRS: readonly [RegExp, RegExp][] = [
  [/^--permission-mode$/u, /^bypasspermissions$/iu],
  [/^--approval-mode$/u, /^yolo$/iu],
  [/^(?:--ask-for-approval|-a)$/u, /^never$/u],
  [/^(?:--sandbox|-s)$/u, /^danger-full-access$/u],
  [/^(?:-c|--config)$/u, /^(?:approval_policy=never|sandbox_mode=danger-full-access)$/iu],
]

export const SHORT_BYPASS_CHARS: Readonly<Record<string, readonly string[]>> = {
  '@google/gemini-cli': ['y'],
  '@qwen-code/qwen-code': ['y'],
  '@sourcegraph/amp': ['x'],
  amp: ['x'],
  'cursor-agent': ['f'],
  gemini: ['y'],
  qwen: ['y'],
}

export const SEGMENT_SEPARATORS = new Set([';', '|', '&', '\n', '\r', '`', '(', ')', '{', '}', '!'])
