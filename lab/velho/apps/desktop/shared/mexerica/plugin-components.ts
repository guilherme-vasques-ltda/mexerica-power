// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** Components the Desktop downloads on demand (MEP-980), as the Plugins page sees them. */
export const COMPONENT_IDS = ['whatsapp-bridge', 'wacli'] as const
export type ComponentId = (typeof COMPONENT_IDS)[number]

export type ComponentAction = 'install' | 'update' | 'rollback' | 'uninstall'

/** Why the last action or check failed, in words the page turns into text. */
export type ComponentProblem =
  'download' | 'unsigned' | 'checksum' | 'older' | 'unsupported' | 'foreign' | 'other'

export type ComponentStatus = {
  id: ComponentId
  /** The version installed on this computer, if any. */
  installed?: string
  /** Where a tool the person runs by hand is: once installed, or where another file is in its way. */
  program?: string
  /** The version kept to go back to. */
  previous?: string
  /** The newest version the signed feed names, once checked. */
  latest?: string
  /** An action running now. */
  busy?: ComponentAction | 'check'
  problem?: ComponentProblem
}

/** A component's name, the product's own, the same in every language. */
export const componentName = (id: ComponentId) =>
  ({ 'whatsapp-bridge': 'WhatsApp', wacli: 'wacli' })[id]

export const isComponentId = (value: unknown): value is ComponentId =>
  COMPONENT_IDS.includes(value as ComponentId)

/** Whether a newer version than the installed one is announced. */
export function hasUpdate(status: ComponentStatus): boolean {
  if (!status.installed || !status.latest) return false
  const [a, b] = [status.latest, status.installed].map((v) => v.split('.').map(Number))

  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0)

  return false
}

export type PluginComponentsWindowApi = {
  mexericaComponents(): Promise<ComponentStatus[]>
  /** Reads each component's signed feed now. */
  mexericaComponentsCheck(): Promise<ComponentStatus[]>
  mexericaComponentAction(id: ComponentId, action: ComponentAction): Promise<ComponentStatus[]>
  onMexericaComponents(cb: (state: ComponentStatus[]) => void): () => void
}
