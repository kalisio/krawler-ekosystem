import path from 'node:path'
import { mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { normalizePoint } from '../point.js'
import { getStatistic } from '../statistics.js'
import { getGeodairTerritory } from '../territories.js'

function getReadings (properties, pollutants) {
  const readings = new Map()
  for (const pollutant of pollutants) {
    if (!Object.hasOwn(properties, pollutant)) continue
    const value = properties[pollutant]
    if (value !== null && !is.number(value)) throw new Error('Invalid measurement value')
    readings.set(pollutant, value)
  }
  return readings
}

const stationFields = ['environment', 'organization']

// Index the published station metadata by station code.
export function indexStations (stations) {
  if (!is.array(stations)) throw new Error('Invalid stations')
  const index = new Map()
  for (const { properties } of stations) {
    const metadata = {}
    for (const field of stationFields) {
      if (is.nonEmptyString(properties[field])) metadata[field] = properties[field]
    }
    index.set(properties.stationCode, metadata)
  }
  return index
}

function normalizeFeature (measurement, pollutants, stations) {
  if (!is.plainObject(measurement?.properties)) throw new Error('Invalid measurement properties')
  const { geometry, properties } = measurement
  const territory = getGeodairTerritory(properties.zasCode)?.id
  if (is.nil(territory)) throw new Error('Unsupported or missing ZAS code')
  if (!is.nonEmptyString(properties.measurementId)) throw new Error('Invalid measurement identifier')
  if (!is.nonEmptyString(properties.stationCode)) throw new Error('Invalid station code')
  if (is.defined(properties.name) && !is.string(properties.name)) throw new Error('Invalid station name')
  const stationCode = properties.stationCode.trim()
  const time = cast.date(measurement.time)
  if (is.nil(time)) throw new Error('Invalid measurement time')
  if (geometry?.type !== 'Point' || !is.arrayOfLength(geometry.coordinates, 2)) {
    throw new Error('Invalid measurement geometry')
  }
  return {
    territory,
    readings: getReadings(properties, pollutants),
    influence: properties.influence,
    time: time.toISOString(),
    geometry: normalizePoint(...geometry.coordinates),
    properties: {
      measurementId: properties.measurementId.trim(),
      stationCode,
      name: properties.name?.trim(),
      ...stations.get(stationCode)
    }
  }
}

export function groupMeasurements (measurements, pollutants, statistic, stations = new Map()) {
  if (!is.array(measurements)) throw new Error('Invalid measurements')
  const daily = getStatistic(statistic).period === 'P1D'
  const layers = new Map()
  for (const measurement of measurements) {
    const { territory, readings, influence, time, geometry, properties } = normalizeFeature(measurement, pollutants, stations)
    // GEOD’AIR ends complete days at 23:59:59 local time and the current day at the last hour.
    if (daily && !time.endsWith(':59:59.000Z')) continue
    for (const [pollutant, value] of readings) {
      const key = path.join(territory, 'measurements', statistic, pollutant, `${time}.geojson`)
      if (!layers.has(key)) layers.set(key, { type: 'FeatureCollection', features: [] })
      const reading = { ...properties, statistic, [pollutant]: value }
      if (is.nonEmptyString(influence?.[pollutant])) reading.influence = influence[pollutant]
      layers.get(key).features.push({ type: 'Feature', geometry, properties: reading, time })
    }
  }
  return layers
}

async function writeGeoJson (outputDir, key, collection) {
  const file = path.join(outputDir, key)
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(collection))
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function writeMeasurements (outputDir, layers) {
  for (const [key, collection] of layers) {
    await writeGeoJson(outputDir, key, collection)
  }
}
