// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

// Operator-controlled directory of executable code. Blank means text-only.
export function mexericaMemoryConfig() {
  return {
    memoryEncoderDir: optional('MEXERICA_MEMORY_ENCODER_DIR'),
    memoryRecallSubject: bool('MEXERICA_MEMORY_RECALL_SUBJECT', true),
    // Project notes on the server (MEP-501). On unless the operator turns them off with MEXERICA_PROJECT_NOTES=false.
    wikiReferences: bool('MEXERICA_WIKI_REFERENCES', true),
    projectNotes: bool('MEXERICA_PROJECT_NOTES', true),
    projectDecisionWrites: bool('MEXERICA_PROJECT_DECISION_WRITES', true),
    // A project's Wiki, a book its owner's AI writes and keeps up to date (MEP-2771). On unless the operator turns it off.
    projectWiki: bool('MEXERICA_PROJECT_WIKI', true),
    // Each person's groups inside a project, and Capy linked to one (MEP-620). On unless the operator turns it off.
    projectsArea: bool('MEXERICA_PROJECTS_AREA', true),
    // One conversation per shared project (MEP-2716). Off until the app has its screen.
    projectTalk: bool('MEXERICA_PROJECT_TALK', false),
    // The page that lists and manages every project (MEP-1293). On unless the operator turns it off.
    projectManagement: bool('MEXERICA_PROJECT_MANAGEMENT', true),
    // The page where each person says which of their Vault items a project may use (MEP-2945). Off hides the
    // page only: what was chosen still holds.
    projectVault: bool('MEXERICA_PROJECT_VAULT', true),
  }
}
