---
title: Geod’air measurements
---

# Geod’air measurements

`jobfile.geodair.measurements.js` imports one pollutant family and one statistic per run into MongoDB for [PREV’AIR measurements](../Prevair/measurements.md).

The import does not require the [station catalogue](./stations.md).

## Inputs

The [Geod’air statistical export](https://www.geodair.fr/api-ext/statistique/export) supplies semicolon-separated CSV for mainland and overseas France. Each run requests a window ending at the start of the current hour and extending back by `LOOKBACK_PERIOD`.

The job interprets `Date de fin` in UTC for mainland France and in local time for the five [overseas territories](../Prevair/measurements.md#outputs), following the [export convention](https://www.geodair.fr/themes/custom/geodair_gp_theme/images/Geodair_Description_exports.pdf). If the ZAS region is missing or unknown, the import assumes UTC. The PREV’AIR export rejects those records.

## Outputs

The job inserts or updates GeoJSON features in `geodair-measurements`. Each feature contains a longitude/latitude point, a top-level MongoDB date `time` for the interval end and a `properties` object.

- `measurementId` uniquely identifies `<stationCode>-<statistic code>-<ISO UTC end time>`.
- `stationCode`, `name` and `zasCode` describe the site. `statistic` stores the Geod’air code.
- Selected pollutant fields contain concentrations in µg/m³ except for `co` in mg/m³. The job stores `null` if the reading is empty or its validity score is missing, nonnumeric or less than `1`. If a pollutant occurs twice for the same key, the last reading wins.

Subsequent imports update only the fields supplied for each measurement. A new `null` replaces a previous reading. Omitted pollutants retain their stored values.

MongoDB expires records relative to `time` using the collection’s TTL index. Allow enough retention for late readings and downstream exports.

## Configuration

Invalid or nonpositive `TTL` and `TIMEOUT` values fall back to their defaults.

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `API_KEY` | `string` | Yes | — | Geod’air API key for export and download. |
| `DB_URL` | `string` | No | `mongodb://127.0.0.1:27017/geodair` | MongoDB connection URI including the database. |
| `FAMILY` | `string` | No | `2000` | One Geod’air pollutant family code. Only readings in this family are available for selection. |
| `STATISTIC` | `string` | No | `hourly-mean` | One [measurement statistic](#measurement-statistics). |
| `POLLUTANTS` | `string` | No | All six codes | Comma-separated [pollutant codes](#measurement-statistics). |
| `LOOKBACK_PERIOD` | `string` | No | `PT6H` hourly, `P2D` daily | ISO 8601 duration ending at the hour boundary. |
| `TTL` | `integer` | No | `604800` | Positive retention period in seconds for the time index. |
| `TIMEOUT` | `integer` | No | `3600000` | Positive task timeout in milliseconds. |

### Measurement statistics

Both measurement jobs accept one `STATISTIC` per run.

| Statistic | Geod’air code | Interval | Pollutants |
| --- | --- | --- | --- |
| `hourly-mean` | `a1` | Hourly | All |
| `daily-mean` | `a2` | Daily | All |
| `daily-max` | `a10` | Daily | All |
| `rolling-mean-8h` | `a3` | Hourly | CO and O₃ |
| `daily-max-8h` | `a4` | Daily | CO and O₃ |

Set `POLLUTANTS` to a comma-separated list of Geod’air codes. Use `01` for `so2`, `03` for `no2`, `04` for `co`, `08` for `o3`, `24` for `pm10` and `39` for `pm25`. The jobs ignore empty entries and duplicates. Unknown codes fail. Each job drops incompatible pollutants and rejects an empty selection.

## Constraints

The API key must allow both statistical exports and downloads. The MongoDB account needs permission to write measurements and create indexes.

The package image runs the import at startup and then daily by default. This schedule leaves gaps with the six-hour lookback for hourly measurements. For continuous hourly coverage, schedule the import hourly and keep `LOOKBACK_PERIOD` long enough to include late readings.
