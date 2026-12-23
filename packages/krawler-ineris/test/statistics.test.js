import { expect, it } from 'vitest'
import { getStatistic, measurementSettings, forecastStatistics } from '../src/statistics.js'

it.each([
  ['hourly-mean', 'a1', 'PT1H'],
  ['daily-mean', 'a2', 'P1D', 'MOY'],
  ['daily-max', 'a10', 'P1D', 'MAX'],
  ['rolling-mean-8h', 'a3', 'PT1H'],
  ['daily-max-8h', 'a4', 'P1D']
])('resolves %s for both producers', (id, geodairCode, period, prevairCode) => {
  const statistic = getStatistic(id)
  expect(statistic).toMatchObject({ id, geodairCode, period })
  expect(statistic.prevairCode).toBe(prevairCode)
  expect(measurementSettings({ STATISTIC: id }).geodairCode).toBe(geodairCode)
})

it.each([null, ' ', 1, 'a1', 'MAX', 'hourly-mean,daily-max'])('rejects invalid statistic %j', id => {
  expect(() => getStatistic(id)).toThrow(/statistic/)
})

it('uses normalized defaults and validates forecast selections', () => {
  expect(measurementSettings({})).toMatchObject({ STATISTIC: 'hourly-mean', LOOKBACK_PERIOD: 'PT6H' })
  expect(measurementSettings({ STATISTIC: 'daily-mean' }).LOOKBACK_PERIOD).toBe('P2D')
  expect(forecastStatistics()).toEqual(new Set(['daily-mean', 'daily-max']))
  expect([...forecastStatistics('daily-max, daily-max')]).toEqual(['daily-max'])
  for (const id of ['', 'daily-max,', 'hourly-mean', 'MOY']) expect(() => forecastStatistics(id)).toThrow()
})

it.each(['rolling-mean-8h', 'daily-max-8h'])('limits %s to CO and ozone', STATISTIC => {
  expect(measurementSettings({ STATISTIC }).pollutants).toEqual(new Set(['co', 'o3']))
  expect(measurementSettings({ STATISTIC, POLLUTANTS: '03,08' }).pollutants).toEqual(new Set(['o3']))
  expect(() => measurementSettings({ STATISTIC, POLLUTANTS: '03' })).toThrow(/compatible/)
})
