import { mergeConfig } from 'vitest/config'
import { baseConfig } from '../../vitest.base-config.js'

export default mergeConfig(baseConfig, {
  root: import.meta.dirname,
  test: {
    name: 'krawler-ineris',
    fsModuleCachePath: 'node_modules/.vitest-cache'
  }
})
