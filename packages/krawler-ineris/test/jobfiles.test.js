import { expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import station from './fixtures/station.json'
import rows from './fixtures/rows.json'
import measurement from './fixtures/measurement.json'

it('passes parsed rows through the job hooks to the configured GeoJSON path', async ({ onTestFinished }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ineris-jobs-'))
  onTestFinished(() => {
    vi.unstubAllEnvs()
    return rm(dir, { recursive: true, force: true })
  })
  vi.stubEnv('S3_ACL', 'public-read')
  vi.stubEnv('S3_ENDPOINT', 'https://storage.example.org')
  vi.stubEnv('S3_BUCKET', 'test-bucket')
  vi.stubEnv('S3_REGION', 'test-region')
  vi.stubEnv('S3_ACCESS_KEY_ID', 'dummy-access')
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 'dummy-secret')
  vi.stubEnv('TTL', '0')
  vi.stubEnv('TIMEOUT', '10ms')
  vi.stubEnv('FAMILY', '0001')
  vi.stubEnv('PATH_DATA', dir)
  vi.stubEnv('POLLUTANTS', '39')
  vi.stubEnv('STATISTIC', 'hourly-mean')
  vi.stubEnv('LOOKBACK_PERIOD', 'PT6H')
  const { default: stations } = await import('../jobfile.geodair-stations.js')
  const { default: ingest } = await import('../jobfile.geodair-measurements.js')
  const { default: publish } = await import('../jobfile.prevair-measurements.js')
  for (const job of [ingest, publish]) job.hooks.jobs.before.apply.function(job)
  for (const job of [stations, ingest, publish]) expect(job.options.faultTolerant).toBe(false)
  expect(ingest.hooks.jobs.before.printEnv).toMatchObject({ TTL: 604800, TIMEOUT: 3600000 })
  expect(new URL(ingest.tasks[0].options.url).searchParams.get('famille_polluant')).toBe('0001')
  const sites = { data: [station] }
  stations.hooks.tasks.after.apply.function(sites)
  const item = { data: [{ ...rows[0], valeur: '-0.25' }, rows[1]] }
  ingest.hooks.tasks.after.apply.function(item)
  expect(item.data[0].properties.stationCode).toBe(sites.data[0].properties.stationCode)
  expect(item.data[0].properties).not.toHaveProperty('no2')
  const { collection, query } = publish.tasks[0].options
  expect(collection).toBe(ingest.hooks.tasks.after.updateMongoCollection.collection)
  expect(query['properties.statistic']).toBe(item.data[0].properties.statistic)
  await publish.hooks.tasks.after.apply.function(item)
  expect(item.files).toEqual([`martinique/measurements/hourly-mean/pm25/${measurement.time}.geojson`])
  const { default: forecast } = await import('../jobfile.prevair-forecasts.js')
  expect(forecast.id).toBe('prevair-forecasts')
  const { default: analysis } = await import('../jobfile.prevair-analyses.js')
  expect(analysis.id).toBe('prevair-analyses')
  for (const job of [publish, forecast, analysis]) {
    expect(job.hooks.jobs.after.runCommand.command.slice(-2)).toEqual(['--s3-acl', 'public-read'])
    expect(job.hooks.jobs.after.runCommand.match.predicate([item])).toBe(true)
    expect(job.hooks.jobs.error.runCommand).toBeUndefined()
    expect(JSON.stringify(job)).not.toMatch(/dummy-access|dummy-secret/)
  }
  const file = path.join(dir, 'martinique/measurements/hourly-mean/pm25', `${measurement.time}.geojson`)
  const { features } = JSON.parse(await readFile(file, 'utf8'))
  expect(features[0].properties.pm25).toBe(-0.25)
  expect(features[0].properties.measurementId).toBe(measurement.properties.measurementId)
})

it('refreshes daily windows and preserves producer codes across scheduled runs', async ({ onTestFinished }) => {
  vi.resetModules()
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.resetModules()
  })
  vi.stubEnv('STATISTIC', 'daily-max')
  vi.stubEnv('LOOKBACK_PERIOD', undefined)
  vi.stubEnv('POLLUTANTS', undefined)
  const { default: ingest } = await import('../jobfile.geodair-measurements.js')
  const { default: publish } = await import('../jobfile.prevair-measurements.js')
  for (const day of ['2026-01-03', '2026-01-04']) {
    vi.setSystemTime(new Date(day))
    for (const job of [ingest, publish]) job.hooks.jobs.before.apply.function(job)
    const params = new URL(ingest.tasks[0].options.url).searchParams
    expect(params.get('type_donnee')).toBe('a10')
    expect(params.get('date_fin')).toBe(day.slice(-2) + '/01/2026 00:00')
    expect(publish.tasks[0].options.query).toMatchObject({
      'properties.statistic': 'a10',
      time: { $lte: new Date(day) }
    })
  }
})
