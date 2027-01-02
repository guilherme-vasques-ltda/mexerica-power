// What each AI can do in Mexerica (MEP-2767). The server and the Desktop each type this table by
// their own list of AIs, so an AI without a row, or a row without a capability, fails the build.

/**
 * `native`: the AI's program does it and Mexerica uses it. `mexerica`: Mexerica does it for any AI.
 * `partial`: only part of it, or it depends on the person's program. `none`: not done.
 */
export type Support = 'native' | 'mexerica' | 'partial' | 'none'

export const CAPABILITIES = [
  // Takes a message while a turn runs. The runtime's own announcement still decides a live session.
  // apps/runtime/image: acp-shim.mjs `promptSteering`, codex-acp/patch-adapter.mjs `steering`,
  // claude-agent-acp/session-state.mjs `nuphosSteer`.
  'midTurn',
  // Stops a running turn. apps/backend lib/claude-code-preview/turn-cancel.ts; acp-shim.mjs.
  'interrupt',
  // Goals. apps/backend mexerica/goals/service.ts (any AI); Claude and Codex adapters add their own.
  'goals',
  // Helpers of its own. apps/backend preview-tools/threads.ts `create_thread` for any AI;
  // preview-agent-update.ts (Claude) and apps/runtime mexerica/opencode-subagents.mjs are native.
  'subagents',
  // Compacts its session. apps/backend mexerica/manual-compaction/outcome.ts
  // `nativeCompactCommand`; the others are renewed by service.ts.
  'compaction',
  // Rewinds a conversation. apps/backend mexerica/rewind/rules.ts, which never asks which AI.
  'rewind',
  // Automations follow the list of what they may do alone; `partial` is only refused another
  // channel. apps/backend mexerica/automation-permissions/decide.ts `automationRun`.
  'automationPermissions',
  // Reaches the tools the caller brings. acp-shim.mjs `mcpServers`, and the Claude and Codex
  // patch-adapter.mjs; the Mexerica engine has only the conversation's tools.
  'callerTools',
  // Runs on a Windows computer. apps/desktop api/local-agent-providers.ts, electron
  // local-runtime/agent-cli-install.ts and apps/backend mexerica/engine/report.ts.
  'windows',
] as const

export type Capability = (typeof CAPABILITIES)[number]

export type CapabilityRow = Record<Capability, Support>

/** Cursor, CodeBuddy and MiniMax Code: plain ACP programs that run on macOS and Linux. */
const PLAIN_UNIX_AGENT = {
  midTurn: 'none',
  interrupt: 'native',
  goals: 'mexerica',
  subagents: 'mexerica',
  compaction: 'mexerica',
  rewind: 'mexerica',
  automationPermissions: 'none',
  callerTools: 'native',
  windows: 'none',
} as const satisfies CapabilityRow

export const AGENT_CAPABILITIES = {
  'claude-code': {
    midTurn: 'native',
    interrupt: 'native',
    goals: 'native',
    subagents: 'native',
    compaction: 'native',
    rewind: 'mexerica',
    automationPermissions: 'mexerica',
    callerTools: 'native',
    windows: 'native',
  },
  codex: {
    midTurn: 'native',
    interrupt: 'native',
    goals: 'native',
    subagents: 'mexerica',
    compaction: 'native',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'native',
    windows: 'native',
  },
  grok: {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'mexerica',
    compaction: 'mexerica',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'native',
    windows: 'native',
  },
  antigravity: {
    midTurn: 'native',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'mexerica',
    compaction: 'mexerica',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'native',
    windows: 'native',
  },
  opencode: {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'native',
    compaction: 'native',
    rewind: 'mexerica',
    automationPermissions: 'partial',
    callerTools: 'native',
    windows: 'native',
  },
  hermes: {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'mexerica',
    compaction: 'native',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'native',
    windows: 'native',
  },
  dsh: {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'mexerica',
    compaction: 'mexerica',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'native',
    windows: 'native',
  },
  pi: {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'mexerica',
    compaction: 'native',
    rewind: 'mexerica',
    automationPermissions: 'partial',
    callerTools: 'mexerica',
    windows: 'native',
  },
  cursor: PLAIN_UNIX_AGENT,
  codebuddy: PLAIN_UNIX_AGENT,
  minimax: PLAIN_UNIX_AGENT,
  custom: {
    midTurn: 'partial',
    interrupt: 'partial',
    goals: 'mexerica',
    subagents: 'partial',
    compaction: 'mexerica',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'partial',
    windows: 'none',
  },
  'mexerica-engine': {
    midTurn: 'none',
    interrupt: 'native',
    goals: 'mexerica',
    subagents: 'none',
    compaction: 'mexerica',
    rewind: 'mexerica',
    automationPermissions: 'none',
    callerTools: 'partial',
    windows: 'native',
  },
} as const satisfies Record<string, CapabilityRow>
