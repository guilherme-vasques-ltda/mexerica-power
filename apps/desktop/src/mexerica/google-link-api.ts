export const googleLinkApi = {
  atlasGoogleLinkStatus: () => window.api.atlasGoogleLinkStatus(),
  atlasConnectGoogle: () => window.api.atlasConnectGoogle(),
  mexericaAccountSocialLinks: () => window.api.mexericaAccountSocialLinks(),
  mexericaConnectAccountSocialLink: (provider: string) =>
    window.api.mexericaConnectAccountSocialLink(provider),
  mexericaRemoveAccountSocialLink: (provider: string) =>
    window.api.mexericaRemoveAccountSocialLink(provider),
  atlasDisconnectGoogle: () => window.api.atlasDisconnectGoogle(),
}
