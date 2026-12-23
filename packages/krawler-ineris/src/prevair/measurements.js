import path from 'node:path'
import { mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { normalizePoint } from '../point.js'
import { getGeodairTerritory, geodairTerritories } from '../territories.js'

function getKey (territory, statistic, pollutant, time) {
  return path.join(
    territory,
    'measurements',
    statistic,
    pollutant,
    `${time}.geojson`
  )
}

function addEmptyLayers (layers, time, pollutants, statistic) {
  for (const { id: territory } of geodairTerritories) {
    for (const pollutant of pollutants) {
      const key = getKey(territory, statistic, pollutant, time)
      layers.set(key, { type: 'FeatureCollection', features: [] })
    }
  }
}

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

function normalizeFeature (measurement, pollutants) {
  if (!is.plainObject(measurement?.properties)) throw new Error('Invalid measurement properties')
  const { geometry, properties } = measurement
  const territory = getGeodairTerritory(properties.zasCode)?.id
  if (is.nil(territory)) throw new Error('Unsupported or missing ZAS code')
  if (!is.nonEmptyString(properties.measurementId)) throw new Error('Invalid measurement identifier')
  if (!is.nonEmptyString(properties.stationCode)) throw new Error('Invalid station code')
  if (is.defined(properties.name) && !is.string(properties.name)) throw new Error('Invalid station name')
  const time = cast.date(measurement.time)
  if (is.nil(time)) throw new Error('Invalid measurement time')
  if (geometry?.type !== 'Point' || !is.arrayOfLength(geometry.coordinates, 2)) {
    throw new Error('Invalid measurement geometry')
  }
  return {
    territory,
    readings: getReadings(properties, pollutants),
    time: time.toISOString(),
    geometry: normalizePoint(...geometry.coordinates),
    properties: {
      measurementId: properties.measurementId.trim(),
      stationCode: properties.stationCode.trim(),
      name: properties.name?.trim()
    }
  }
}

function addMeasurements (layers, feature, statistic) {
  const { territory, time, geometry } = feature
  for (const [pollutant, value] of feature.readings) {
    const key = getKey(territory, statistic, pollutant, time)
    layers.get(key).features.push({
      type: 'Feature',
      geometry,
      properties: { ...feature.properties, statistic, [pollutant]: value },
      time
    })
  }
}

export function groupMeasurements (measurements, pollutants, statistic) {
  if (!is.array(measurements)) throw new Error('Invalid measurements')
  const times = new Set()
  const layers = new Map()
  for (const measurement of measurements) {
    const feature = normalizeFeature(measurement, pollutants)
    if (!times.has(feature.time)) {
      times.add(feature.time)
      addEmptyLayers(layers, feature.time, pollutants, statistic)
    }
    addMeasurements(layers, feature, statistic)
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
  return layers.size
}
