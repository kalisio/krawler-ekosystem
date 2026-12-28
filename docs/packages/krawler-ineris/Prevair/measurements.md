---
title: PREV’AIR measurements
description: Export Geod’air station observations as GeoJSON by territory and pollutant
---

# PREV’AIR measurements

`jobfile.prevair-measurements.js` exports one observation statistic per run. Use the lookback window to refresh recent maps when station readings arrive late.

## Inputs

The job reads MongoDB collection `geodair-measurements` populated by the [Geod’air import](../Geodair/measurements.md) from [Geod’air exports](https://www.geodair.fr/themes/custom/geodair_gp_theme/images/Geodair_Description_exports.pdf). Each run selects the Geod’air statistic code and all interval end times from the start of the current hour minus `LOOKBACK_PERIOD` through the start of the current hour, inclusive.

Each record needs a valid `time`, a geographic point and station properties. The first four characters of `properties.zasCode` determine the territory. An unknown region, missing station code or measurement identifier, invalid coordinates or a selected reading other than a number or `null` fails the export.

## Outputs

For each distinct end time in the results, the job writes a GeoJSON `FeatureCollection` for every selected compatible pollutant in each of `metropole`, `guadeloupe`, `martinique`, `guyane`, `reunion` and `mayotte`.

`<territory>/measurements/<statistic>/<pollutant>/<end-UTC>.geojson`

Each feature has a `Point` geometry in longitude, latitude order and a top-level UTC `time`. Its `properties` contain `measurementId`, `stationCode`, optional `name`, the statistic name and one pollutant field. Values retain their source units (mg/m³ for CO, µg/m³ for the others).

A station with an explicit `null` reading appears in the file. A missing pollutant field excludes that station from that layer. A layer with no readings still contains an empty collection. A query with no timestamps produces no files.

For example, the PM₂.₅ file for Martinique at the end of an hourly interval is `martinique/measurements/hourly-mean/pm25/2026-01-01T14:00:00.000Z.geojson`.

## Configuration

Use the database and statistic populated by the [Geod’air import](../Geodair/measurements.md#configuration). You can export all imported pollutants or select a subset with `POLLUTANTS`.

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `DB_URL` | `string` | No | `mongodb://127.0.0.1:27017/geodair` | MongoDB connection URI including the database. |
| `STATISTIC` | `string` | No | `hourly-mean` | One [measurement statistic](../Geodair/measurements.md#measurement-statistics). |
| `POLLUTANTS` | `string` | No | All six codes | Comma-separated [pollutant codes](../Geodair/measurements.md#measurement-statistics). |
| `LOOKBACK_PERIOD` | `string` | No | `PT6H` hourly, `P2D` daily | ISO 8601 duration to look back from the hour boundary. |

### PREV’AIR storage {#prev-air-storage}

This job and the [forecast job](./forecasts.md) write local files and replace matching paths on subsequent runs. They apply no automatic expiry. To publish to S3, supply all five required S3 variables. An incomplete configuration or invalid bucket name, prefix or object ACL triggers a warning and leaves the files local.

After a successful run, the job copies only the final files from that run, preserving their relative paths under the optional prefix. It leaves other objects and bucket ACLs unchanged.

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `PATH_DATA` | `string` | No | `./output/data` | Output root relative to the working directory, or an absolute path. |
| `S3_ENDPOINT` | `string` | For S3 | — | S3 service endpoint. |
| `S3_REGION` | `string` | For S3 | — | Bucket region. |
| `S3_ACCESS_KEY_ID` | `string` | For S3 | — | Access key identifier. |
| `S3_SECRET_ACCESS_KEY` | `string` | For S3 | — | Secret access key. |
| `S3_BUCKET` | `string` | For S3 | — | Existing bucket. Start with a letter or digit and use only ASCII letters, digits, dots, underscores and hyphens. |
| `S3_BUCKET_PATH` | `string` | No | Bucket root | Relative object prefix without traversal or line breaks. |
| `S3_ACL` | `string` | No | `private` | Object ACL passed to rclone with `--s3-acl`. Use `private` or `public-read`. |

## Constraints

The job needs read access to `geodair-measurements`. For hourly updates, schedule both jobs hourly and allow the import to finish before the export. A lookback window longer than the collection’s retention period cannot recover expired readings.

S3 publication requires `rclone`, which the package image includes.
