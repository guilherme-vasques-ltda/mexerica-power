import { asksCard, confirmReason } from './confirm-policy.ts'
import { paysNow } from './pay-labels.ts'
import type { AxSnapshot } from './ax-snapshot.ts'
import type { WorkStep } from './work-step.ts'
import type { Observation } from './observation.ts'
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

const SUMMARY = 'AXDisclosureTriangle'

export function asExpansion(planned: WorkStep): WorkStep {
  const { step, selector, said } = planned

  if (
    planned.ends !== 'send' ||
    said.ends !== undefined ||
    said.to !== undefined ||
    (said.what !== undefined && said.what !== 'other') ||
    planned.lands ||
    step?.action !== 'click' ||
    step.args.button !== 'left' ||
    step.args.to ||
    selector?.role !== SUMMARY ||
    !/[?？؟]/u.test(selector.redactedLabel) ||
    paysNow(selector.redactedLabel, false)
  )
    return planned

  return { ...planned, expand: true, ends: null, mark: null }
}

export function sameSummary(request: ActionIntent, observed: Observation, tab: string) {
  const { intent, lock, aim } = observed
  const { role, redactedLabel } = intent.target.semantic

  return (
    lock === null &&
    !aim?.cut &&
    intent.browser === null &&
    intent.grant.mode === 'act' &&
    intent.action === 'click' &&
    intent.args.button === 'left' &&
    !intent.args.to &&
    role === SUMMARY &&
    role === request.target.semantic.role &&
    redactedLabel === request.target.semantic.redactedLabel &&
    !!tab &&
    observed.tab?.() === tab
  )
}

export function nativeSummary(state: AxSnapshot | undefined, token: string, name: string) {
  if (
    !state?.frontmost ||
    state.bundleId !== 'com.apple.Safari' ||
    !state.site ||
    !state.tab ||
    state.cut ||
    confirmReason({ ...state, url: state.site }) ||
    asksCard(state.nodes)
  )
    return false
  const found = state.nodes.filter(
    (node) => node.role === SUMMARY && [node.title, node.label, node.description].includes(name),
  )
  const [only] = found

  if (!only || found.length !== 1 || only.element_token !== token) return false
  const parent = state.nodes.find((node) => node.index === only.parent_index)

  return (
    only.subrole === 'AXSummary' &&
    only.title === name &&
    ![only.label, only.description].some(
      (text) => text && (text !== name || paysNow(text, false)),
    ) &&
    (parent?.role === 'AXWebArea' ||
      (parent?.role === 'AXGroup' && parent.subrole === 'AXDetails')) &&
    !paysNow(name, false)
  )
}
