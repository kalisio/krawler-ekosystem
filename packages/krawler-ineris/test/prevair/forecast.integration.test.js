import { promisify } from 'node:util'
import { expect, it, vi } from 'vitest'
import { spawnSync, execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { hooks, services } from '@kalisio/krawler'
import { request } from '@kalisio/common-core/operators/request'
import { publishForecast } from '../../src/prevair/forecast.js'
import catalogue from '../fixtures/catalogue.json'

vi.mock('@kalisio/common-core/operators/request', () => ({ request: vi.fn() }))

const execute = promisify(execFile)
const available = ['gdal_create', 'gdalinfo', 'gdal_translate'].every(tool => spawnSync(tool, ['--version']).status === 0)

async function runHooks (pipeline, context) {
  for (const hook of pipeline.create) await hook(context)
}

it.runIf(available)('converts an offline NetCDF through the fs store and Krawler hooks', async ({ onTestFinished }) => {
  const root = await mkdtemp(path.join(tmpdir(), 'prevair test-'))
  onTestFinished(async () => {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })
  const file = path.join(root, 'sample.nc')
  const tif = path.join(root, 'sample.tif')
  const vrt = path.join(root, 'sample.vrt')
  await execute('gdal_create', [
    '-of', 'GTiff', '-a_nodata', '-9999', '-ot', 'Float64', '-outsize', '20', '12',
    '-a_ullr', '10000', '52000', '12000', '41000', '-a_srs', 'EPSG:2154', '-burn', '-2.5', tif
  ], { stdio: 'pipe' })
  await execute('gdal_translate', ['-of', 'VRT', tif, vrt])
  const xml = await readFile(vrt, 'utf8')
  await writeFile(vrt, xml.replace(/<VRTRasterBand[^>]*>/, '$&<Metadata><MDI key="units">ug/m3</MDI></Metadata>'))
  await execute('gdal_translate', ['-of', 'netCDF', vrt, file])
  await rm(tif)
  await rm(vrt)
  vi.stubEnv('STATISTICS', 'daily-max')
  vi.stubEnv('PATH_DATA', root)
  vi.stubEnv('PRODUCTION_DATE', '20261221')
  vi.stubEnv('S3_ENDPOINT', undefined)
  request.mockReturnValueOnce({ fetch: async () => Response.json(catalogue) })
  const { default: job } = await import('../../jobfile.prevair-forecasts.js')
  const storesService = services.stores()
  const tasksService = services.tasks({ storesService })
  tasksService.registerGenerator('http', () => createReadStream(file))
  const service = services.jobs({ storesService, tasksService })
  const jobs = hooks.activateHooks(job.hooks.jobs)
  const tasks = hooks.activateHooks(job.hooks.tasks)
  const context = { service, method: 'create', type: 'before', data: job }
  await runHooks(jobs.before, context)
  const result = await service.create(job)
  expect(result).toHaveLength(1)
  await runHooks(tasks.after, { method: 'create', type: 'after', result: result[0] })
  await runHooks(jobs.after, { ...context, type: 'after', result })
  const intermediate = path.join(root, 'intermediate.tif')
  await execute('gdal_create', ['-of', 'GTiff', '-outsize', '2', '2', intermediate])
  await expect(publishForecast(intermediate, result[0].output)).rejects.toThrow(/Invalid forecast COG/)
  await rm(intermediate)
  expect((await readdir(root)).sort()).toEqual(['metropole', 'sample.nc'])
  const info = JSON.parse((await execute('gdalinfo', ['-json', '-mm', result[0].output], { stdio: 'pipe' })).stdout)
  expect(info.metadata.IMAGE_STRUCTURE).toMatchObject({ LAYOUT: 'COG', COMPRESSION: 'DEFLATE', PREDICTOR: '3' })
  expect(info.coordinateSystem.wkt).toContain('2154')
  expect(info.bands[0]).toMatchObject({ type: 'Float32', unit: 'ug/m3', noDataValue: -9999, computedMin: -2.5, computedMax: -2.5 })
  request.mockReturnValueOnce({ fetch: async () => Response.json(catalogue) })
  await runHooks(jobs.before, context)
  const [failed] = await service.create(job)
  const error = new Error('Conversion failed')
  await runHooks(jobs.error, { ...context, type: 'error', original: context, error })
  await expect(readdir(path.dirname(failed.input))).rejects.toMatchObject({ code: 'ENOENT' })
})
