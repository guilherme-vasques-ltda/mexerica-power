export function digestOf(text: string): string
export function readBases(staging: string): Record<string, string | null>
export function fileIn(layer: string, parts: string[]): string | null
export function writeInto(layer: string, parts: string[], content: string): void
