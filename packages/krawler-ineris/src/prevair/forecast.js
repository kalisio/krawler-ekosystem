import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, rename, rm } from 'node:fs/promises'
import { request } from '@kalisio/common-core/operators/request'
import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { date } from '@kalisio/common-time'
import { territories } from '../territories.js'
import { pollutants } from '../pollutants.js'
import { forecastStatistics, statistics } from '../statistics.js'

const catalogueUrl = 'https://www.data.gouv.fr/api/1/datasets/67f79b112ceb5b1df4c25a8b/'
const metropole = territories.find(territory => territory.prevairCode === 'FRAM')
const filename = /^PREVAIR\.prevision\.(\d{8})\.([A-Z]+)J(\d+)\.([A-Z0-9]+)\.public\.nc$/i
const execute = promisify(execFile)

function parseProductionDate (value) {
  if (!is.string(value)) return
  const day = value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return cast.date(day)
}

export function parseForecastName (name) {
  if (!is.nonEmptyString(name)) return
  const match = filename.exec(name.trim())
  if (is.nil(match)) return
  const production = parseProductionDate(match[1])
  const statistic = statistics.find(entry => entry.prevairCode === match[2].toUpperCase())
  const horizon = cast.integer(match[3])
  const pollutant = pollutants.find(entry => entry.prevairCode === match[4].toUpperCase())
  if (is.nil(production) || is.nil(statistic) || is.nil(pollutant) || !Number.isSafeInteger(horizon)) return
  // Bound the result to a four-digit calendar year, independently of catalogue horizons.
  if (horizon > date.diff(new Date('9999-12-31'), production, 'day')) return
  const validity = date.addDuration(production, `P${horizon}D`)
  return {
    productionDate: date.format(production, 'YYYY-MM-DD'),
    statistic: statistic.id,
    horizon,
    pollutant: pollutant.id,
    validity: date.format(validity, 'YYYY-MM-DD')
  }
}

export function getForecastKey ({ statistic, pollutant, productionDate, validity }) {
  return path.join(metropole.id, 'forecasts', metropole.forecastModel, statistic, pollutant, productionDate, `${validity}.tif`)
}

function isResourceUrl (value) {
  if (!is.string(value) || !is.url(value, ['https:'])) return false
  const url = new URL(value)
  return ['static.data.gouv.fr', 'www.data.gouv.fr', 'data.gouv.fr'].includes(url.host) &&
    url.username === '' && url.password === ''
}

export function selectForecasts (resources, requestedDate, selected = forecastStatistics()) {
  if (!is.array(resources)) throw new Error('Invalid PREV’AIR catalogue')
  const requested = parseProductionDate(requestedDate)
  if (is.defined(requestedDate) && is.nil(requested)) throw new Error('Invalid production date')
  const days = new Map()
  for (const resource of resources) {
    const forecast = parseForecastName(resource?.title)
    if (is.nil(forecast) || !selected.has(forecast.statistic) || !isResourceUrl(resource.url)) continue
    const { productionDate } = forecast
    if (!days.has(productionDate)) days.set(productionDate, new Map())
    const day = days.get(productionDate)
    const key = getForecastKey(forecast)
    if (!day.has(key)) day.set(key, { ...forecast, key, url: resource.url })
  }
  let day = [...days.keys()].sort((a, b) => a.localeCompare(b)).at(-1)
  if (is.defined(requested)) day = date.format(requested, 'YYYY-MM-DD')
  if (!days.has(day)) throw new Error('No PREV’AIR forecasts available for the requested production')
  return [...days.get(day).values()]
}

export async function getForecastTasks (requestedDate, directory, outputDir, selected) {
  const response = await request(catalogueUrl, { timeout: 30000, retries: 2 }).fetch()
  if (!response.ok) throw new Error(`PREV’AIR catalogue HTTP ${response.status}`)
  const catalogue = await response.json()
  return selectForecasts(catalogue?.resources, requestedDate, selected).map(({ key, url }, index) => ({
    id: `${index}.nc`,
    options: { url },
    input: path.join(directory, `${index}.nc`),
    temporary: path.join(directory, `${index}.tif`),
    output: path.join(outputDir, key)
  }))
}

export function needsGeographicCrs (info) {
  const { geoTransform, size, bands, coordinateSystem, metadata } = info
  if (info.driverShortName !== 'netCDF' || !is.arrayOfLength(bands, 1) ||
      !is.arrayOfLength(size, 2) || !size.every(is.positiveInteger) ||
      !is.arrayOfLength(geoTransform, 6) || !geoTransform.every(is.number)) {
    throw new Error('Invalid PREV’AIR NetCDF grid')
  }
  const [x, dx, rx, y, ry, dy] = geoTransform
  if (dx * dy === rx * ry) throw new Error('Degenerate PREV’AIR geotransform')
  if (is.nonEmptyString(coordinateSystem?.wkt)) return false
  const attributes = metadata?.['']
  if (attributes?.['lon#units'] !== 'degrees_east' || attributes?.['lat#units'] !== 'degrees_north' ||
      rx !== 0 || ry !== 0 || !is.inRange(x, -180, 180) || !is.inRange(y, -90, 90) ||
      !is.inRange(x + dx * size[0], -180, 180) || !is.inRange(y + dy * size[1], -90, 90)) {
    throw new Error('Missing or ambiguous PREV’AIR georeferencing')
  }
  return true
}

async function inspectRaster (file, driver) {
  const { stdout } = await execute('gdalinfo', ['-json', '-if', driver, file])
  return JSON.parse(stdout)
}

export async function checkGdal () {
  // Krawler's spawn hook only handles exit codes after a successful launch.
  await execute('gdal_translate', ['--version'])
}

function rasterCrs (info) {
  const epsg = info.stac?.['proj:epsg']
  if (is.integer(epsg)) return epsg
  const wkt = info.coordinateSystem?.wkt
  const match = wkt?.match(/ID\["EPSG",\s*(\d+)\]\s*\]\s*$/)
  if (match) return Number(match[1])
  return wkt
}

export async function inspectForecast (input) {
  return forecastMetadata(await inspectRaster(input, 'netCDF'))
}

export function forecastMetadata (source) {
  const assignCrs = needsGeographicCrs(source)
  const { unit, noDataValue } = source.bands[0]
  if (!is.string(unit) || !/^[uμ]g\/m3$/.test(unit.normalize('NFKC'))) throw new Error('Invalid PREV’AIR concentration unit')
  return { assignCrs, unit, noDataValue, size: source.size, geoTransform: source.geoTransform, crs: rasterCrs(source) ?? 4326 }
}

export function gdalCommand (assignCrs) {
  const command = ['gdal_translate', '-of', 'COG', '-ot', 'Float32']
  if (assignCrs) command.push('-a_srs', 'EPSG:4326')
  return command.concat([
    '-co', 'COMPRESS=DEFLATE',
    '-co', 'PREDICTOR=FLOATING_POINT',
    '-co', 'BLOCKSIZE=256',
    '-co', 'RESAMPLING=AVERAGE',
    '<%= input %>', '<%= temporary %>'
  ])
}

export function validateCog (info, source) {
  if (info.metadata?.IMAGE_STRUCTURE?.LAYOUT !== 'COG') throw new Error('Invalid forecast COG')
  if (!info.coordinateSystem?.wkt || rasterCrs(info) !== source.crs ||
      !source.size.every((value, i) => value === info.size?.[i]) ||
      !source.geoTransform.every((value, i) => Math.abs(value - info.geoTransform?.[i]) < 1e-10)) {
    throw new Error('Changed forecast georeferencing')
  }
  if (!is.arrayOfLength(info.bands, 1) || info.bands[0].unit !== source.unit ||
      info.bands[0].noDataValue !== source.noDataValue) throw new Error('Changed forecast unit or NoData')
}

export async function publishForecast (temporary, output, source) {
  validateCog(await inspectRaster(temporary, 'GTiff'), source)
  await mkdir(path.dirname(output), { recursive: true })
  await rename(temporary, output)
}

export async function removeForecastFiles (directory) {
  await rm(directory, { recursive: true, force: true })
}
