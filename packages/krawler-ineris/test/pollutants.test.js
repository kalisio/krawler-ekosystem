import { expect, it } from 'vitest'
import { defaultPollutants, getPollutantIds } from '../src/pollutants.js'

it('resolves default and filtered codes without duplicates', () => {
  expect(getPollutantIds(defaultPollutants)).toEqual(new Set(['so2', 'no2', 'co', 'o3', 'pm10', 'pm25']))
  expect([...getPollutantIds(' 01,39,,01 ')]).toEqual(['so2', 'pm25'])
})

it.each(['1', 'constructor', '99'])('rejects unknown codes including %s', code => {
  expect(() => getPollutantIds(code)).toThrow(/Unsupported pollutant/)
})

it.each([null, 1, ['01']])('rejects non-string selections %j', codes => {
  expect(() => getPollutantIds(codes)).toThrow(/Invalid pollutant codes/)
})
