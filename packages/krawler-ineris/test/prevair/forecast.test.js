import { expect, it, vi } from 'vitest'
import { request } from '@kalisio/common-core/operators/request'
import {
  parseForecastName, selectForecasts, getForecastKey, getForecastTasks
} from '../../src/prevair/forecast.js'
import { needsGeographicCrs, gdalCommand, rasterMetadata, validateCog } from '../../src/prevair/raster.js'
import catalogue from '../fixtures/catalogue.json'
import grid from '../fixtures/grid.json'

vi.mock('@kalisio/common-core/operators/request', () => ({ request: vi.fn() }))

it('maps the NetCDF product to a metropolitan daily forecast', () => {
  const product = parseForecastName(catalogue.resources[2].title)
  expect(product).toEqual({
    productionDate: '2026-12-22', statistic: 'daily-mean', horizon: 3, pollutant: 'pm25', validity: '2026-12-25'
  })
  expect(getForecastKey(product)).toBe('metropole/forecasts/chimere/daily-mean/pm25/2026-12-22/2026-12-25.tif')
})

it.each([
  ['20240228', 1, '2024-02-29'],
  ['20261222', 10, '2027-01-01'],
  ['20261222', 0, '2026-12-22']
])('calculates %s plus %i calendar days', (production, horizon, validity) => {
  const product = parseForecastName(`prevair.prevision.${production}.maxj${horizon}.pm10.public.nc`)
  expect(product).toMatchObject({ statistic: 'daily-max', pollutant: 'pm10', validity })
})

it.each([
  undefined, null, 2, '', 'not-a-forecast.nc',
  'PREVAIR.analyse.20261222.MOYJ3.PM25.public.nc',
  'PREVAIR.prevision.20260229.MOYJ3.PM25.public.nc',
  'PREVAIR.prevision.20261222.MOYJ3.CO.public.nc',
  'PREVAIR.prevision.20261222.MINJ3.NO2.public.nc',
  'PREVAIR.prevision.20261222.MOYJ-1.NO2.public.nc',
  'PREVAIR.prevision.20261222.MOYJ99999999.NO2.public.nc',
  'PREVAIR.prevision.20261222.MOYJ3.NO2.public.nc.tmp'
])('ignores malformed or unrelated product %j', name => {
  expect(parseForecastName(name)).toBeUndefined()
})

it('selects the newest valid day and the first resource per output path', () => {
  const { resources } = catalogue
  const forecasts = selectForecasts([null, {}, ...resources])
  expect(forecasts.map(forecast => forecast.url)).toEqual([resources[1].url, resources[2].url])
  expect(forecasts.map(forecast => forecast.horizon)).toEqual([0, 3])
})

it.each(['20261221', '2026-12-21'])('selects explicit production %s', day => {
  expect(selectForecasts(catalogue.resources, day)).toMatchObject([{ pollutant: 'o3', validity: '2026-12-26' }])
})

it('rejects invalid selections and unavailable days', () => {
  expect(() => selectForecasts({})).toThrow(/catalogue/)
  expect(() => selectForecasts([], 'tomorrow')).toThrow(/Invalid production/)
  expect(() => selectForecasts([], '20260231')).toThrow(/Invalid production/)
  expect(() => selectForecasts(catalogue.resources, '2026-12-12')).toThrow(/No PREV/)
  expect(() => selectForecasts([])).toThrow(/No PREV/)
})

it.each(['https://static.data.gouv.fr.example.org/a.nc', 'https://user@static.data.gouv.fr/x.nc', null])('rejects untrusted URLs %j', url => {
  expect(() => selectForecasts([{ ...catalogue.resources[1], url }])).toThrow(/No PREV/)
})

it('creates one download task per selected NetCDF file', async () => {
  request.mockReturnValueOnce({ fetch: async () => Response.json(catalogue) })
  const tasks = await getForecastTasks(undefined, '/tmp/store', '/data')
  expect(tasks).toHaveLength(2)
  expect(tasks[0]).toMatchObject({
    options: { url: catalogue.resources[1].url },
    input: '/tmp/store/0.nc',
    temporary: '/tmp/store/0.tif',
    output: '/data/metropole/forecasts/chimere/daily-max/no2/2026-12-22/2026-12-22.tif'
  })
  expect(tasks[1].id).not.toBe(tasks[0].id)
})

it('rejects HTTP errors before generating tasks', async () => {
  request.mockReturnValueOnce({ fetch: async () => new Response(null, { status: 503 }) })
  await expect(getForecastTasks()).rejects.toThrow(/HTTP 503/)
})

it('assigns EPSG:4326 only for an unambiguous geographic grid without CRS', () => {
  expect(needsGeographicCrs(grid)).toBe(true)
  expect(needsGeographicCrs({ ...grid, coordinateSystem: { wkt: 'PROJCRS["Lambert-93"]' } })).toBe(false)
  expect(gdalCommand(true)).toEqual([
    'gdal_translate', '-of', 'COG', '-ot', 'Float32', '-a_srs', 'EPSG:4326',
    '-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=FLOATING_POINT', '-co', 'BLOCKSIZE=256',
    '-co', 'RESAMPLING=AVERAGE', '<%= input %>', '<%= temporary %>'
  ])
  expect(gdalCommand(false)).not.toContain('-a_srs')
})

it.each([
  { driverShortName: 'GTiff' }, { bands: [] }, { size: [0, 42] }, { geoTransform: undefined },
  { geoTransform: [0, 0, 0, 0, 0, 0] }, { geoTransform: [0, 1, 0, 90, 0, -1] },
  { metadata: {} }
])('rejects ambiguous grid %j', fields => {
  expect(() => needsGeographicCrs({ ...grid, ...fields })).toThrow(/PREV/)
})

it('filters forecasts by normalized statistic before selecting the production', () => {
  const forecasts = selectForecasts(catalogue.resources, undefined, new Set(['daily-mean']))
  expect(forecasts.map(item => item.statistic)).toEqual(['daily-mean'])
  expect(() => selectForecasts(catalogue.resources, '20261221', new Set(['daily-mean']))).toThrow(/No PREV/)
})

it('preserves geographic bounds, missing NoData and concentration units', () => {
  const bands = [{ unit: 'ug/m3' }]
  const source = rasterMetadata({ ...grid, bands })
  const cog = {
    ...grid,
    bands,
    coordinateSystem: { wkt: 'WGS 84' },
    stac: { 'proj:epsg': 4326 },
    metadata: { IMAGE_STRUCTURE: { LAYOUT: 'COG' } }
  }
  expect(() => validateCog(cog, source)).not.toThrow()
  for (const fields of [{ size: [10, 10] }, { geoTransform: [] }, { stac: { 'proj:epsg': 3857 } }]) {
    expect(() => validateCog({ ...cog, ...fields }, source)).toThrow(/georeferencing/)
  }
  for (const band of [{ unit: 'mg/m3' }, { unit: 'ug/m3', noDataValue: 0 }]) {
    expect(() => validateCog({ ...cog, bands: [band] }, source)).toThrow(/unit or NoData/)
  }
})

it.each([undefined, 'mg/m3', 'ppm'])('rejects unexpected NetCDF units %j', unit => {
  expect(() => rasterMetadata({ ...grid, bands: [{ unit }] })).toThrow(/unit/)
})
