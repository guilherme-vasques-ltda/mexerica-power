import { AVAILABLE_CATALOG } from '../views/addIntegrationCatalog'

const withoutBox = AVAILABLE_CATALOG.map((category) => ({
  ...category,
  items: category.items.filter((item) => item.key !== 'instabox'),
}))

export function boxConnectorCatalog(boxAvailable: boolean) {
  return boxAvailable ? AVAILABLE_CATALOG : withoutBox
}
