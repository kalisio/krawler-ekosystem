import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'

export function normalizePoint (longitude, latitude) {
  const lon = cast.number(longitude)
  const lat = cast.number(latitude)
  if (!is.inRange(lon, -180, 180)) throw new Error('Invalid longitude')
  if (!is.inRange(lat, -90, 90)) throw new Error('Invalid latitude')
  return { type: 'Point', coordinates: [lon, lat] }
}
