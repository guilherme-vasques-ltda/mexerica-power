export type ResponseStyle = { text: string; maxChars: number; isDefault: boolean }
export type ResponseStylePatch = { text: string } | { reset: true }

export type ResponseStyleWindowApi = {
  mexericaSaveResponseStyle(teamId: string, patch: ResponseStylePatch): Promise<ResponseStyle>
}

export const responseStylePath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/response-style`
