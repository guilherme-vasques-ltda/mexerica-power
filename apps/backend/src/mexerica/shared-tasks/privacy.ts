export const SHARED_TASKS_COLLECTION = 'mexerica_shared_human_tasks'

export function isSharedTaskPath(path: string): boolean {
  return (
    /^\/teams\/[^/]+\/mexerica-shared-tasks(?:\/|$)/u.test(path) ||
    /^\/teams\/[^/]+\/mexerica-projects\/[^/]+\/workflows\/runs\/[^/]+\/person-question$/u.test(
      path,
    )
  )
}
