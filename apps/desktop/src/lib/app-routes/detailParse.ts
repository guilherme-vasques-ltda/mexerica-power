// The drill-down a team page's path segment names; the name is a placeholder
// until the page loads the real one.
import type { NavigationSnapshot } from './types.ts'

export function mapFocus(query: URLSearchParams) {
  const view = query.get('view')
  const step = query.get('step')

  return view && step && view.length <= 64 && step.length <= 64 ? { focus: { view, step } } : {}
}

export function designFocus(query: URLSearchParams) {
  const approval = query.get('approval')

  return approval && /^[a-f0-9]{24}$/.test(approval) ? { approval } : {}
}

export function architectureDetailOf(
  diagramId: string | undefined,
  query: URLSearchParams,
): Partial<NavigationSnapshot> {
  return diagramId
    ? { architectureDetail: { diagramId, diagramName: 'Diagram', ...mapFocus(query) } }
    : {}
}

export function designDetailOf(
  designId: string | undefined,
  query: URLSearchParams,
): Partial<NavigationSnapshot> {
  return designId ? { designDetail: { designId, designName: 'Design', ...designFocus(query) } } : {}
}
