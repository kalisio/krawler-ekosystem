import { is } from '@kalisio/common-core/predicates'
import { date } from '@kalisio/common-time'
import { pollutants } from '../pollutants.js'
import { statistics } from '../statistics.js'
import { parseRasterDate, selectRasters, getRasterTasks } from './raster.js'

const catalogueUrl = 'https://www.data.gouv.fr/api/1/datasets/prevair-analyses-de-la-qualite-de-lair-pour-la-france-air-quality-analysis-for-france/'
const filename = /^PREVAIR\.analyse\.(\d{8})\.(MOY|MAX)J\.([A-Z0-9]+)\.public\.nc$/i

export function parseAnalysisName (name) {
  if (!is.nonEmptyString(name)) return
  const match = filename.exec(name.trim())
  if (!match) return
  const validity = parseRasterDate(match[1])
  const statistic = statistics.find(entry => entry.prevairCode === match[2].toUpperCase())
  const pollutant = pollutants.find(entry => entry.prevairCode === match[3].toUpperCase())
  if (!validity || !statistic || !pollutant || match[1] === '99991231') return
  // PREV’AIR analyses describe J-1. The filename dates the analysed day.
  return {
    productionDate: date.format(date.addDuration(validity, 'P1D'), 'YYYY-MM-DD'),
    statistic: statistic.id,
    pollutant: pollutant.id,
    validity: date.format(validity, 'YYYY-MM-DD')
  }
}

export function selectAnalyses (resources, requestedDate, selected) {
  return selectRasters('analyses', parseAnalysisName, resources, requestedDate, selected)
}

export function getAnalysisTasks (...args) {
  return getRasterTasks(catalogueUrl, selectAnalyses, ...args)
}
