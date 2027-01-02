import {
  Activity,
  CalendarDays,
  Clapperboard,
  Cloud,
  Database,
  Ellipsis,
  FileText,
  GitBranch,
  Handshake,
  Landmark,
  LayoutGrid,
  MapPin,
  MessageSquare,
  Network,
  Palette,
  Puzzle,
  Search,
  ShieldCheck,
  Sparkles,
  SquareKanban,
  Users,
  Wrench,
} from 'lucide-react'

import type { CategoryPick } from './catalog-categories'
import type { LucideIcon } from 'lucide-react'

const ICONS: Record<CategoryPick, LucideIcon> = {
  yours: Puzzle,
  infrastructure: Cloud,
  observability: Activity,
  databases: Database,
  networking: Network,
  compliance: ShieldCheck,
  'source-control': GitBranch,
  'project-management': SquareKanban,
  document: FileText,
  design: Palette,
  messaging: MessageSquare,
  custom: Wrench,
  meetings: CalendarDays,
  sales: Handshake,
  research: Search,
  social: Users,
  media: Clapperboard,
  maps: MapPin,
  finance: Landmark,
  ai: Sparkles,
  more: Ellipsis,
}

/** The icon beside a category in the Connectors side list; `null` is every category. */
export const categoryIcon = (id: CategoryPick | null): LucideIcon =>
  id === null ? LayoutGrid : ICONS[id]
