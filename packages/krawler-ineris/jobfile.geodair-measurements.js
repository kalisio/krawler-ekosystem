import { measurementSettings } from './src/statistics.js'
import winston from 'winston'
import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { is } from '@kalisio/common-core/predicates'
import { cast } from '@kalisio/common-core/utilities'
import { date } from '@kalisio/common-time'
import { getMeasurementExportUrl, downloadExport } from './src/geodair/api.js'
import { aggregateMeasurements } from './src/geodair/measurements.js'

const API_KEY = process.env.API_KEY
const FAMILY = process.env.FAMILY?.trim() || '2000'

function positiveInteger (value, fallback) {
  const number = cast.integer(value)
  if (is.positiveInteger(number)) return number
  return fallback
}

const TTL = positiveInteger(process.env.TTL, 7 * 24 * 60 * 60)
const TIMEOUT = positiveInteger(process.env.TIMEOUT, 60 * 60 * 1000)
const DB_URL = process.env.DB_URL || 'mongodb://127.0.0.1:27017/geodair'
const MEASUREMENTS_COLLECTION = 'geodair-measurements'

const { STATISTIC, POLLUTANTS, LOOKBACK_PERIOD, geodairCode, pollutants } = measurementSettings(process.env)

function measurementTask () {
  const endTime = date.startOf(new Date(), 'hour')
  const startTime = date.subtractDuration(endTime, LOOKBACK_PERIOD)
  return {
    taskId: FAMILY,
    options: {
      url: getMeasurementExportUrl({ startTime, endTime, statistic: geodairCode, family: FAMILY }),
      headers: { apikey: API_KEY }
    }
  }
}

export default {
  id: 'geodair-measurements',
  store: 'memory',
  options: {
    workersLimit: 1,
    faultTolerant: false,
    timeout: TIMEOUT
  },
  taskTemplate: {
    id: 'geodair-measurements/<%= taskId %>',
    type: 'http-stream'
  },
  tasks: [],
  hooks: {
    tasks: {
      after: {
        downloadExport: {
          hook: 'apply',
          function: async (item) => {
            const csv = await downloadExport(await text(item.stream), API_KEY)
            item.stream = Readable.from([csv])
          }
        },
        readCSV: {
          delimiter: ';',
          header: true,
          skipEmptyLines: true,
          dynamicTyping: false
        },
        apply: {
          function: (item) => {
            item.data = aggregateMeasurements(item.data, pollutants, geodairCode)
            delete item.stream
          }
        },
        log: (logger, item) => {
          logger.info(`Family ${FAMILY}: ${item.data.length} measurements found.`)
        },
        updateMongoCollection: {
          collection: MEASUREMENTS_COLLECTION,
          match: { predicate: item => item.data.length > 0 },
          filter: {
            'properties.measurementId': '<%= properties.measurementId %>'
          },
          excludedProperties: ['properties.measurementId'],
          upsert: true,
          dotify: true,
          chunkSize: 256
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
          FAMILY,
          STATISTIC,
          POLLUTANTS,
          LOOKBACK_PERIOD,
          TTL,
          TIMEOUT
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
          clientPath: 'taskTemplate.client'
        },
        createMongoCollection: {
          clientPath: 'taskTemplate.client',
          collection: MEASUREMENTS_COLLECTION,
          indices: [
            [{ 'properties.measurementId': 1 }, { unique: true }],
            {
              'properties.stationCode': 1,
              'properties.statistic': 1,
              time: -1
            },
            [{ time: 1 }, { expireAfterSeconds: TTL }],
            { geometry: '2dsphere' }
          ]
        }
      },
      after: {
        disconnectMongo: {
          clientPath: 'taskTemplate.client'
        },
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        },
        removeStores: ['memory']
      },
      error: {
        disconnectMongo: {
          clientPath: 'taskTemplate.client'
        },
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        },
        removeStores: ['memory']
      }
    }
  }
}
