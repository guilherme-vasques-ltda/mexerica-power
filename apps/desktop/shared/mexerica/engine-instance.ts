const MARKER = '_mexerica-engine_'
const LOCAL_ENGINE =
  /^local_.+_mexerica-engine_(engine-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/**
 * The engine profile id inside a local engine runtime id
 * (`local_<owner>_<device>_mexerica-engine_engine-<uuid>`). Any other runtime gives null.
 */
export function engineInstanceId(runtimeId: string | undefined): string | null {
  if (!runtimeId || runtimeId.indexOf(MARKER) !== runtimeId.lastIndexOf(MARKER)) return null

  return LOCAL_ENGINE.exec(runtimeId)?.[1] ?? null
}
