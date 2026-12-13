export const MIN_MASKED: number
export function valueVariants(value: string): string[]
export function rememberVaultValue(file: string, name: string, value: string): void
export function vaultMasker(file: string | undefined): {
  text: (text: string) => string
  message: <T>(message: T) => T
}
