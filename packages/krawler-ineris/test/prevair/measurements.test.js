import { expect, it } from 'vitest'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { groupMeasurements, indexStations, writeMeasurements } from '../../src/prevair/measurements.js'
import measurement from '../fixtures/measurement.json'

const pollutants = new Set(['pm25', 'no2', 'co'])
const prefix = 'martinique/measurements/hourly-mean'
const key = `${prefix}/pm25/${measurement.time}.geojson`

it('projects only the selected pollutant and distinguishes null from missing', () => {
  const layers = groupMeasurements([measurement], pollutants, 'hourly-mean')
  expect([...layers.keys()]).toEqual([key, key.replace('pm25', 'no2')])
  expect(layers.get(key)).toEqual({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: measurement.geometry,
      properties: {
        measurementId: measurement.properties.measurementId,
        name: 'Lamentin',
        stationCode: 'FR39009',
        statistic: 'hourly-mean',
        pm25: 12.5
      },
      time: measurement.time
    }]
  })
  expect(layers.get(key.replace('pm25', 'no2')).features[0].properties.no2).toBeNull()
})

it('adds the available station metadata and keeps measurements of unknown stations', () => {
  const metadata = { environment: 'Urbaine', organization: 'Madininair' }
  const properties = group => group.get(key).features[0].properties
  const stations = indexStations([{ properties: { stationCode: 'FR39009', city: 'Le Lamentin', type: 'classique', ...metadata } }])
  const enriched = properties(groupMeasurements([measurement], pollutants, 'hourly-mean', stations))
  expect(enriched).toMatchObject({ ...metadata, name: 'Lamentin', pm25: 12.5 })
  for (const field of ['city', 'type']) expect(enriched).not.toHaveProperty(field)
  const partial = indexStations([{ properties: { stationCode: 'FR39009', organization: '', environment: null } }])
  for (const index of [partial, indexStations([])]) {
    const plain = properties(groupMeasurements([measurement], pollutants, 'hourly-mean', index))
    for (const field of Object.keys(metadata)) expect(plain).not.toHaveProperty(field)
  }
  expect(() => indexStations(null)).toThrow(/Invalid stations/)
})

it('publishes only the influence of the projected pollutant', () => {
  const properties = { ...measurement.properties, influence: { pm25: 'Trafic' } }
  const layers = groupMeasurements([{ ...measurement, properties }], pollutants, 'hourly-mean')
  expect(layers.get(key).features[0].properties.influence).toBe('Trafic')
  expect(layers.get(key.replace('pm25', 'no2')).features[0].properties).not.toHaveProperty('influence')
})

it('groups equivalent timestamps and separates territories and hours', () => {
  const layers = groupMeasurements([
    measurement,
    { ...measurement, time: '2026-01-01T10:00:00-04:00' },
    { ...measurement, properties: { ...measurement.properties, zasCode: 'FR11001' } },
    { ...measurement, time: new Date('2026-01-01T15:00:00Z') }
  ], ['pm25'], 'hourly-mean')
  expect(layers.size).toBe(3)
  expect(layers.get(key).features).toHaveLength(2)
  expect(layers.get(key.replace('martinique', 'metropole')).features).toHaveLength(1)
  expect(layers.get(key.replace('T14', 'T15')).features).toHaveLength(1)
})

it('publishes daily statistics only for complete days', () => {
  const times = ['2026-12-28T03:59:59.000Z', '2026-12-28T15:00:00.000Z']
  const measurements = times.map(time => ({ ...measurement, time }))
  expect([...groupMeasurements(measurements, ['pm25'], 'daily-mean').keys()])
    .toEqual([`martinique/measurements/daily-mean/pm25/${times[0]}.geojson`])
  expect(groupMeasurements(measurements, ['pm25'], 'hourly-mean').size).toBe(2)
})

it('publishes nothing without timestamps', () => {
  expect(groupMeasurements([], pollutants, 'hourly-mean').size).toBe(0)
})

it.each(['FR99', undefined])('rejects unknown or missing ZAS %s', zasCode => {
  expect(() => groupMeasurements([{ properties: { zasCode } }], pollutants, 'hourly-mean')).toThrow(/ZAS code/)
})

it('writes and replaces only the measured territories without temporary files', async ({ onTestFinished }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ineris-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const layers = groupMeasurements([measurement], ['pm25'], 'hourly-mean')
  await writeMeasurements(dir, layers)
  expect((await readdir(dir)).sort()).toEqual(['martinique'])
  const file = path.join(dir, key)
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(layers.get(key))
  layers.get(key).features = []
  await writeMeasurements(dir, layers)
  expect(JSON.parse(await readFile(file, 'utf8')).features).toEqual([])
  expect(await readdir(path.dirname(file))).toEqual([path.basename(key)])
})

it.each([
  { time: null }, { time: '2026-02-31T00:00:00Z' }, { geometry: null },
  { geometry: { type: 'Point', coordinates: [181, 40] } },
  { geometry: { type: 'Point', coordinates: [10] } },
  { properties: null }
])('rejects malformed stored features %j', fields => {
  expect(() => groupMeasurements([{ ...measurement, ...fields }], pollutants, 'hourly-mean')).toThrow(/Invalid/)
})

it.each([
  { measurementId: '' }, { stationCode: 0 }, { name: [] }, { pm25: Infinity },
  { pm25: false }, { pm25: '' }, { pm25: undefined }
])('rejects invalid stored properties %j', fields => {
  const properties = { ...measurement.properties, ...fields }
  expect(() => groupMeasurements([{ ...measurement, properties }], pollutants, 'hourly-mean')).toThrow(/Invalid/)
})

it('rejects malformed batches before grouping', () => {
  expect(() => groupMeasurements(null, pollutants, 'hourly-mean')).toThrow(/Invalid measurements/)
})
