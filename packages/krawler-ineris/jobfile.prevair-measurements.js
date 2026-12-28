import { measurementSettings } from './src/statistics.js'
import winston from 'winston'
import { date } from '@kalisio/common-time'
import { createPublication, dataPath } from './src/publication.js'
import { groupMeasurements, indexStations, writeMeasurements } from './src/prevair/measurements.js'

const DB_URL = process.env.DB_URL || 'mongodb://127.0.0.1:27017/geodair'
const PATH_DATA = dataPath()
const MEASUREMENTS_COLLECTION = 'geodair-measurements'
const STATIONS_COLLECTION = 'geodair-stations'

const publication = createPublication(PATH_DATA)

const { STATISTIC, POLLUTANTS, LOOKBACK_PERIOD, geodairCode, pollutants } = measurementSettings(process.env)

let stations

function measurementTask () {
  const endTime = date.startOf(new Date(), 'hour')
  const startTime = date.subtractDuration(endTime, LOOKBACK_PERIOD)
  return {
    taskId: STATISTIC,
    options: {
      collection: MEASUREMENTS_COLLECTION,
      query: {
        'properties.statistic': geodairCode,
        time: {
          $gte: startTime,
          $lte: endTime
        }
      },
      project: { _id: 0 }
    }
  }
}

export default {
  id: 'prevair-measurements',
  store: 'memory',
  options: {
    workersLimit: 1,
    faultTolerant: false
  },
  taskTemplate: {
    id: 'prevair-measurements/<%= taskId %>',
    type: 'mongo'
  },
  tasks: [],
  hooks: {
    tasks: {
      after: {
        readJson: {},
        apply: {
          function: async (item) => {
            const layers = groupMeasurements(item.data, pollutants, STATISTIC, stations)
            await writeMeasurements(PATH_DATA, layers)
            item.files = [...layers.keys()]
            delete item.stream
          }
        },
        log: (logger, item) => {
          logger.info(`${item.files.length} GeoJSON files generated.`)
        },
        clearData: {}
      }
    },
    jobs: {
      before: {
        // Krawler reuses the same job definition on each cron tick.
        apply: {
          function: job => { job.tasks = [measurementTask()] }
        },
        printEnv: {
          PATH_DATA,
          STATISTIC,
          POLLUTANTS,
          LOOKBACK_PERIOD
        },
        createStores: {
          id: 'memory'
        },
        createLogger: {
          loggerPath: 'taskTemplate.logger',
          Console: {
            format: winston.format.printf(log =>
              winston.format.colorize().colorize(
                log.level,
                `${log.level}: ${log.message}`
              )
            ),
            level: 'verbose'
          }
        },
        connectMongo: {
          url: DB_URL,
          clientPath: 'taskTemplate.options.client'
        },
        readMongoCollection: {
          clientPath: 'taskTemplate.options.client',
          collection: STATIONS_COLLECTION,
          project: { _id: 0, properties: 1 },
          dataPath: 'data.stations'
        },
        indexStations: {
          hook: 'apply',
          function: job => {
            stations = indexStations(job.stations)
            delete job.stations
          }
        }
      },
      after: {
        ...publication.after,
        disconnectMongo: {
          clientPath: 'taskTemplate.options.client'
        },
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        },
        removeStores: ['memory']
      },
      error: {
        ...publication.error,
        disconnectMongo: {
          clientPath: 'taskTemplate.options.client'
        },
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        },
        removeStores: ['memory']
      }
    }
  }
}
