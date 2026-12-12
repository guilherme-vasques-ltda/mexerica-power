// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEMORY_CONTROL_DATA } from './memory-control-data'
import { METHOD_DATA } from './method-data'
import { NOTEBOOK_DATA } from './notebook-data'
import { SHARED_PROJECT_DATA } from './shared-project-data'

export const MEMORY_DATA = [
  ...NOTEBOOK_DATA,
  ...MEMORY_CONTROL_DATA,
  ...SHARED_PROJECT_DATA,
  ...METHOD_DATA,
]
