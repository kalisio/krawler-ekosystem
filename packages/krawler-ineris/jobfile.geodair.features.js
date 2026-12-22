import winston from 'winston'
import { date } from '@kalisio/common-time'
import path from 'node:path'
import { mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const DB_URL = process.env.DB_URL || 'mongodb://127.0.0.1:27017/geodair'
const OUTPUT_DIR = process.env.OUTPUT_DIR || './data'
const LOOKBACK_PERIOD = process.env.LOOKBACK_PERIOD || 'PT6H'
const STATISTIC = process.env.STATISTIC || 'a1'
const MEASUREMENTS_COLLECTION = 'geodair-measurements'

const STATISTICS = {
  a1: 'hourly-mean'
}

const statistic = STATISTICS[STATISTIC]
if (!statistic) throw new Error(`Unsupported statistic: ${STATISTIC}`)

const PARAMETERS = {
  '01': 'so2',
  '03': 'no2',
  '04': 'co',
  '08': 'o3',
  24: 'pm10',
  39: 'pm25'
}

const POLLUTANTS = process.env.POLLUTANTS || Object.keys(PARAMETERS).join(',')

const pollutants = [...new Set(POLLUTANTS.split(',').map(code => code.trim()).filter(Boolean).map(code => {
  if (!Object.hasOwn(PARAMETERS, code)) throw new Error(`Unsupported pollutant: ${code}`)
  return PARAMETERS[code]
}))]

const OVERSEAS = {
  FR01: 'guadeloupe',
  FR02: 'martinique',
  FR03: 'guyane',
  FR04: 'reunion',
  FR06: 'mayotte'
}

const METROPOLE = new Set([
  'FR11', 'FR24', 'FR27', 'FR28', 'FR32', 'FR44',
  'FR52', 'FR53', 'FR75', 'FR76', 'FR84', 'FR93', 'FR94'
])

const TERRITORIES = ['metropole', ...Object.values(OVERSEAS)]

function getTerritory (zasCode) {
  const region = zasCode?.slice(0, 4)
  if (METROPOLE.has(region)) return 'metropole'
  if (Object.hasOwn(OVERSEAS, region)) return OVERSEAS[region]
  throw new Error(`Unsupported or missing ZAS code: ${zasCode}`)
}

const endTime = date.startOf(new Date(), 'hour')
const startTime = date.subtractDuration(endTime, LOOKBACK_PERIOD)

function getKey (territory, pollutant, time) {
  return path.join(
    territory,
    'measurements',
    statistic,
    pollutant,
    `${time}.geojson`
  )
}

async function writeGeoJson (key, features) {
  const file = path.join(OUTPUT_DIR, key)
  await mkdir(path.dirname(file), { recursive: true })

  const temporary = `${file}.${randomUUID()}.tmp`

  try {
    await writeFile(temporary, JSON.stringify({
      type: 'FeatureCollection',
      features
    }))
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

export default {
  id: 'geodair-export',
  store: 'memory',
  options: {
    workersLimit: 1,
    faultTolerant: false
  },
  taskTemplate: {
    id: 'geodair-export/<%= taskId %>',
    type: 'mongo'
  },
  tasks: [{
    taskId: STATISTIC,
    options: {
      collection: MEASUREMENTS_COLLECTION,
      query: {
        'properties.statistic': STATISTIC,
        time: {
          $gte: startTime,
          $lte: endTime
        }
      },
      project: { _id: 0 }
    }
  }],
  hooks: {
    tasks: {
      after: {
        readJson: {},
        apply: {
          function: async (item) => {
            const times = new Set()
            const groups = new Map()

            for (const measurement of item.data) {
              const { geometry, properties } = measurement
              const territory = getTerritory(properties.zasCode)
              const time = date.parse(measurement.time).toISOString()

              times.add(time)

              for (const pollutant of pollutants) {
                if (!Object.hasOwn(properties, pollutant)) continue

                const key = getKey(territory, pollutant, time)

                if (!groups.has(key)) groups.set(key, [])

                groups.get(key).push({
                  type: 'Feature',
                  geometry,
                  properties: {
                    measurementId: properties.measurementId,
                    stationCode: properties.stationCode,
                    name: properties.name,
                    statistic,
                    [pollutant]: properties[pollutant]
                  },
                  time
                })
              }
            }

            // Publish all requested layers for the timestamps present in MongoDB
            let count = 0

            for (const time of times) {
              for (const territory of TERRITORIES) {
                for (const pollutant of pollutants) {
                  const key = getKey(territory, pollutant, time)
                  await writeGeoJson(key, groups.get(key) || [])
                  count++
                }
              }
            }

            item.fileCount = count
            delete item.stream
          }
        },
        log: (logger, item) => {
          logger.info(`${item.fileCount} GeoJSON files generated.`)
        },
        clearData: {}
      }
    },
    jobs: {
      before: {
        printEnv: {
          OUTPUT_DIR,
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
        }
      },
      after: {
        disconnectMongo: {
          clientPath: 'taskTemplate.options.client'
        },
        removeLogger: {
          loggerPath: 'taskTemplate.logger'
        },
        removeStores: ['memory']
      },
      error: {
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
