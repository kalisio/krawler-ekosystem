import { expect, it } from 'vitest'
import { normalizePoint } from '../src/point.js'

it.each([[-180, 90], [180, -90], [0, 0]])('accepts longitude %i and latitude %i', (lon, lat) => {
  expect(normalizePoint(String(lon), String(lat)).coordinates).toEqual([lon, lat])
})

it.each([null, undefined, '', ' ', false, true, [], [1], {}, NaN, Infinity, '11x', -181, 181])('rejects invalid coordinates %j', input => {
  expect(() => normalizePoint(input, 0)).toThrow(/longitude/)
  expect(() => normalizePoint(0, input)).toThrow(/latitude/)
})
