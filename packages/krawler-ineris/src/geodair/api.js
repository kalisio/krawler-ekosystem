import { setTimeout as delay } from 'node:timers/promises'
import { getLogger } from '@kalisio/common-core/runtime'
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

const logger = getLogger(['krawler-ineris', 'geodair'])
const RETRY_DELAY = 2000

async function discardResponse (response) {
  try {
    await response.body?.cancel()
  } catch {
    // Cleanup must not mask the HTTP status.
  }
}

async function fetchExport (url, apiKey) {
  // Poll missing exports locally. Other failures share the same retry budget.
  let retries = 2
  while (true) {
    let remaining
    const response = await request(url, {
      headers: { apikey: apiKey },
      timeout: 30000,
      retries,
      retryDelay: RETRY_DELAY,
      shouldRetry: ({ error, response, attempt }) => {
        if (response?.status === 404) {
          remaining = retries - attempt
        }
        return is.defined(error) || [408, 500, 502, 503, 504].includes(response?.status)
      }
    }).fetch()
    if (remaining === undefined) return response
    retries = remaining
    const after = response.headers.get('retry-after')?.trim()
    const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
    if (wait > 60000) return response
    await discardResponse(response)
    logger.debug('GEODAIR export not yet available, retrying...')
    await delay(Number.isNaN(wait) ? RETRY_DELAY : Math.max(0, wait))
  }
}

export async function downloadExport (id, apiKey) {
  if (!is.nonEmptyString(id)) throw new Error('Invalid GEODAIR export identifier')
  const exportId = id.trim()
  if (!/^[\w.-]+$/.test(exportId)) {
    throw new Error('Invalid GEODAIR export identifier')
  }
  const url = `${API_BASE_URL}/download?id=${encodeURIComponent(exportId)}`
  const response = await fetchExport(url, apiKey)
  if (!response.ok) {
    await discardResponse(response)
    throw new Error(`GEODAIR HTTP ${response.status}`)
  }
  const csv = (await response.text()).replace(/^\uFEFF/, '')
  if (!/^"?Date de début"?;"?Date de fin"?;/.test(csv)) {
    throw new Error('Unexpected GEODAIR response')
  }
  return csv
}
