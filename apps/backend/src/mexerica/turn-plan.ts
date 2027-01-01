/** The turn with its account's plan; one no computer ran has none, and loads nothing to say so. */
export async function turnWithPlan<T extends { runtimeId?: string }>(
  turn: T,
): Promise<T & { accountPlan?: boolean }> {
  if (!turn.runtimeId) return turn
  const { withAccountPlan } = await import('./account-plan')

  return withAccountPlan(turn)
}
