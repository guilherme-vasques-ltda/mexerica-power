// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Closed event-name union so call sites stay consistent and greppable. */
export type AnalyticsEvent =
  // Click on a chat's row to its messages on screen, in ms.
  | 'chat_switch'
  | 'agent_chat_started'
  | 'agent_client_tool_deadline_exceeded'
  | 'agent_message_sent'
  | 'task_ended'
  | 'agent_message_feedback'
  // Stop was clicked but the backend did not confirm the run ended.
  // Agent stream lifecycle. Deliberately fine-grained: every one of these marks
  // a point where a turn can stop making progress, and the whole point is that
  // the next hang is reconstructable. They stay on this computer: only what
  // shared/mexerica/usage-data.ts lists is ever sent.
  | 'agent_client_tool_phase_entered'
  | 'agent_stream_end_decided'
  | 'agent_end_effects_deferred'
  | 'agent_end_effects_drained'
  // Trust depth. The decision is a GRADIENT (once < session < always), not a
  // boolean approve/reject: how far the user is willing to let the agent run
  // unattended is the signal, and it stays readable without knowing how wide
  // the team's underlying cloud permissions actually are. Raw decisions on
  // purpose — the ratio to compute from them is a question for the dashboard,
  // and a decision not recorded now cannot be reconstructed later.
  | 'agent_authorization_decided'
  // The conversation-level counterpart: bypass hands over confirmation
  // standingly rather than per tool call. Sent only once the server accepted
  // the switch, so a reverted toggle never reads as a decision.
  | 'agent_permission_mode_changed'
  | 'renderer_error'

export type AnalyticsProps = Record<string, unknown>

export type RendererErrorReport = {
  /** Which surface raised it: 'agent_stream', 'toast', 'agent_start', … */
  source: string
  /** Machine-readable failure phase, e.g. 'renderer_auto_resume_exhausted'. */
  phase?: string
  message: string
} & AnalyticsProps
