import { expect, it, vi } from 'vitest'
import { request } from '@kalisio/common-core/operators/request'
import { downloadExport, getMeasurementExportUrl } from '../../src/geodair/api.js'

vi.mock('@kalisio/common-core/operators/request', () => ({ request: vi.fn() }))

it('encodes the requested UTC window, statistic and family', () => {
  const url = new URL(getMeasurementExportUrl({
    startTime: new Date('2026-01-01T22:00:00Z'),
    endTime: new Date('2026-01-02T03:00:00Z'),
    statistic: 'a1',
    family: '2000'
  }))
  expect(url.pathname).toBe('/api-ext/statistique/export')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    date_debut: '01/01/2026 22:00',
    date_fin: '02/01/2026 03:00',
    type_donnee: 'a1',
    famille_polluant: '2000'
  })
})

it('trims the identifier, strips the BOM and delegates retries to common-core', async () => {
  const csv = '"Date de début";"Date de fin";Polluant'
  request.mockReturnValueOnce({ fetch: async () => ({ ok: true, text: async () => '\uFEFF' + csv }) })
  expect(await downloadExport(' file-1.csv\n', 'key')).toBe(csv)
  const [url, options] = request.mock.lastCall
  expect(url).toBe('https://www.geodair.fr/api-ext/download?id=file-1.csv')
  expect(options).toMatchObject({ headers: { apikey: 'key' }, timeout: 30000, retries: 2, retryDelay: 2000 })
  expect(options.shouldRetry({ error: new Error('network') })).toBe(true)
  for (const status of [404, 408, 500, 502, 503, 504]) {
    expect(options.shouldRetry({ response: { status } })).toBe(true)
  }
  expect(options.shouldRetry({ response: { status: 401 } })).toBe(false)
})

it.each(['../file', ' ', null, 123])('rejects identifier %j before requesting a download', async id => {
  request.mockClear()
  await expect(downloadExport(id, 'key')).rejects.toThrow(/identifier/)
  expect(request).not.toHaveBeenCalled()
})

it.each([[403, /HTTP 403/], [200, /Unexpected GEODAIR response/]])('rejects non-CSV HTTP %i responses', async (status, error) => {
  request.mockReturnValueOnce({ fetch: async () => new Response('denied', { status }) })
  await expect(downloadExport('file', 'key')).rejects.toThrow(error)
})
