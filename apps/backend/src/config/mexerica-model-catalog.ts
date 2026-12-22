import { bool } from './env'

/** The public model catalog read once a day: what is new, retired and its successor (MEP-1562). */
export function mexericaModelCatalogEnabled(): boolean {
  return bool('MEXERICA_MODEL_CATALOG', true)
}
