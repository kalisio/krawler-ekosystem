import { createRasterJob } from './src/prevair/raster-job.js'
import { getAnalysisTasks } from './src/prevair/analysis.js'

export default createRasterJob('prevair-analyses', 'analysis', getAnalysisTasks)
