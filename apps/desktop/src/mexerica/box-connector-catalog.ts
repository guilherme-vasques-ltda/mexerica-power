import { CATALOG } from '../views/addIntegrationCatalog'

const withoutBox = CATALOG.map((category) => ({
  ...category,
  items: category.items.filter((item) => item.key !== 'instabox'),
}))

export function boxConnectorCatalog(boxAvailable: boolean) {
  return boxAvailable ? CATALOG : withoutBox
}
