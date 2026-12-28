import { podColumns } from '../PodsViewColumns'

import type { Column } from '../../components/Table'
import type { PodItem } from '../../types'

const WIDTHS: Record<string, number> = { namespace: 170, ready: 70 }

export const NODE_POD_COLUMNS: Column<PodItem>[] = [
  'namespace',
  'name',
  'ready',
  'status',
  'cpu',
  'memory',
  'restarts',
].flatMap((key) =>
  podColumns
    .filter((column) => column.key === key)
    .map((column) => ({ ...column, width: WIDTHS[key] ?? column.width })),
)
