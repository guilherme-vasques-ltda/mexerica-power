// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const origins = ['composio', 'official']

function statusOf(actions, probes, { provider, account, capability, origin }) {
  const declarations = actions.filter(
    (item) =>
      item.provider === provider && item.capability === capability && item.origin === origin,
  )

  if (!declarations.length) return { status: 'not_declared' }
  if (declarations.length !== 1) return { status: 'declaration_ambiguous' }
  const [action] = declarations
  const matching = probes.filter(
    (probe) =>
      probe.provider === provider &&
      probe.account === account &&
      probe.origin === origin &&
      probe.capability === capability &&
      probe.action === action.name,
  )

  if (!matching.length) return { status: 'declared_only', action: action.name }
  if (matching.every((probe) => probe.result === 'completed' && probe.target && probe.receipt))
    return { status: 'fixture_completed', action: action.name }
  if (matching.some((probe) => probe.result === 'denied'))
    return { status: 'fixture_denied', action: action.name }

  return { status: 'fixture_incomplete', action: action.name }
}

/** Compares only fixture evidence for the named provider account and capability. */
export function compareCoverage(actions, probes, { provider, account, capabilities }) {
  return capabilities.map((capability) => ({
    provider,
    capability,
    evidence: 'synthetic',
    ...Object.fromEntries(
      origins.map((origin) => [
        origin,
        statusOf(actions, probes, { provider, account, capability, origin }),
      ]),
    ),
  }))
}
