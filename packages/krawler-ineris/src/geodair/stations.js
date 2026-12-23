import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { normalizePoint } from '../point.js'

export function normalizeStationCode (code) {
  if (!is.nonEmptyString(code)) throw new Error('Invalid station code')
  return code.trim()
}

function parseAltitude (altitude) {
  if (is.nil(altitude) || is.emptyString(altitude)) return null
  const value = cast.number(altitude)
  if (is.nil(value)) throw new Error('Invalid station altitude')
  return value
}

const stationFields = {
  name: 'Nom',
  alias: 'Alias',
  description: 'Description',
  type: 'Type de site',
  status: 'Etat',
  environment: 'Implantation',
  mobility: 'Mobilité',
  organization: 'Organisme',
  organizationCode: 'Code organisme',
  city: 'Commune',
  cityCode: 'Code commune'
}

export function normalizeStation (row) {
  if (!is.plainObject(row)) throw new Error('Invalid station row')
  const properties = {
    stationCode: normalizeStationCode(row.Code),
    altitude: parseAltitude(row.Altitude)
  }
  for (const [property, column] of Object.entries(stationFields)) {
    const value = row[column]
    if (is.defined(value) && !is.string(value)) throw new Error(`Invalid station field: ${column}`)
    properties[property] = value
    if (is.string(value)) properties[property] = value.trim()
  }
  return {
    type: 'Feature',
    geometry: normalizePoint(row.Longitude, row.Latitude),
    properties
  }
}
