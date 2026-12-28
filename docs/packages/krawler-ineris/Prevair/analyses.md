---
title: PREV’AIR analyses
description: Convert metropolitan France CHIMERE analyses to Cloud Optimized GeoTIFFs
---

# PREV’AIR analyses

`jobfile.prevair-analyses.js` downloads daily air quality analyses for metropolitan France. It requires GDAL with NetCDF and COG support.

## Inputs

[PREV’AIR](https://www.data.gouv.fr/datasets/prevair-analyses-de-la-qualite-de-lair-pour-la-france-air-quality-analysis-for-france) combines model results and observations for the preceding day (J−1). The job reads resources named `PREVAIR.analyse.<YYYYMMDD>.<statistic>J.<pollutant>.public.nc`. It accepts daily means (`MOY`) and daily hourly maxima (`MAX`) for NO2, O3, PM10 and PM25.

The filename gives the validity date. The job uses the following calendar day as the nominal production date under the J−1 convention. A delayed upload or a later rerun keeps the same dates.

## Outputs

`metropole/analyses/chimere/<statistic>/<pollutant>/<productionDate>/<validity>.tif`

For example, `PREVAIR.analyse.20261227.MAXJ.NO2.public.nc` produces `metropole/analyses/chimere/daily-max/no2/2026-12-28/2026-12-27.tif`.

The job uses the [forecast conversion and validation](./forecasts.md#outputs) to preserve grid georeferencing, units and NoData in Float32 COGs with DEFLATE compression.

## Configuration

| Name | Default | Description |
| --- | --- | --- |
| `STATISTICS` | `daily-mean,daily-max` | One or both statistics, separated by a comma. |
| `PRODUCTION_DATE` | Latest matching production | Production day in `YYYY-MM-DD` or `YYYYMMDD` format. |

The job processes available combinations for one production and fails if none match. See [PREV’AIR storage](./measurements.md#prev-air-storage) for `PATH_DATA` and optional S3 publication, including `S3_ACL` (default `private`).
