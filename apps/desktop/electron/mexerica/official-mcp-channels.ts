import {
  disconnectOfficialMcp,
  disconnectOfficialMcpAccount,
  listOfficialMcp,
  renameOfficialMcpAccount,
  setOfficialMcpAccountBot,
} from './official-mcp'

export const officialMcpChannels = {
  'mexerica:officialMcpList': (_e: unknown, teamId: string) => listOfficialMcp(teamId),
  'mexerica:officialMcpDisconnect': (_e: unknown, teamId: string, provider: string) =>
    disconnectOfficialMcp(teamId, provider),
  'mexerica:officialMcpDisconnectAccount': (
    _e: unknown,
    teamId: string,
    provider: string,
    connection: string,
  ) => disconnectOfficialMcpAccount(teamId, provider, connection),
  'mexerica:officialMcpRename': (
    _e: unknown,
    teamId: string,
    provider: string,
    connection: string,
    name: string | null,
  ) => renameOfficialMcpAccount(teamId, provider, connection, name),
  'mexerica:officialMcpSetBot': (
    _e: unknown,
    teamId: string,
    provider: string,
    connection: string,
    botId: string,
    allowed: boolean,
  ) => setOfficialMcpAccountBot(teamId, provider, connection, botId, allowed),
}
