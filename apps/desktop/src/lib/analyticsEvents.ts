// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Closed event-name union so call sites stay consistent and greppable. */
export type AnalyticsEvent =
  | 'app_ready'
  | 'login'
  | 'logout'
  | 'team_switched'
  | 'navigation'
  // Click on a chat's row to its messages on screen, in ms.
  | 'chat_switch'
  | 'agent_chat_started'
  | 'agent_client_tool_deadline_exceeded'
  | 'agent_message_sent'
  | 'agent_message_queued'
  | 'agent_message_feedback'
  | 'agent_response_stopped'
  // Stop was clicked but the backend did not confirm the run ended.
  | 'agent_response_stop_failed'
  | 'agent_tool_call_incomplete'
  // Agent stream lifecycle. Deliberately fine-grained: every one of these marks
  // a point where a turn can stop making progress, and the whole point is that
  // the next hang is reconstructable from PostHog alone.
  | 'agent_client_tool_phase_entered'
  | 'agent_client_tool_phase_stalled'
  | 'agent_stream_end_decided'
  | 'agent_resume_dispatched'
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
  | 'agent_conversation_deleted'
  | 'agent_memories_opened'
  | 'agent_star_strip_clicked'
  | 'agent_star_strip_dismissed'
  | 'pod_deleted'
  | 'deployment_restarted'
  | 'node_cordoned'
  | 'port_forward_started'
  | 'port_forward_stopped'
  | 'ssh_terminal_opened'
  | 'cluster_selected'
  | 'resource_yaml_viewed'
  | 'pod_logs_viewed'
  | 'link_copied'
  | 'theme_changed'
  | 'file_selected'
  | 'update_install_clicked'
  | 'renderer_error'

export type AnalyticsProps = Record<string, unknown>

export type RendererErrorReport = {
  /** Which surface raised it: 'agent_stream', 'toast', 'agent_start', … */
  source: string
  /** Machine-readable failure phase, e.g. 'renderer_auto_resume_exhausted'. */
  phase?: string
  message: string
} & AnalyticsProps
