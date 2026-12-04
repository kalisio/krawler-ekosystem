import _ from 'lodash'
import winston from 'winston'
import { hooks } from '@kalisio/krawler'
import fs from 'fs'
import path from 'path'

// Convert an environment variable string to an array
function getEnvArray (key) {
  if (_.isUndefined(process.env[key]) || _.isEmpty(process.env[key])) return []
  // Transform comma-separated string into array
  return process.env[key].split(',').map(value => value.trim())
}

// Job configuration
const outputDir = process.env.OUTPUT_DIR || './output'
const workersLimit = process.env.WORKERS_LIMIT ? Number(process.env.WORKERS_LIMIT) : 1
const template = process.env.TEMPLATE || 'arpege-isobaric'
const chunkSize = process.env.CHUNK_SIZE || '100MiB'
// Optional list of chunk sizes to rotate over successive runs (e.g. '8MiB,16MiB,32MiB,64MiB,100MiB')
const chunkSizes = getEnvArray('CHUNK_SIZES')
const s3DatasetsRoot = process.env.S3_DATASETS_ROOT || 'meteofrance/isobaric/'
const s3StorageClass = process.env.S3_STORAGE_CLASS || 'STANDARD'
const packages = getEnvArray('PACKAGES')
const forecastTimes = getEnvArray('FORECAST_TIMES')

const runIntervalMs = 6 * 60 * 60 * 1000 // 6h

// Rotate over chunk sizes (CHUNK_SIZES) for each successive runs
// It only depends on the folder name, so a run converted in several passes keeps the same chunk size.
function getChunkSize (folderName) {
  if (chunkSizes.length === 0) return chunkSize
  const referenceTime = Date.parse(folderName.slice(folderName.lastIndexOf('_') + 1))
  if (Number.isNaN(referenceTime)) return chunkSize
  const runIndex = Math.floor(referenceTime / runIntervalMs)
  return chunkSizes[runIndex % chunkSizes.length]
}

// Register generateTasks hook
const generateTasks = () => {
  return function (hook) {
    const directoryEntries = fs.readdirSync(outputDir, { withFileTypes: true })
    // Build expected filenames
    const expectedFiles = []
    for (const pkg of packages) {
      for (const forecastTime of forecastTimes) {
        expectedFiles.push(`${pkg}-${forecastTime}.grib2`)
      }
    }
    const tasks = []
    // Ensure S3 path does not end with a slash for consistent path generation
    const cleanS3Path = s3DatasetsRoot.replace(/\/+$/, '')
    // Regex to capture parts of the folder name for path generation
    const folderNameCaptureRegex = /^([^-]+)[^_]+_([^_]+)_(\d{4})-(\d{2})-(\d{2})T([^/]+)$/
    for (const entry of directoryEntries) {
      const folderName = entry.name
      const folderFullPath = path.join(outputDir, folderName)
      // Get zarr dataset target S3 path based on folder name
      const newPath = folderName.replace(folderNameCaptureRegex, '$1/$2/$3/$4/$5/$6')
      const targetFolder = `s3://${cleanS3Path}/${newPath}.zarr`
      // Read all files in the current folder
      const filesInFolder = fs.readdirSync(folderFullPath)
      // Check for GRIB2 files and DONE.txt
      const gribFiles = filesInFolder.filter(file => file.endsWith('.grib2'))
      const hasGrib2 = gribFiles.length > 0
      const hasDoneFile = filesInFolder.includes('DONE.txt')
      if (!hasGrib2 || hasDoneFile) continue
      // If folder has GRIB2 files but no DONE.txt, create a task
      const task = { id: folderFullPath, targetFolder, chunkSize: getChunkSize(folderName), done: false }
      // Check if folder contains all expected GRIB2 files and no extra files
      const hasAllExpected = expectedFiles.every(file => gribFiles.includes(file))
      const hasNoExtraFiles = gribFiles.every(file => expectedFiles.includes(file))
      // Mark folder as completed if all files are present
      if (gribFiles.length === expectedFiles.length && hasAllExpected && hasNoExtraFiles) task.done = true
      tasks.push(task)
    }
    // Attach the generated tasks to the hook
    hook.data.tasks = tasks
    return hook
  }
}
hooks.registerHook('generateTasks', generateTasks)

export default {
  id: 'grib2-to-zarr',
  store: 'fs',
  options: {
    workersLimit,
    faultTolerant: true
  },
  tasks: [{
    id: '<%= taskId %>',
    type: 'noop',
    store: 'fs'
  }],
  hooks: {
    tasks: {
      before: {
        log: (logger, item) => logger.verbose(`Creating task for ${item.id} (chunk size ${item.chunkSize})`)
      },
      after: {
        grib2ToZarr: {
          hook: 'runCommand',
          command: [
            './kazarr',
            '--templates-path ./templates.json',
            `-t ${template}`,
            '--data-mapping cells',
            "-c '{\"version\": 2}'",
            `--s3-storage-class ${s3StorageClass}`,
            '-a chunk_size=<%= chunkSize %>',
            '-o <%= targetFolder %>',
            '<%= id %>'
          ].join(' '),
          stdout: true,
          stderr: true
        },
        apply: {
          // Mark folder as completed if all files are present
          function: (item) => {
            const { id, logger, done } = item
            if (!logger || !id) return
            if (done) {
              const doneFilePath = path.join(id, 'DONE.txt')
              fs.writeFileSync(doneFilePath, 'COMPLETED\n')
              logger.info(`Task ${id} marked as completed`)
            }
            logger.info(`Task ${id} finished`)
          }
        }
      }
    },
    jobs: {
      before: {
        createStores: {
          id: 'fs',
          type: 'fs',
          options: { path: outputDir }
        },
        createLogger: {
          loggerPath: 'taskTemplate.logger',
          Console: {
            format: winston.format.printf(log => winston.format.colorize().colorize(log.level, `${log.level}: ${log.message}`)),
            level: 'verbose'
          }
        },
        generateTasks: {}
      },
      after: {
        removeStores: ['fs'],
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        }
      },
      error: {
        removeStores: ['fs'],
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        }
      }
    }
  }
}
