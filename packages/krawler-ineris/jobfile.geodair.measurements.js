import _ from 'lodash'
import winston from 'winston'
import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { date } from '@kalisio/common-time'
import { request } from '@kalisio/common-core/operators/request'

const API_KEY = process.env.API_KEY
const FAMILY = process.env.FAMILY || '2000'
const STATISTIC = process.env.STATISTIC || 'a1'
const LOOKBACK_PERIOD = process.env.LOOKBACK_PERIOD || 'PT6H'
const TTL = +process.env.TTL || (7 * 24 * 60 * 60)
const TIMEOUT = parseInt(process.env.TIMEOUT, 10) || (60 * 60 * 1000)
const DB_URL = process.env.DB_URL || 'mongodb://127.0.0.1:27017/geodair'
const MEASUREMENTS_COLLECTION = 'geodair-measurements'
const BASE_URL = 'https://www.geodair.fr/api-ext'

const PARAMETERS = {
  '01': 'so2',
  '03': 'no2',
  '04': 'co',
  '08': 'o3',
  24: 'pm10',
  39: 'pm25'
}

const POLLUTANTS = process.env.POLLUTANTS || Object.keys(PARAMETERS).join(',')

const parameters = new Set(POLLUTANTS.split(',').map(code => code.trim()).filter(Boolean).map(code => {
  if (!Object.hasOwn(PARAMETERS, code)) throw new Error(`Unsupported pollutant: ${code}`)
  return PARAMETERS[code]
}))

const TIMEZONES = {
  FR01: 'America/Guadeloupe',
  FR02: 'America/Martinique',
  FR03: 'America/Cayenne',
  FR04: 'Indian/Reunion',
  FR06: 'Indian/Mayotte'
}

const endTime = date.startOf(new Date(), 'hour')
const startTime = date.subtractDuration(endTime, LOOKBACK_PERIOD)

const query = new URLSearchParams({
  date_debut: date.format(startTime, 'DD/MM/YYYY HH:mm'),
  date_fin: date.format(endTime, 'DD/MM/YYYY HH:mm'),
  type_donnee: STATISTIC,
  famille_polluant: FAMILY
})

export default {
  id: 'geodair-measurements',
  store: 'memory',
  options: {
    workersLimit: 1,
    faultTolerant: true,
    timeout: TIMEOUT
  },
  taskTemplate: {
    id: 'geodair-measurements/<%= taskId %>',
    type: 'http-stream'
  },
  tasks: [{
    taskId: FAMILY,
    options: {
      url: `${BASE_URL}/statistique/export?${query}`,
      headers: { apikey: API_KEY }
    }
  }],
  hooks: {
    tasks: {
      after: {
        downloadExport: {
          hook: 'apply',
          function: async (item) => {
            const exportId = (await text(item.stream)).trim()

            if (!/^[\w.-]+$/.test(exportId)) {
              throw new Error('Invalid GEODAIR export identifier')
            }

            const url = `${BASE_URL}/download?id=${encodeURIComponent(exportId)}`
            const response = await request(url, {
              headers: { apikey: API_KEY },
              timeout: 30000,
              retries: 2,
              retryDelay: 2000,
              shouldRetry: ({ error, response }) => {
                if (error) return true
                return [404, 408, 500, 502, 503, 504].includes(response?.status)
              }
            }).fetch()

            const csv = (await response.text()).replace(/^\uFEFF/, '')

            if (!response.ok) {
              throw new Error(`GEODAIR HTTP ${response.status}: ${csv.slice(0, 200)}`)
            }

            if (!/^"?Date de début"?;"?Date de fin"?;/.test(csv)) {
              throw new Error(`Unexpected GEODAIR response: ${csv.slice(0, 200)}`)
            }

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
            // Aggregate pollutant values by station and time
            const measurements = new Map()

            for (const row of item.data || []) {
              const parameter = (row.Polluant || '')
                .normalize('NFKC')
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '')

              if (!parameters.has(parameter)) continue

              const stationCode = row['code site']
              const zasCode = row['code zas']
              const region = (zasCode || '').slice(0, 4)

              if (!stationCode) {
                throw new Error('Invalid station code')
              }

              const time = date.parse(row['Date de fin'], {
                format: 'YYYY-MM-DD HH:mm:ss',
                timezone: TIMEZONES[region] || 'UTC'
              })

              let value = null
              if (Number(row['validité']) >= 1 && row.valeur !== '') {
                value = Number(row.valeur)
                if (!Number.isFinite(value)) {
                  throw new Error('Invalid measurement value')
                }
              }

              const measurementId = `${stationCode}-${STATISTIC}-${time.toISOString()}`

              if (!measurements.has(measurementId)) {
                measurements.set(measurementId, {
                  type: 'Feature',
                  geometry: {
                    type: 'Point',
                    coordinates: [
                      Number(row.Longitude),
                      Number(row.Latitude)
                    ]
                  },
                  properties: {
                    measurementId,
                    name: row['nom site'],
                    stationCode,
                    zasCode,
                    statistic: STATISTIC
                  },
                  time
                })
              }

              measurements.get(measurementId).properties[parameter] = value
            }

            item.data = Array.from(measurements.values())
            delete item.stream
          }
        },
        log: (logger, item) => {
          logger.info(`Family ${FAMILY}: ${_.size(item.data)} measurements found.`)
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
