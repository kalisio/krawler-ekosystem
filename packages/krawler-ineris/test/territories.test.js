import { expect, it } from 'vitest'
import { getGeodairTerritory } from '../src/territories.js'

it.each(['FR11001', 'FR44002', 'FR94003'])('maps metropolitan ZAS %s by prefix', code => {
  expect(getGeodairTerritory(code)?.id).toBe('metropole')
})

it.each([undefined, 'FR', 'FR99', 'EURO'])('does not infer a region for %s', code => {
  expect(getGeodairTerritory(code)).toBeUndefined()
})
