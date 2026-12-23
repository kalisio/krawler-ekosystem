import { is } from '@kalisio/common-core/predicates'
import { defaultPollutants, getPollutantIds } from './pollutants.js'

export const hourlyMean = { id: 'hourly-mean', geodairCode: 'a1', period: 'PT1H' }
export const statistics = [
  hourlyMean,
  { id: 'daily-mean', geodairCode: 'a2', prevairCode: 'MOY', period: 'P1D' },
  { id: 'daily-max', geodairCode: 'a10', prevairCode: 'MAX', period: 'P1D' },
  { id: 'rolling-mean-8h', geodairCode: 'a3', period: 'PT1H', pollutants: ['co', 'o3'] },
  { id: 'daily-max-8h', geodairCode: 'a4', period: 'P1D', pollutants: ['co', 'o3'] }
]

export function getStatistic (id) {
  if (!is.nonEmptyString(id)) throw new Error('Invalid statistic')
  const statistic = statistics.find(entry => entry.id === id.trim())
  if (!statistic) throw new Error(`Unsupported statistic: ${id}`)
  return statistic
}

export function measurementSettings (env) {
  const statistic = getStatistic(env.STATISTIC?.trim() || hourlyMean.id)
  const codes = env.POLLUTANTS || defaultPollutants
  const pollutants = getPollutantIds(codes)
  if (statistic.pollutants) {
    for (const id of pollutants) {
      if (!statistic.pollutants.includes(id)) pollutants.delete(id)
    }
  }
  if (!pollutants.size) throw new Error(`No compatible pollutants for ${statistic.id}`)
  // Include complete daily intervals across the mainland and overseas time zones.
  let lookback = 'PT6H'
  if (statistic.period === 'P1D') lookback = 'P2D'
  return {
    STATISTIC: statistic.id,
    POLLUTANTS: codes,
    LOOKBACK_PERIOD: env.LOOKBACK_PERIOD || lookback,
    geodairCode: statistic.geodairCode,
    pollutants
  }
}

export function forecastStatistics (value = 'daily-mean,daily-max') {
  if (!is.nonEmptyString(value)) throw new Error('Invalid STATISTICS')
  const ids = new Set()
  for (const id of value.split(',')) {
    const statistic = getStatistic(id)
    if (!statistic.prevairCode) throw new Error(`Unsupported PREV’AIR statistic: ${id}`)
    ids.add(statistic.id)
  }
  return ids
}
