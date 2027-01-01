// The mark on a reply copied from a cited Agent's side conversation into the project's (MEP-2961):
// written by the server alone, kept free of imports for the metadata parser.
export function keptProjectCited(metadata: { projectCited?: unknown; source?: string }) {
  return metadata.projectCited === true && metadata.source === 'agent.thread'
    ? { projectCited: true as const }
    : {}
}
