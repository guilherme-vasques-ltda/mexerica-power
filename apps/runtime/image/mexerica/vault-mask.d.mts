export function rememberVaultValue(file: string, name: string, value: string): void
export function vaultMasker(file: string | undefined): {
  text: (text: string) => string
  messages: (message: unknown) => { params?: { update: { content: { text: string } } } }[]
}
