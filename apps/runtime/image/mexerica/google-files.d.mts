import type { PiGoogleAccess } from './pi-connections.mjs'

export const GOOGLE_TERMS: string
export function readGoogleAccess(dir: string, id: string): PiGoogleAccess | undefined
export function googleRevision(dir: string, id: string): string | undefined
export function googleFilesDeclared(dir: string, id: string, team: string | undefined): boolean
