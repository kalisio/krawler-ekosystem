import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { date } from '@kalisio/common-time'
import { normalizePoint } from '../point.js'
import { getGeodairTerritory } from '../territories.js'
import { normalizeStationCode } from './stations.js'

function parseTime (endTime, zasCode) {
  if (!is.nonEmptyString(endTime)) throw new Error('Invalid measurement end time')
  try {
    // Hourly exports separate dates with dashes, daily exports with slashes.
    return date.parse(endTime.trim().replaceAll('/', '-'), {
      format: 'YYYY-MM-DD HH:mm:ss',
      timezone: getGeodairTerritory(zasCode)?.timezone ?? 'UTC'
    })
  } catch (cause) {
    throw new Error(`Invalid measurement end time: ${JSON.stringify(endTime)}`, { cause })
  }
}

function parseValue (row) {
  const validity = cast.number(row.validité)
  if (is.nil(validity) || validity < 1) return null
  if (row.valeur === null || is.emptyString(row.valeur)) return null
  const value = cast.number(row.valeur)
  if (is.nil(value)) throw new Error('Invalid measurement value')
  return value
}

function normalizeMeasurement (row, statistic) {
  const stationCode = normalizeStationCode(row['code site'])
  const region = row['code zas']
  if (is.defined(region) && !is.string(region)) throw new Error('Invalid ZAS code')
  const zasCode = region?.trim()
  const name = row['nom site']
  if (is.defined(name) && !is.string(name)) throw new Error('Invalid station name')
  const time = parseTime(row['Date de fin'], zasCode)
  const measurementId = `${stationCode}-${statistic}-${time.toISOString()}`
  return {
    type: 'Feature',
    geometry: normalizePoint(row.Longitude, row.Latitude),
    properties: { measurementId, name: name?.trim(), stationCode, zasCode, statistic },
    time
  }
}

// GEOD’AIR defines the influence (Fond, Trafic, Industrielle) for each pollutant of a station.
function parseInfluence (row) {
  const influence = row["type d'influence"]
  if (is.nil(influence)) return undefined
  if (!is.string(influence)) throw new Error('Invalid influence')
  return influence.trim() || undefined
}

function getPollutant (row) {
  if (!is.plainObject(row)) throw new Error('Invalid measurement row')
  if (is.nil(row.Polluant)) return undefined
  if (!is.string(row.Polluant)) throw new Error('Invalid pollutant')
  return row.Polluant.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function aggregateMeasurements (rows, pollutants, statistic) {
  if (is.nil(rows)) return []
  if (!is.array(rows)) throw new Error('Invalid measurement rows')
  if (!is.nonEmptyString(statistic)) throw new Error('Invalid statistic')
  const measurements = new Map()
  for (const row of rows) {
    const pollutant = getPollutant(row)
    if (!pollutants.has(pollutant)) continue
    const measurement = normalizeMeasurement(row, statistic.trim())
    const { measurementId } = measurement.properties
    const value = parseValue(row)
    const influence = parseInfluence(row)
    if (!measurements.has(measurementId)) measurements.set(measurementId, measurement)
    const { properties } = measurements.get(measurementId)
    properties[pollutant] = value
    if (influence) properties.influence = { ...properties.influence, [pollutant]: influence }
  }
  return Array.from(measurements.values())
}
