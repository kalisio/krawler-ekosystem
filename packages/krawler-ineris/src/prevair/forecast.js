import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { date } from '@kalisio/common-time'
import { pollutants } from '../pollutants.js'
import { statistics } from '../statistics.js'

import { parseRasterDate, selectRasters, getRasterKey, getRasterTasks } from './raster.js'

const catalogueUrl = 'https://www.data.gouv.fr/api/1/datasets/67f79b112ceb5b1df4c25a8b/'
const filename = /^PREVAIR\.prevision\.(\d{8})\.([A-Z]+)J(\d+)\.([A-Z0-9]+)\.public\.nc$/i

export function parseForecastName (name) {
  if (!is.nonEmptyString(name)) return
  const match = filename.exec(name.trim())
  if (is.nil(match)) return
  const production = parseRasterDate(match[1])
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

export function getForecastKey (forecast) {
  return getRasterKey('forecasts', forecast)
}

export function selectForecasts (resources, requestedDate, selected) {
  return selectRasters('forecasts', parseForecastName, resources, requestedDate, selected)
}

export function getForecastTasks (...args) {
  return getRasterTasks(catalogueUrl, selectForecasts, ...args)
}
