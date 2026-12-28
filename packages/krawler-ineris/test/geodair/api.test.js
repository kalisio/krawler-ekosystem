import { afterEach, expect, it, vi } from 'vitest'
import { downloadExport, getMeasurementExportUrl } from '../../src/geodair/api.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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

const csv = '"Date de début";"Date de fin";Polluant'

function mockDownloads (...statuses) {
  const fetch = vi.fn()
  for (const status of statuses) {
    fetch.mockResolvedValueOnce(new Response('secret', {
      status,
      headers: { 'Retry-After': '0' }
    }))
  }
  vi.stubGlobal('fetch', fetch)
  return vi.spyOn(console, 'debug').mockImplementation(() => {})
}

it('retries the same missing export and strips the CSV BOM', async () => {
  const debug = mockDownloads()
  fetch.mockResolvedValueOnce(new Response('secret', { status: 404 }))
    .mockResolvedValueOnce(new Response('\uFEFF' + csv))
  const start = performance.now()
  expect(await downloadExport(' file-1.csv\n', 'secret')).toBe(csv)
  expect(performance.now() - start).toBeGreaterThanOrEqual(1950)
  expect(fetch).toHaveBeenCalledTimes(2)
  for (const [url, options] of fetch.mock.calls) {
    expect(url).toBe('https://www.geodair.fr/api-ext/download?id=file-1.csv')
    expect(new Headers(options.headers).get('apikey')).toBe('secret')
  }
  expect(debug.mock.calls).toEqual([['GEODAIR export not yet available, retrying...']])
})

it.each([404, 408, 500, 502, 503, 504])('shares the retry limit across HTTP %i and missing exports', async status => {
  const debug = mockDownloads(status, 404, 404)
  await expect(downloadExport('file', 'secret')).rejects.toThrow(/^GEODAIR HTTP 404$/)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(debug).toHaveBeenCalledTimes(2)
  if (status !== 404) expect(debug).toHaveBeenCalledWith('Retrying request', { attempt: 1, status })
  expect(JSON.stringify(debug.mock.calls)).not.toContain('secret')
})

it.each(['../file', ' ', null, 123])('rejects identifier %j before requesting a download', async id => {
  vi.stubGlobal('fetch', vi.fn())
  await expect(downloadExport(id, 'key')).rejects.toThrow(/identifier/)
  expect(fetch).not.toHaveBeenCalled()
})

it.each([[403, /HTTP 403$/], [200, /Unexpected GEODAIR response$/]])('rejects non-CSV HTTP %i responses', async (status, error) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status })))
  await expect(downloadExport('file', 'key')).rejects.toThrow(error)
})
