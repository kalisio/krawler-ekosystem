import { forecastStatistics } from './src/statistics.js'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createPublication, dataPath } from './src/publication.js'
import {
  checkGdal, getForecastTasks, inspectForecast, gdalCommand, publishForecast, removeForecastFiles
} from './src/prevair/forecast.js'

const PATH_DATA = dataPath()
const STATISTICS = forecastStatistics(process.env.STATISTICS)
const PRODUCTION_DATE = process.env.PRODUCTION_DATE?.trim() || undefined
const directory = path.join(PATH_DATA, `.forecast-${randomUUID()}`)
const publication = createPublication(PATH_DATA)
const cleanup = {
  removeFiles: { hook: 'apply', dataPath: 'data', function: () => removeForecastFiles(directory) },
  removeStores: { id: 'forecast', faultTolerant: true }
}

function convert (assignCrs) {
  return {
    hook: 'runCommand',
    match: { predicate: task => task.source.assignCrs === assignCrs },
    spawn: true,
    command: gdalCommand(assignCrs),
    options: { stdio: 'ignore' }
  }
}

export default {
  id: 'prevair-forecasts',
  store: 'forecast',
  options: { workersLimit: 1, faultTolerant: false },
  taskTemplate: { type: 'http' },
  tasks: [],
  hooks: {
    jobs: {
      before: {
        createStores: { id: 'forecast', type: 'fs', options: { path: directory } },
        apply: {
          function: async job => {
            await checkGdal()
            job.tasks = await getForecastTasks(PRODUCTION_DATE, directory, PATH_DATA, STATISTICS)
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
            task.source = await inspectForecast(task.input)
          }
        },
        assignGeographicCrs: convert(true),
        preserveCrs: convert(false),
        apply: {
          function: async task => {
            await publishForecast(task.temporary, task.output, task.source)
            task.files = [path.relative(PATH_DATA, task.output)]
          }
        }
      }
    }
  }
}
