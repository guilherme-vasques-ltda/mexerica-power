/** Which of a call's frames say a helper made it, so the Bot's own steps stay apart from theirs. */
export function helperMarks(event: Record<string, unknown>) {
  return {
    ...(typeof event.parentToolUseId === 'string' && event.parentToolUseId
      ? { parentToolUseId: event.parentToolUseId }
      : {}),
    ...(event.subagent === true ? { subagent: true as const } : {}),
  }
}
