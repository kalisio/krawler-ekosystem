import { is } from '@kalisio/common-core/predicates'
import { request } from '@kalisio/common-core/operators/request'
import { date } from '@kalisio/common-time'

export const API_BASE_URL = 'https://www.geodair.fr/api-ext'

export function getMeasurementExportUrl ({ startTime, endTime, statistic, family }) {
  const query = new URLSearchParams({
    date_debut: date.format(startTime, 'DD/MM/YYYY HH:mm'),
    date_fin: date.format(endTime, 'DD/MM/YYYY HH:mm'),
    type_donnee: statistic,
    famille_polluant: family
  })
  return `${API_BASE_URL}/statistique/export?${query}`
}

const RETRYABLE_STATUSES = [404, 408, 500, 502, 503, 504]

export async function downloadExport (id, apiKey) {
  if (!is.nonEmptyString(id)) throw new Error('Invalid GEODAIR export identifier')
  const exportId = id.trim()
  if (!/^[\w.-]+$/.test(exportId)) {
    throw new Error('Invalid GEODAIR export identifier')
  }
  const url = `${API_BASE_URL}/download?id=${encodeURIComponent(exportId)}`
  const response = await request(url, {
    headers: { apikey: apiKey },
    timeout: 30000,
    retries: 2,
    retryDelay: 2000,
    // GEOD’AIR answers 404 until the export is ready.
    shouldRetry: ({ error, response }) => is.defined(error) || is.oneOf(response?.status, RETRYABLE_STATUSES)
  }).fetch()
  if (!response.ok) throw new Error(`GEODAIR HTTP ${response.status}`)
  const csv = (await response.text()).replace(/^\uFEFF/, '')
  if (!/^"?Date de début"?;"?Date de fin"?;/.test(csv)) {
    throw new Error('Unexpected GEODAIR response')
  }
  return csv
}
