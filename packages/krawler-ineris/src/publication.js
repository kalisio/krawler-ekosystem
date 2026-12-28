import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { writeFile, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { is } from '@kalisio/common-core/predicates'
import { logger } from '@kalisio/krawler'

const variables = ['S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET', 'S3_REGION']
const execute = promisify(execFile)

export function dataPath (env = process.env) {
  return path.resolve(env.PATH_DATA?.trim() || './output/data')
}

function publicationDestination (env) {
  if (variables.every(key => is.nonEmptyString(env[key]))) {
    if (env.S3_ACL !== undefined && !['private', 'public-read'].includes(env.S3_ACL)) {
      logger.warn('Invalid S3_ACL. Keeping PREV’AIR outputs local.')
      return
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(env.S3_BUCKET)) {
      logger.warn('Invalid S3_BUCKET. Keeping PREV’AIR outputs local.')
      return
    }
    const { S3_BUCKET_PATH: value = '' } = env
    if (typeof value === 'string' && !/[\r\n]/.test(value)) {
      const prefix = value.trim().split('/').filter(Boolean).join('/')
      if (!prefix) return env.S3_BUCKET
      if (is.safeRelativePath(prefix)) return `${env.S3_BUCKET}/${prefix}`
    }
    logger.warn('Invalid S3_BUCKET_PATH. Keeping PREV’AIR outputs local.')
    return
  }
  if (is.defined(env.S3_ACL) || is.defined(env.S3_BUCKET_PATH) || variables.some(key => is.defined(env[key]))) logger.warn('Incomplete S3 configuration. Keeping PREV’AIR outputs local.')
}

export function publicationEnabled (env) {
  return publicationDestination(env) !== undefined
}

function rcloneCommand (directory, remote, destination, manifest, acl = 'private') {
  return [
    'rclone', 'copy', directory, `${remote}:${destination}`,
    '--config', '/dev/null', '--files-from-raw', manifest,
    '--s3-no-check-bucket', '--s3-acl', acl
  ]
}

function isPublishedFile (key) {
  return is.safeRelativePath(key) && /\.(geojson|tif)$/.test(key)
}

function canPublish (tasks) {
  return is.array(tasks) && tasks.every(task =>
    is.nil(task.error) && is.array(task.files) && task.files.every(isPublishedFile)
  ) && tasks.some(task => task.files.length > 0)
}

function configureRemote (prefix, env) {
  process.env[prefix + 'TYPE'] = 's3'
  process.env[prefix + 'PROVIDER'] = 'Other'
  process.env[prefix + 'ENDPOINT'] = env.S3_ENDPOINT
  process.env[prefix + 'REGION'] = env.S3_REGION
  process.env[prefix + 'ACCESS_KEY_ID'] = env.S3_ACCESS_KEY_ID
  process.env[prefix + 'SECRET_ACCESS_KEY'] = env.S3_SECRET_ACCESS_KEY
}

export function createPublication (outputDir, env = process.env) {
  const destination = publicationDestination(env)
  if (!destination) return { after: {}, error: {} }
  const directory = path.resolve(outputDir)
  const remote = 'prevair' + randomUUID().replaceAll('-', '')
  const manifest = path.join(directory, `.${remote}.txt`)
  const prefix = `RCLONE_CONFIG_${remote.toUpperCase()}_`
  async function prepare (tasks) {
    await execute('rclone', ['version'])
    // Only copy final paths produced by this successful run.
    await writeFile(manifest, tasks.flatMap(task => task.files).join('\n'), { flag: 'wx' })
    configureRemote(prefix, env)
  }
  async function cleanup () {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith(prefix)) delete process.env[key]
    }
    await rm(manifest, { force: true })
  }
  const cleanupPublication = { hook: 'apply', dataPath: 'data', function: cleanup }
  const match = { predicate: canPublish }
  return {
    after: {
      preparePublication: { hook: 'apply', perItem: false, match, function: prepare },
      runCommand: {
        perItem: false,
        match,
        spawn: true,
        command: rcloneCommand(directory, remote, destination, manifest, env.S3_ACL),
        options: { stdio: 'ignore' }
      },
      cleanupPublication
    },
    error: { cleanupPublication }
  }
}
