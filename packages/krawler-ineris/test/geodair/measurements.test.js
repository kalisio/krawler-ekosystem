import { expect, it } from 'vitest'
import { aggregateMeasurements } from '../../src/geodair/measurements.js'
import rows from '../fixtures/rows.json'
import measurement from '../fixtures/measurement.json'

const pollutants = new Set(['pm25', 'no2'])
const [row] = rows

it('combines normalized pollutants by station and UTC end time', () => {
  expect(aggregateMeasurements(rows, pollutants, 'a1')).toEqual([
    { ...measurement, time: new Date(measurement.time) }
  ])
})

it('keeps the influence of each pollutant and ignores missing ones', () => {
  const influence = value => ({ "type d'influence": value })
  const [result] = aggregateMeasurements([
    { ...rows[0], ...influence(' Fond ') }, { ...rows[1], ...influence('Trafic') }
  ], pollutants, 'a1')
  expect(result.properties.influence).toEqual({ pm25: 'Fond', no2: 'Trafic' })
  const [plain] = aggregateMeasurements([{ ...row, ...influence(' ') }], pollutants, 'a1')
  expect(plain.properties).not.toHaveProperty('influence')
  expect(() => aggregateMeasurements([{ ...row, ...influence(1) }], pollutants, 'a1')).toThrow(/Invalid influence/)
})

it('keeps stations and times separate and uses the last duplicate value', () => {
  const data = aggregateMeasurements([
    row, { ...row, valeur: '0' }, { ...row, 'code site': 'S2' },
    { ...row, 'Date de fin': '2026-01-01 11:00:00' }
  ], pollutants, 'custom')
  expect(data.map(m => m.properties.measurementId)).toEqual([
    'FR39009-custom-2026-01-01T14:00:00.000Z',
    'S2-custom-2026-01-01T14:00:00.000Z',
    'FR39009-custom-2026-01-01T15:00:00.000Z'
  ])
  expect(data[0].properties.pm25).toBe(0)
})

it.each([
  ['FR01', 14], ['FR02', 14], ['FR03', 13], ['FR04', 6], ['FR06', 7],
  ['FR11', 10], ['FR99', 10], [undefined, 10]
])('converts local end times for %s', (region, hour) => {
  const [result] = aggregateMeasurements([{ ...row, 'code zas': region }], pollutants, 'a1')
  expect(result.time.getUTCHours()).toBe(hour)
})

it('ignores absent input and unselected or missing pollutants', () => {
  expect(aggregateMeasurements(undefined, pollutants, 'a1')).toEqual([])
  expect(aggregateMeasurements([{}, { Polluant: 'CO' }], pollutants, 'a1')).toEqual([])
})

it.each([{ valeur: '' }, { validité: undefined }, { validité: 'bad' }])('stores null for %j', fields => {
  const [result] = aggregateMeasurements([{ ...row, ...fields }], pollutants, 'a1')
  expect(result.properties.pm25).toBeNull()
})

it.each([
  [{ 'code site': '' }, /Invalid station/],
  [{ valeur: 'NaN' }, /Invalid measurement/],
  [{ valeur: undefined }, /Invalid measurement/],
  [{ 'Date de fin': '27/12/2026' }, /Invalid measurement end time: "27\/12\/2026"/]
])('rejects malformed rows %j', (fields, error) => {
  expect(() => aggregateMeasurements([{ ...row, ...fields }], pollutants, 'a1')).toThrow(error)
})

it.each([
  [' -1.25 ', -1.25], [-3, -3], [0, 0], ['0', 0], [' ', null], [null, null]
])('normalizes reading %j without changing the station code', (valeur, expected) => {
  const input = { ...row, 'code site': ' 0001 ', 'code zas': ' FR02001 ', valeur }
  const [result] = aggregateMeasurements([input], pollutants, 'a1')
  expect(result.properties).toMatchObject({
    measurementId: '0001-a1-2026-01-01T14:00:00.000Z',
    stationCode: '0001',
    zasCode: 'FR02001',
    pm25: expected
  })
})

it.each([
  { valeur: false }, { valeur: [0] }, { valeur: Infinity }, { valeur: '3mg' },
  { 'code site': 123 }, { 'code zas': [] }, { 'nom site': true },
  { 'Date de fin': null }, { 'Date de fin': '2026-02-31 00:00:00' },
  { Longitude: '' }, { Latitude: -91 }, { Polluant: {} }
])('validates every selected row before merging %j', fields => {
  expect(() => aggregateMeasurements([row, { ...row, ...fields }], pollutants, 'a1')).toThrow(/invalid/i)
})

it('rejects malformed batches and statistic codes', () => {
  expect(() => aggregateMeasurements({}, pollutants, 'a1')).toThrow(/rows/)
  expect(() => aggregateMeasurements([null], pollutants, 'a1')).toThrow(/row/)
  expect(() => aggregateMeasurements(rows, pollutants, 1)).toThrow(/statistic/)
})

it.each([['FR11', '2026-12-26T23:59:59.000Z'], ['FR04', '2026-12-26T19:59:59.000Z']])('reads the daily export format for %s', (region, instant) => {
  const daily = { ...row, 'code zas': region, 'Date de fin': '2026/12/26 23:59:59' }
  const [feature] = aggregateMeasurements([daily], pollutants, 'a2')
  expect(feature.time.toISOString()).toBe(instant)
})

it.each([['FR11', '2026-01-02T00:00:00.000Z'], ['FR04', '2026-01-01T20:00:00.000Z']])('keeps the daily end instant for %s', (region, instant) => {
  const daily = { ...row, 'code zas': region, 'Date de début': '2026-01-01 00:00:00', 'Date de fin': '2026-01-02 00:00:00' }
  const [feature] = aggregateMeasurements([daily], pollutants, 'a10')
  expect(feature.time.toISOString()).toBe(instant)
  expect(feature.properties.measurementId).toBe(`FR39009-a10-${instant}`)
})
