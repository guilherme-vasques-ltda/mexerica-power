import type { OpenAbPermissionOption } from '@/lib/claude-code-preview/openab-acp-session'

/**
 * The answers a card may offer when each call has to be decided by the person: allow this once, or
 * refuse it. An answer that would stand for later calls ("always allow") is left out, so it can be
 * neither offered nor chosen: a standing rule would take the calls that follow out of the asking.
 * A runtime that offers nothing else is left with the refusal.
 */
export const onceOnly = (options: OpenAbPermissionOption[]) =>
  options.filter((option) => option.kind === 'allow_once' || option.kind === 'reject_once')
