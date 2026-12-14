// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

// Operator-controlled directory of executable code. Blank means text-only.
export function mexericaMemoryConfig() {
  return {
    memoryEncoderDir: optional('MEXERICA_MEMORY_ENCODER_DIR'),
    // Project notes on the server (MEP-501). Off until every app speaks them.
    projectNotes: bool('MEXERICA_PROJECT_NOTES', false),
    // Each person's groups inside a project, and Capy linked to one (MEP-620). Off until the apps ship it.
    projectsArea: bool('MEXERICA_PROJECTS_AREA', false),
  }
}
