import winston from 'winston'

const API_KEY = process.env.API_KEY
const DB_URL = process.env.DB_URL || 'mongodb://127.0.0.1:27017/geodair'
const API_BASE_URL = 'https://www.geodair.fr/api-ext'

export default {
  id: 'geodair-stations',
  store: 'memory',
  options: {
    workersLimit: 1,
    faultTolerant: false
  },
  tasks: [{
    id: 'stations',
    type: 'http',
    options: {
      url: `${API_BASE_URL}/station/export`,
      headers: {
        apikey: API_KEY,
        accept: 'text/csv; charset=UTF-8'
      }
    }
  }],
  hooks: {
    tasks: {
      after: {
        readCSV: {
          delimiter: ';',
          header: true,
          skipEmptyLines: true,
          dynamicTyping: false
        },
        apply: {
          perItem: false,
          function: (item) => {
            item.data = item.data.map(row => ({
              type: 'Feature',
              geometry: {
                type: 'Point',
                coordinates: [
                  Number(row.Longitude),
                  Number(row.Latitude)
                ]
              },
              properties: {
                stationCode: row.Code,
                name: row.Nom,
                alias: row.Alias,
                description: row.Description,
                type: row['Type de site'],
                status: row.Etat,
                environment: row.Implantation,
                mobility: row.Mobilité,
                altitude: Number(row.Altitude),
                organization: row.Organisme,
                organizationCode: row['Code organisme'],
                city: row.Commune,
                cityCode: row['Code commune']
              }
            }))
          }
        },
        log: (logger, item) => { logger.info(`Found ${item.data.length} stations`) },
        updateMongoCollection: {
          collection: 'geodair-stations',
          filter: {
            'properties.stationCode': '<%= properties.stationCode %>'
          },
          excludedProperties: ['properties.stationCode'],
          upsert: true,
          chunkSize: 256
        },
        clearData: {}
      }
    },
    jobs: {
      before: {
        createStores: { id: 'memory' },
        connectMongo: {
          url: DB_URL,
          clientPath: 'taskTemplate.client'
        },
        createLogger: {
          loggerPath: 'taskTemplate.logger',
          Console: {
            format: winston.format.printf(log => winston.format.colorize().colorize(log.level, `${log.level}: ${log.message}`)),
            level: 'verbose'
          }
        },
        createMongoCollection: {
          clientPath: 'taskTemplate.client',
          collection: 'geodair-stations',
          indices: [
            [{ 'properties.stationCode': 1 }, { unique: true }],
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
