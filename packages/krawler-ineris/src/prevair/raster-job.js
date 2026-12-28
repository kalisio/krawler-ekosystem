import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { forecastStatistics } from '../statistics.js'
import { createPublication, dataPath } from '../publication.js'
import {
  checkGdal, inspectRaster, gdalCommand, publishRaster, removeRasterFiles
} from './raster.js'

function convert (assignCrs) {
  return {
    hook: 'runCommand',
    match: { predicate: task => task.source.assignCrs === assignCrs },
    spawn: true,
    command: gdalCommand(assignCrs),
    options: { stdio: 'ignore' }
  }
}

export function createRasterJob (id, store, getTasks) {
  const PATH_DATA = dataPath()
  const STATISTICS = forecastStatistics(process.env.STATISTICS)
  const PRODUCTION_DATE = process.env.PRODUCTION_DATE?.trim() || undefined
  const directory = path.join(PATH_DATA, `.${store}-${randomUUID()}`)
  const publication = createPublication(PATH_DATA)
  const cleanup = {
    removeFiles: { hook: 'apply', dataPath: 'data', function: () => removeRasterFiles(directory) },
    removeStores: { id: store, faultTolerant: true }
  }

  return {
    id,
    store,
    options: { workersLimit: 1, faultTolerant: false },
    taskTemplate: { type: 'http' },
    tasks: [],
    hooks: {
      jobs: {
        before: {
          createStores: { id: store, type: 'fs', options: { path: directory } },
          apply: {
            function: async job => {
              await checkGdal()
              job.tasks = await getTasks(PRODUCTION_DATE, directory, PATH_DATA, STATISTICS)
            }
          }
        },
        after: { ...publication.after, ...cleanup },
        error: { ...publication.error, ...cleanup }
      },
      tasks: {
        after: {
          inspect: {
            hook: 'apply',
            function: async task => {
              task.source = await inspectRaster(task.input)
            }
          },
          assignGeographicCrs: convert(true),
          preserveCrs: convert(false),
          apply: {
            function: async task => {
              await publishRaster(task.temporary, task.output, task.source)
              task.files = [path.relative(PATH_DATA, task.output)]
            }
          }
        }
      }
    }
  }
}
