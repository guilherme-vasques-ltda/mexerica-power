// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { decideConnectionAction } from '../../../apps/backend/src/mexerica/connection-policy.ts'
import { toolRevision } from '../../../apps/backend/src/mexerica/mcp-discovery/registration.ts'

function indexActions(actions) {
  const indexed = new Map()
  const names = new Set()

  for (const action of actions) {
    const name = action.name?.toLowerCase()

    if (!name || names.has(name)) throw new Error('Invalid or ambiguous action name')
    names.add(name)
    indexed.set(action.name, {
      schema: toolRevision(action),
      effects: action.effects ? [...new Set(action.effects)].sort() : null,
      verified: action.verified === true,
    })
  }

  return indexed
}

const identity = ({ account, connection, source }) => JSON.stringify([account, connection, source])

const allowed = (action, policy) => !!action && decideConnectionAction(policy, action).allowed

function completeActions(pages) {
  if (!Array.isArray(pages) || !pages.length) return null
  const actions = []
  const tokens = new Set()
  let expected = null

  for (const [index, page] of pages.entries()) {
    if ((index && expected === null) || page.requestedPageToken !== expected || page.truncated)
      return null
    if (!Array.isArray(page.actions)) return null
    actions.push(...page.actions)
    expected = page.nextPageToken ?? null
    if (expected !== null && tokens.has(expected)) return null
    tokens.add(expected)
  }

  return expected === null ? actions : null
}

function differences(before, after, policies) {
  const changes = []

  for (const name of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const old = before.get(name)
    const current = after.get(name)

    if (JSON.stringify(old) === JSON.stringify(current)) continue
    const kinds = []

    if (!old) kinds.push('added')
    else if (!current) kinds.push('removed')
    else {
      if (old.schema !== current.schema) kinds.push('schema')
      if (JSON.stringify(old.effects) !== JSON.stringify(current.effects)) kinds.push('effects')
      if (old.verified !== current.verified) kinds.push('verification')
    }
    const affected = policies.flatMap(({ agent, policy }) => {
      const previouslyAllowed = allowed(old, policy)
      const currentlyAllowed = allowed(current, policy)

      if (!previouslyAllowed && !currentlyAllowed) return []

      return [{ agent, inherited: !!policy?.inherited, previouslyAllowed, currentlyAllowed }]
    })

    changes.push({
      name,
      kinds,
      previousEffects: old?.effects ?? null,
      currentEffects: current?.effects ?? null,
      affected,
    })
  }

  return changes
}

/** Observes a completed listing. Permission records are read only and no action is dispatched. */
export function observeAccess(previous, listing, policies) {
  if (previous && identity(previous) !== identity(listing))
    return { status: 'different_account', baseline: previous, changes: [] }
  if (
    !Number.isSafeInteger(listing.revision) ||
    listing.revision < 0 ||
    (previous && listing.revision <= previous.revision)
  )
    return { status: 'stale', baseline: previous, changes: [] }
  const complete = completeActions(listing.pages)

  if (!complete) return { status: 'incomplete', baseline: previous, changes: [] }
  let actions

  try {
    actions = indexActions(complete)
  } catch {
    return { status: 'invalid_listing', baseline: previous, changes: [] }
  }
  const { account, connection, source, revision } = listing
  const baseline = { account, connection, source, revision, actions }
  const changes = previous ? differences(previous.actions, actions, policies) : []

  return { status: previous ? 'compared' : 'established', baseline, changes }
}
