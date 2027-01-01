// Projects (MEP-500): the parts this server announces on /capabilities.
/** What this server supports: an app that finds a key missing hides that part. */
export const MEXERICA_PROJECTS_CAPABILITIES = {
  projects: 1,
  botProjects: 1,
  reposForBots: 1,
  projectCategories: 1,
} as const

/** What this server announces, with notes and the area only while the operator turns them on.
 * With the area, `projectBot` says each private project opens on its own Bot, and `projectRules` that it keeps
 * rules, in force or as drafts (MEP-1974).
 * With deliverables, `deliverableMentions` says the Bot reads a cited one with the permission of
 * the person who cites it (MEP-1308); an older server lacks it and the apps offer no citation. */
export const projectCapabilities = (
  notes: boolean,
  area = false,
  management = false,
  deliverables = false,
  deliverableComments = false,
  workflows = false,
  driveFolder = false,
  deliverableApprovals = false,
  decisionWrites = false,
  issues = false,
  wikiPages = false,
) => ({
  ...MEXERICA_PROJECTS_CAPABILITIES,
  ...(notes ? { projectNotes: 1, sealedProjectNotes: 1, projectDecisions: 1 } : {}),
  ...(notes && decisionWrites ? { projectDecisionWrites: 1 } : {}),
  ...(area
    ? {
        projectsArea: 1,
        projectBot: 1,
        projectAgents: 1,
        projectRules: 1,
        projectRuleExpiry: 1,
        projectRuleReceipt: 1,
      }
    : {}),
  ...(management ? { projectManagement: 1, projectFolders: 1 } : {}),
  ...(deliverables ? { deliverables: 1, deliverableMentions: 1, deliverableHistory: 1 } : {}),
  ...(notes && deliverables ? { decisionDeliveryChecks: 1 } : {}),
  ...(deliverables && deliverableApprovals ? { deliverableApprovals: 1 } : {}),
  ...(deliverables && deliverableComments ? { deliverableComments: 1 } : {}),
  ...(workflows ? { projectWorkflows: 1 } : {}),
  ...(driveFolder ? { projectDriveFolder: 1, projectOwnFolder: 1 } : {}),
  ...(issues ? { projectIssues: 1, projectIssueSplit: 1 } : {}),
  ...(wikiPages ? { projectWikiPages: 1 } : {}),
})
