import { is } from '@kalisio/common-core/predicates'

export const pollutants = [
  { id: 'so2', geodairCode: '01', unit: 'µg/m³' },
  { id: 'no2', prevairCode: 'NO2', geodairCode: '03', unit: 'µg/m³' },
  { id: 'co', geodairCode: '04', unit: 'mg/m³' },
  { id: 'o3', prevairCode: 'O3', geodairCode: '08', unit: 'µg/m³' },
  { id: 'pm10', prevairCode: 'PM10', geodairCode: '24', unit: 'µg/m³' },
  { id: 'pm25', prevairCode: 'PM25', geodairCode: '39', unit: 'µg/m³' }
]

const byCode = Object.fromEntries(pollutants.map(({ geodairCode, id }) => [geodairCode, id]))
export const defaultPollutants = Object.keys(byCode).join(',')

export function getPollutantIds (codes) {
  if (!is.string(codes)) throw new Error('Invalid pollutant codes')
  const ids = new Set()
  for (const code of codes.split(',').map(code => code.trim()).filter(is.nonEmptyString)) {
    if (!Object.hasOwn(byCode, code)) throw new Error(`Unsupported pollutant: ${code}`)
    ids.add(byCode[code])
  }
  return ids
}
