import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'

export function liveServerFlags(): Record<string, boolean> {
  const publications = config.mexericaBotStorage.enabled && config.mexericaBotStorage.shared

  return {
    'Berga with Bot tools (approval cards still apply)': config.mexericaBergaFullAccess,
    'Group and Berga instructions': config.mexericaInstructionContext,
    'Director mode': config.mexericaBergaAutopilot.directorEnabled,
    'Desktop specialist suggestions': config.mexericaBergaAutopilot.specialistEnabled,
    'Stalled jobs: automatic checks': config.mexericaBergaAutopilot.schedulerEnabled,
    'Stalled jobs: limited automatic replies': config.mexericaBergaAutopilot.autonomousEnabled,
    'AI built into Desktop': config.mexericaEngineEnabled,
    'Mexerica AI':
      config.mexericaAiGateway.enabled && chatRoutes(config.mexericaAiGateway.routes).length > 0,
    Skyberga: config.mexericaSkyberga.enabled,
    'Skyberga Live': config.mexericaSkyberga.live,
    'Device apps': config.mexericaDeviceApps.enabled,
    'Project notes': config.projectNotes,
    'Team Wiki publications': publications,
    'Wiki references': config.wikiReferences,
    'Compare both Wikis in a project job':
      publications && config.projectNotes && config.wikiReferences,
    'Files and storage': config.mexericaBotStorage.enabled,
    WhatsApp: config.mexericaWhatsapp.enabled,
    Voice: config.mexericaVoice.enabled,
    'Audio and video transcription': config.mexericaTranscription.enabled,
    'Messages kept while offline': config.mexericaOfflineSend,
    Loops: config.mexericaLoops,
    'One-time checks': config.mexericaScheduledChecks,
    Workflows: config.mexericaWorkflows,
    'Workflows: repair a stopped automation':
      config.mexericaWorkflows && config.mexericaWorkflowRepairs,
    'Incognito conversations': config.mexericaPrivateRooms.enabled,
    'Shared tasks': config.mexericaSharedTasks.read || config.mexericaSharedTasks.write,
    'My tasks': config.mexericaPersonalTasks.enabled,
    People: config.mexericaPersonalPeople.enabled,
    Notes: config.mexericaPersonalNotes.enabled,
    'Mexerica Plugins': config.byos.mexericaComposioCatalog,
    'Official remote MCP': config.mexericaOfficialMcp.enabled,
    'Skill links from GitHub': config.mexericaSkillLinks.enabled,
    'Skill packs': config.mexericaSkillPacks.enabled,
    'Discover skills': config.mexericaSkillsDiscover.enabled,
    'Bot reactions and emoji': config.mexericaReactions.enabled,
    'Search inside files': config.mexericaSearch.inFiles,
  }
}
