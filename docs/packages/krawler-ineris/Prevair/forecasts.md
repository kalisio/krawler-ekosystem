---
title: PREV’AIR forecasts
description: Convert metropolitan France CHIMERE forecasts to Cloud Optimized GeoTIFFs
---

# PREV’AIR forecasts

`jobfile.prevair-forecasts.js` converts daily pollutant concentration forecasts for metropolitan France into Cloud Optimized GeoTIFFs (COGs). Each run covers one production date and requires no MongoDB connection.

## Inputs

[PREV’AIR](https://www.data.gouv.fr/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france) publishes forecasts daily at 09:00 local time in metropolitan France, with forecasts up to five days ahead.

The [PREV’AIR catalogue on data.gouv.fr](https://www.data.gouv.fr/api/1/datasets/67f79b112ceb5b1df4c25a8b/) lists single-band NetCDF resources. The job accepts HTTPS downloads on `data.gouv.fr`, `www.data.gouv.fr` and `static.data.gouv.fr` with resource titles matching `PREVAIR.prevision.<YYYYMMDD>.<statistic>J<n>.<pollutant>.public.nc`.

- `MOY` denotes the daily mean and `MAX` the daily maximum.
- `J0` is the production day. `Jn` is the validity date, `n` calendar days later. Available horizons depend on the catalogue.
- Supported pollutants are `NO2`, `O3`, `PM10` and `PM25`.

The job selects the latest production with at least one matching resource unless you specify a date. It accepts partial coverage and keeps the first matching resource for each output path. It fails if no production matches or the requested date is unavailable.

## Outputs

Each raster stores concentrations in µg/m³ under the following relative path.

`metropole/forecasts/chimere/<statistic>/<pollutant>/<production>/<validity>.tif`

The path uses `daily-mean` or `daily-max`, a lowercase pollutant identifier and two dates in `YYYY-MM-DD` format. For example, `PREVAIR.prevision.20260130.MAXJ3.O3.public.nc` maps to `metropole/forecasts/chimere/daily-max/o3/2026-01-30/2026-02-02.tif`.

The single-band Float32 COG uses DEFLATE compression with a floating-point predictor and 256 × 256 tiles. It preserves the native grid, georeferencing, units and NoData value. If the coordinate reference system is missing, the job assigns `EPSG:4326` only for an unrotated grid with explicit longitude and latitude units and valid geographic bounds. Ambiguous georeferencing or unsupported concentration units fail the conversion.

## Configuration

To select only daily maxima from the latest matching production, set `STATISTICS` to `daily-max` and leave `PRODUCTION_DATE` unset.

See [PREV’AIR storage](./measurements.md#prev-air-storage) for `PATH_DATA`, file replacement, retention and optional S3 publication. Forecast uploads use `S3_ACL=private` by default. Set `S3_ACL=public-read` to allow public reads.

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `STATISTICS` | `string` | No | `daily-mean,daily-max` | Comma-separated list of one or both daily statistics. Empty entries and unsupported names fail. |
| `PRODUCTION_DATE` | `string` | No | Latest matching production | Production day in `YYYY-MM-DD` or `YYYYMMDD` format. |

## Constraints

The job requires `gdalinfo` and `gdal_translate` with netCDF, GTiff and COG support. The package image includes GDAL.

Allow space under `PATH_DATA` for the downloaded NetCDF files and the output rasters. S3 publication also requires `rclone`, which the package image includes.
