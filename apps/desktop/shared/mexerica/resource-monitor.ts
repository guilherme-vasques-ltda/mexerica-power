export type ResourceUsage = { cpu: number | null; memory: number | null }
export type ResourceRow = ResourceUsage & { id: string; chat: string }
export type ResourceAction = 'stop' | 'end'
export type ResourceActionResult = { done: number; failed: number } | 'cancelled' | 'unavailable'

export const RESOURCE_MONITOR_BATCH = 50

export type ResourceMonitorApi = {
  resourceMonitorAvailable(): Promise<boolean>
  resourceMonitorList(team: string): Promise<ResourceRow[] | null>
  resourceMonitorAct(
    team: string,
    action: ResourceAction,
    ids: string[],
  ): Promise<ResourceActionResult>
}
