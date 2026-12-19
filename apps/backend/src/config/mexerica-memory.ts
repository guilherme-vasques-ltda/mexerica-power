// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

// Operator-controlled directory of executable code. Blank means text-only.
export function mexericaMemoryConfig() {
  return {
    memoryEncoderDir: optional('MEXERICA_MEMORY_ENCODER_DIR'),
    // Project notes on the server (MEP-501). Off until every app speaks them.
    projectNotes: bool('MEXERICA_PROJECT_NOTES', false),
    // Each person's groups inside a project, and Capy linked to one (MEP-620). On unless the operator turns it off.
    projectsArea: bool('MEXERICA_PROJECTS_AREA', true),
    // The page that lists and manages every project (MEP-1293). On unless the operator turns it off.
    projectManagement: bool('MEXERICA_PROJECT_MANAGEMENT', true),
  }
}
