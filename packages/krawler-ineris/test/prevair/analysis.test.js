import { expect, it } from 'vitest'
import { parseAnalysisName, selectAnalyses } from '../../src/prevair/analysis.js'

const url = 'https://static.data.gouv.fr/resources/prevair-analyses-de-la-qualite-de-lair-pour-la-france-air-quality-analysis-for-france/63444de3-fefe-48f3-8759-102d6234c860/20261228-060115/prevair.analyse.20261227.maxj.no2.public.nc'

it('selects by production and preserves the analysed day across year boundaries', () => {
  const max = { title: 'PREVAIR.analyse.20261227.MAXJ.NO2.public.nc', url }
  const mean = { title: 'PREVAIR.analyse.20251231.MOYJ.PM25.public.nc', url: 'https://static.data.gouv.fr/mean.nc' }
  const resources = [mean, max, max]
  expect(selectAnalyses(resources).map(item => item.key)).toEqual([
    'metropole/analyses/chimere/daily-max/no2/2026-12-28/2026-12-27.tif'
  ])
  const selected = selectAnalyses(resources, '20260101')
  expect(selected[0].key).toBe('metropole/analyses/chimere/daily-mean/pm25/2026-01-01/2025-12-31.tif')
  expect(selectAnalyses(resources, undefined, new Set(['daily-mean']))).toEqual(selected)
  expect(() => selectAnalyses(resources, '20261227')).toThrow(/No PREV/)
})

it.each(['20260229.MAXJ.O3', '20261227.MOYJ0.PM10', '20261227.MAXJ.CO', '20261227.MINJ.O3'])('ignores invalid analyses %s', part => {
  expect(parseAnalysisName(`PREVAIR.analyse.${part}.public.nc`)).toBeUndefined()
})
