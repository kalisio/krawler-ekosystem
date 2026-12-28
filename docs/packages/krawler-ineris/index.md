---
title: krawler-ineris
description: Geod’air observations and PREV’AIR air quality maps
---

# krawler-ineris

Krawler jobs for observed and forecast air pollutant concentrations in France.

## Overview

[Geod’air](https://www.geodair.fr/) provides monitoring station metadata and air quality
observations for metropolitan and overseas France.

[PREV’AIR](https://www.prevair.org/) provides air quality maps based on station observations
and atmospheric model forecasts.

::: info

[PREV’AIR forecasts](https://www.data.gouv.fr/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france)
are published by [Ineris](https://www.data.gouv.fr/users/prevair-prevair)
on the French open data portal.

:::

## Jobs

### Geod’air

- [Monitoring stations](./Geodair/stations.md)
- [Pollutant measurements](./Geodair/measurements.md)

### PREV’AIR

- [Station measurements](./Prevair/measurements.md)
- [Air quality forecasts](./Prevair/forecasts.md)
- [Air quality analyses](./Prevair/analyses.md)

## Usage

Run these commands from `packages/krawler-ineris` with Node.js 24 or later. See the [Krawler guide](../krawler/guides/installing.md) for installation and deployment.

### Geod’air

Both examples use a local MongoDB instance. Replace the placeholder with your Geod’air API key.

#### Monitoring stations

Update the [station catalogue](./Geodair/stations.md#configuration) in MongoDB.

```bash
API_KEY='<your-geodair-api-key>' pnpm exec krawler jobfile.geodair-stations.js
```

#### Pollutant measurements

Import [hourly pollutant concentrations](./Geodair/measurements.md#configuration) from the last six hours into MongoDB.

```bash
API_KEY='<your-geodair-api-key>' pnpm exec krawler jobfile.geodair-measurements.js
```

### PREV’AIR

#### Station measurements

Export the hourly measurements imported above as [GeoJSON files](./Prevair/measurements.md#configuration) by territory and pollutant.

```bash
pnpm exec krawler jobfile.prevair-measurements.js
```

#### Air quality forecasts

Convert the latest available [daily mean and maximum forecasts](./Prevair/forecasts.md#configuration) into Cloud Optimized GeoTIFFs using GDAL.

```bash
pnpm exec krawler jobfile.prevair-forecasts.js
```

#### Air quality analyses

Convert the latest [daily analyses](./Prevair/analyses.md#configuration) for the preceding day into Cloud Optimized GeoTIFFs.

```bash
pnpm exec krawler jobfile.prevair-analyses.js
```
