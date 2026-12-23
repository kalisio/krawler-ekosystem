import { expect, it } from 'vitest'
import { normalizeStation } from '../../src/geodair/stations.js'
import station from '../fixtures/station.json'

it('maps CSV station columns to a GeoJSON point', () => {
  expect(normalizeStation(station)).toEqual({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-61.002586, 14.610653] },
    properties: {
      stationCode: 'FR39009',
      name: 'Lamentin',
      alias: 'LAM',
      description: 'Centre',
      type: 'Fond',
      status: 'Actif',
      environment: 'Urbaine',
      mobility: 'Fixe',
      altitude: 12,
      organization: 'Madininair',
      organizationCode: '39',
      city: 'Le Lamentin',
      cityCode: '97213'
    }
  })
})

it.each([null, undefined, ' ', ''])('keeps unavailable altitude %j distinct from zero', Altitude => {
  expect(normalizeStation({ ...station, Altitude }).properties.altitude).toBeNull()
})

it('preserves string codes and zero altitude', () => {
  const result = normalizeStation({
    ...station, Code: ' 001 ', 'Code organisme': '02', 'Code commune': '00003', Altitude: '0'
  })
  expect(result.properties).toMatchObject({
    stationCode: '001', organizationCode: '02', cityCode: '00003', altitude: 0
  })
})

it.each([
  { Code: ' ' }, { Code: 0 }, { 'Code commune': false }, { Altitude: '12m' },
  { Longitude: undefined }, { Latitude: 91 }, { Nom: {} }
])('rejects invalid station fields %j', fields => {
  expect(() => normalizeStation({ ...station, ...fields })).toThrow(/Invalid/)
})

it('rejects a missing station row', () => {
  expect(() => normalizeStation(null)).toThrow(/station row/)
})

it('allows missing optional station fields without stringifying null', () => {
  const { properties } = normalizeStation({ ...station, Alias: null, Commune: undefined })
  expect(properties.alias).toBeNull()
  expect(properties.city).toBeUndefined()
})
