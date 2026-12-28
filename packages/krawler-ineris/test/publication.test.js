import { afterEach, expect, it, vi, onTestFinished } from 'vitest'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { logger } from '@kalisio/krawler'
import { createPublication, dataPath, publicationEnabled } from '../src/publication.js'

vi.mock('node:child_process', async importOriginal => ({
  ...await importOriginal(),
  execFile: (tool, args, callback) => callback(null, '')
}))

afterEach(() => vi.restoreAllMocks())

const env = {
  S3_ENDPOINT: 'https://storage.example.org',
  S3_ACCESS_KEY_ID: 'dummy-id',
  S3_SECRET_ACCESS_KEY: 'dummy-secret',
  S3_BUCKET: 'air-quality',
  S3_REGION: 'test-region'
}

it('keeps absent configuration silent and local', () => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  expect(createPublication('data', {})).toEqual({ after: {}, error: {} })
  expect(warn).not.toHaveBeenCalled()
})

it.each(Object.keys(env))('disables publication for missing or blank %s', key => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  for (const value of [undefined, '', '  ']) {
    warn.mockClear()
    const config = { ...env, [key]: value }
    expect(createPublication('data', config).after).toEqual({})
    expect(warn).toHaveBeenCalledOnce()
    for (const secret of Object.values(env)) expect(JSON.stringify(warn.mock.calls)).not.toContain(secret)
  }
})

it.each(['', '  ', '///'])('publishes at the bucket root for prefix %j', value => {
  const { after } = createPublication('data', { ...env, S3_BUCKET_PATH: value })
  expect(after.runCommand.command[3]).toMatch(/^prevair\w+:air-quality$/)
})

it.each(['../outside', 'air/./data', 'air/../data', 'air\\data', 'air\ndata'])('keeps unsafe prefix %j local', value => {
  const config = { ...env, S3_BUCKET_PATH: value }
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  expect(createPublication('data', config)).toEqual({ after: {}, error: {} })
  expect(warn).toHaveBeenCalledOnce()
  expect(publicationEnabled(config)).toBe(false)
})

it.each(['private', 'public-read'])('passes the %s object ACL to rclone', acl => {
  const { after } = createPublication('data', { ...env, S3_ACL: acl })
  expect(after.runCommand.command.slice(-2)).toEqual(['--s3-acl', acl])
})

it.each(['', ' ', 'public-write', 'PUBLIC-READ', null])('keeps files local for invalid S3_ACL %j', acl => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  const config = { ...env, S3_ACL: acl }
  expect(createPublication('data', config)).toEqual({ after: {}, error: {} })
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('S3_ACL'))
  expect(publicationEnabled(config)).toBe(false)
})

it('only adds a single copy command for successful jobs with final files', () => {
  expect(publicationEnabled(env)).toBe(true)
  const hooks = createPublication('data', env)
  const { runCommand } = hooks.after
  expect(runCommand).toMatchObject({ perItem: false, spawn: true })
  expect(runCommand.command.slice(0, 3)).toEqual(['rclone', 'copy', path.resolve('data')])
  expect(runCommand.command[3]).toMatch(/^prevair\w+:air-quality$/)
  expect(runCommand.command.slice(4)).toEqual([
    '--config', '/dev/null', '--files-from-raw', expect.any(String),
    '--s3-no-check-bucket', '--s3-acl', 'private'
  ])
  expect(hooks.error.runCommand).toBeUndefined()
  const success = { files: ['metropole/forecasts/test.tif'] }
  const enabled = runCommand.match.predicate
  expect(enabled([success])).toBe(true)
  expect(enabled([success, { error: new Error('failed'), files: [] }])).toBe(false)
  expect(enabled([success, {}])).toBe(false)
  expect(enabled([{ files: [] }])).toBe(false)
  expect(enabled([{ files: ['download.nc'] }])).toBe(false)
  expect(enabled([{ files: ['forecast.tif.tmp'] }])).toBe(false)
  expect(enabled([{ files: ['../other.tif'] }])).toBe(false)
  expect(enabled([])).toBe(false)
  for (const secret of [env.S3_ACCESS_KEY_ID, env.S3_SECRET_ACCESS_KEY, env.S3_ENDPOINT]) {
    expect(JSON.stringify(hooks)).not.toContain(secret)
  }
})

it.each(['after', 'error'])('limits Rclone to the manifest and clears its environment on %s', async stage => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ineris-s3-'))
  const publication = createPublication(dir, { ...env, S3_BUCKET_PATH: ' /ineris//prevair/ ' })
  const { preparePublication, runCommand } = publication.after
  expect(runCommand.command[3]).toMatch(/^prevair\w+:air-quality\/ineris\/prevair$/)
  const cleanup = publication[stage].cleanupPublication.function
  onTestFinished(async () => {
    await cleanup()
    await rm(dir, { recursive: true, force: true })
  })
  const files = ['metropole/measurements/a.geojson', 'metropole/forecasts/b.tif']
  await preparePublication.function(files.map(file => ({ files: [file] })))
  const prefix = 'RCLONE_CONFIG_' + runCommand.command[3].split(':')[0].toUpperCase() + '_'
  expect(process.env[prefix + 'TYPE']).toBe('s3')
  expect(process.env[prefix + 'SECRET_ACCESS_KEY']).toBe(env.S3_SECRET_ACCESS_KEY)
  expect(process.env[prefix + 'ACCESS_KEY_ID']).toBe(env.S3_ACCESS_KEY_ID)
  expect(JSON.stringify(publication)).not.toContain(env.S3_SECRET_ACCESS_KEY)
  expect(await readFile(runCommand.command[7], 'utf8')).toBe(files.join('\n'))
  await cleanup()
  expect(Object.keys(process.env).some(key => key.startsWith(prefix))).toBe(false)
  expect(await readdir(dir)).toEqual([])
})

it('resolves the shared output directory', () => {
  expect(dataPath({})).toBe(path.resolve('output/data'))
  expect(dataPath({ PATH_DATA: 'custom' })).toBe(path.resolve('custom'))
})

it.each([{ S3_BUCKET_PATH: 'only' }, { ...env, S3_BUCKET: '../outside' }])('warns for invalid bucket configuration', config => {
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  expect(publicationEnabled(config)).toBe(false)
  expect(warn).toHaveBeenCalledOnce()
})
