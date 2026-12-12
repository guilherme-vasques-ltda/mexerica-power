// Reserved by dispatch. Recognizing the key only restricts an execution, never grants access.
export const BERGA_STEP_KEY_PREFIX = 'berga:'

export function isBergaStep(key?: string) {
  return key?.startsWith(BERGA_STEP_KEY_PREFIX) && /^berga:[a-f0-9]{16}:[a-f0-9]{24}:\d+$/.test(key)
}
