/**
 * Whether this team's server keeps projects. An old one answers 404 and reads as no, so the app
 * keeps its local folders only.
 */
export type ProjectCapabilities = {
  projects: boolean
  wikiSelection?: boolean
  projectWiki?: boolean
  projectFromSelection?: boolean
  wikiReader?: boolean
  notes: boolean
  privateNotes: boolean
  decisions?: boolean
  decisionWrites?: boolean
  /** The Projects area with groups (MEP-620); off unless the server says so. */
  area: boolean
  /** The page that lists and manages every project (MEP-1293). */
  management: boolean
  /** Each computer's folders of a project, and their states (MEP-1314). */
  folders: boolean
  /** A repository can stay linked while Bots stop getting it. */
  reposForBots: boolean
  categories: boolean
  /** A project may point to a folder of the team's Drive (MEP-1608). */
  driveFolder: boolean
  /** The server makes a project's folder in Drive. */
  ownFolder?: boolean
  /** Each project opens on its own Bot (MEP-1974). */
  bot: boolean
  /** Other Agents answer in a project's conversation when cited (MEP-2961). */
  agents?: boolean
  /** A shared project opens on its one conversation (MEP-2716). */
  talk?: boolean
  /** A project keeps rules, in force or as drafts (MEP-1974). */
  rules: boolean
  ruleExpiry?: boolean
  ruleReceipt?: boolean
  /** Project deliverables (MEP-1296); the three below need this one too. */
  deliverables: boolean
  /** A cited deliverable is read with the citer's access (MEP-1308). */
  deliverableMentions: boolean
  deliverableComments: boolean
  /** Versions and a trash (MEP-1307). */
  deliverableHistory: boolean
  deliverableApprovals?: boolean
  /** Each person's shortcuts to deliverables, in their Drive (MEP-2645). */
  deliverableShortcuts?: boolean
  /** Corrections a person confirms on one version (MEP-2646). */
  deliverableCorrections?: boolean
  decisionDeliveryChecks?: boolean
  /** The project's Linear issues (MEP-2775). */
  issues?: boolean
  /** An issue can be split into sub-issues with the person's own AI. */
  issueSplit?: boolean
  /** Each person says which of their Vault items a project may use (MEP-2945). */
  vault?: boolean
  /** Project workflows (MEP-1389). */
  workflows: boolean
  /** The project Wiki as a book (MEP-2771). */
  projectWikiPages: boolean
}

export function parseProjectCapabilities(input: unknown): ProjectCapabilities {
  const value = input as Record<string, unknown> | null
  const deliverables = value?.deliverables === 1

  return {
    projects: value?.projects === 1,
    ...(value?.wikiSelection === 1 ? { wikiSelection: true } : {}),
    ...(value?.projectFromSelection === 1 ? { projectFromSelection: true } : {}),
    ...(value?.projectWiki === 1
      ? { projectWiki: true, wikiReader: value.writeNotes === false }
      : {}),
    notes: value?.projectNotes === 1,
    privateNotes: value?.sealedProjectNotes === 1,
    ...(value?.projectDecisions === 1 ? { decisions: true } : {}),
    ...(value?.projectDecisionWrites === 1 ? { decisionWrites: true } : {}),
    area: value?.projectsArea === 1,
    management: value?.projectManagement === 1,
    folders: value?.projectFolders === 1,
    reposForBots: value?.reposForBots === 1,
    categories: value?.projectCategories === 1,
    driveFolder: value?.projectDriveFolder === 1,
    ...(value?.projectOwnFolder === 1 ? { ownFolder: true } : {}),
    bot: value?.projectBot === 1,
    ...(value?.projectAgents === 1 ? { agents: true } : {}),
    ...(value?.projectTalk === 1 ? { talk: true } : {}),
    rules: value?.projectRules === 1,
    ...(value?.projectRuleExpiry === 1 ? { ruleExpiry: true } : {}),
    ...(value?.projectRuleReceipt === 1 ? { ruleReceipt: true } : {}),
    deliverables,
    deliverableMentions: deliverables && value.deliverableMentions === 1,
    deliverableComments: deliverables && value.deliverableComments === 1,
    deliverableHistory: deliverables && value.deliverableHistory === 1,
    ...(deliverables && value.deliverableApprovals === 1 ? { deliverableApprovals: true } : {}),
    ...(deliverables && value.deliverableShortcuts === 1 ? { deliverableShortcuts: true } : {}),
    ...(deliverables && value.deliverableCorrections === 1 ? { deliverableCorrections: true } : {}),
    ...(value?.decisionDeliveryChecks === 1 ? { decisionDeliveryChecks: true } : {}),
    ...(value?.projectIssues === 1 ? { issues: true } : {}),
    ...(value?.projectIssueSplit === 1 ? { issueSplit: true } : {}),
    ...(value?.projectVault === 1 ? { vault: true } : {}),
    workflows: value?.projectWorkflows === 1,
    projectWikiPages: value?.projectWikiPages === 1,
  }
}
