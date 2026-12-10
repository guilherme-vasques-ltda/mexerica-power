export const googleLinkApi = {
  atlasGoogleLinkStatus: () => window.api.atlasGoogleLinkStatus(),
  atlasConnectGoogle: () => window.api.atlasConnectGoogle(),
  mexericaAccountSocialLinks: () => window.api.mexericaAccountSocialLinks(),
  mexericaConnectAccountSocialLink: (provider: string) =>
    window.api.mexericaConnectAccountSocialLink(provider),
  atlasDisconnectGoogle: () => window.api.atlasDisconnectGoogle(),
}
