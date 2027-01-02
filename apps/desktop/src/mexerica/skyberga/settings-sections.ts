// The list on the left of Skyberga's settings. A section is here only when this computer has something
// to put in it.
import { AudioLines, Bookmark, Cpu, Info, ShieldCheck, SlidersHorizontal } from 'lucide-react'

import type { LucideIcon } from 'lucide-react'
import type { SkyKey } from './copy.ts'
import type { settingsDestination } from './desktop-bridge.ts'

export const SECTIONS = {
  ai: { icon: Cpu, name: 'AI', about: 'Which AI it uses to understand and choose.' },
  voice: { icon: AudioLines, name: 'Voice', about: 'How it hears you and how it answers.' },
  general: {
    icon: SlidersHorizontal,
    name: 'General',
    about: 'What it can do, where it shows, and the shortcuts.',
  },
  skills: { icon: Bookmark, name: 'Skills', about: 'What you taught it once, to use again.' },
  privacy: {
    icon: ShieldCheck,
    name: 'Privacy and safety',
    about: 'What it does not see, and when it asks first.',
  },
  about: { icon: Info, name: 'About', about: 'Whether it is working on this computer.' },
} as const satisfies Record<string, { icon: LucideIcon; name: SkyKey; about: SkyKey }>

export type SectionId = keyof typeof SECTIONS

/** Where a button of the pill or of a card takes the person. */
export const SECTION_OF = {
  jev: 'ai',
  live: 'voice',
  quick: 'general',
  saved: 'skills',
  protectedApps: 'privacy',
} as const satisfies Record<NonNullable<ReturnType<typeof settingsDestination>>, SectionId>
