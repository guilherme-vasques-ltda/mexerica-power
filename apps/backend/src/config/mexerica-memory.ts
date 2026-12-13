// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

// Operator-controlled directory of executable code. Blank means text-only.
export function mexericaMemoryConfig() {
  return {
    memoryEncoderDir: optional('MEXERICA_MEMORY_ENCODER_DIR'),
    // Project notes on the server (MEP-501). Off until every app speaks them.
    projectNotes: bool('MEXERICA_PROJECT_NOTES', false),
  }
}
