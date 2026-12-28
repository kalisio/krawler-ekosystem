import { createRasterJob } from './src/prevair/raster-job.js'
import { getForecastTasks } from './src/prevair/forecast.js'

export default createRasterJob('prevair-forecasts', 'forecast', getForecastTasks)
