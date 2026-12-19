import { optional } from './env'

export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

/**
 * Maps in chat (MEP-1101): where this server reads map tiles. OpenStreetMap's own tile server
 * unless MEXERICA_MAP_TILE_URL names another https template with {z}, {x} and {y}.
 */
export function mexericaChatMapsConfig() {
  return { tileUrl: optional('MEXERICA_MAP_TILE_URL') ?? OSM_TILE_URL }
}
