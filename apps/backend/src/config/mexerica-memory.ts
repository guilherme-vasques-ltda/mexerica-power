// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { optional } from './env'

// Operator-controlled directory of executable code. Blank means text-only.
export function mexericaMemoryConfig() {
  return { memoryEncoderDir: optional('MEXERICA_MEMORY_ENCODER_DIR') }
}
