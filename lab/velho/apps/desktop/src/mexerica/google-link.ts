export type GoogleLinkStatus = { available: boolean; linked: boolean }
export type AccountSocialLink = { provider: string; name: string; linked: boolean }
export type AccountSocialLinks = { providers: AccountSocialLink[]; unlink: boolean }
