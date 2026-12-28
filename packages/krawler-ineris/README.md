# krawler-ineris

_Krawler jobs for GEOD’AIR observations and PREV’AIR forecasts and analyses_

## Running the jobs

Run `krawler <jobfile>` from this package using Node.js 24. In Docker, set
`JOBFILE` to the filename and `CRON` to the schedule. The image defaults to
`jobfile.geodair-measurements.js` at midnight with an initial run on startup.
For continuous hourly coverage, schedule the measurement jobs hourly.

| Jobfile | Inputs and output |
| --- | --- |
| `jobfile.geodair-stations.js` | Uses `API_KEY` to populate `geodair-stations`. |
| `jobfile.geodair-measurements.js` | Uses `API_KEY` and one `FAMILY` (default `2000`) to populate `geodair-measurements`. |
| `jobfile.prevair-measurements.js` | Reads `geodair-measurements` and `geodair-stations` from `DB_URL` and writes GeoJSON. |
| `jobfile.prevair-forecasts.js` | Downloads NetCDF resources from data.gouv.fr and uses GDAL with netCDF and COG support. |
| `jobfile.prevair-analyses.js` | Converts PREV’AIR daily analyses from NetCDF to COGs with GDAL. |

The MongoDB jobs use `DB_URL` (default `mongodb://127.0.0.1:27017/geodair`).
Both measurement jobs accept one `STATISTIC` (default `hourly-mean`).
`POLLUTANTS` is a comma-separated list of GEOD’AIR codes. The jobs keep
compatible pollutants and reject an empty selection. `LOOKBACK_PERIOD`
defaults to `PT6H` for hourly data and `P2D` for daily data.

| Statistic | GEOD’AIR | PREV’AIR | Frequency | Pollutants |
| --- | --- | --- | --- | --- |
| hourly-mean | a1 | | PT1H | All |
| daily-mean | a2 | MOY | P1D | All |
| daily-max | a10 | MAX | P1D | All |
| rolling-mean-8h | a3 | | PT1H | CO and O3 |
| daily-max-8h | a4 | | P1D | CO and O3 |

Published measurements include the station's `environment` and `organization`
when `geodair-stations` provides them. Run the stations job first.
Only non-empty files are written. Daily statistics skip the current day, which is still incomplete.
Measurements also include the GEOD’AIR `influence` (Fond, Trafic or Industrielle) of the station for the pollutant.

MongoDB keys retain the GEOD’AIR code and the CSV end instant, including
for daily statistics. The [GEOD’AIR export convention](https://www.geodair.fr/themes/custom/geodair_gp_theme/images/Geodair_Description_exports.pdf)
uses UTC for mainland France and local time for the overseas departments.
GeoJSON timestamps are UTC instants.

The forecast and analysis jobs accept `STATISTICS=daily-mean,daily-max` and an optional
`PRODUCTION_DATE` in YYYY-MM-DD or YYYYMMDD format. Each selects the latest
matching production by default. For forecasts, J0 is the production day and J3 is three
calendar days later.
For analyses, the filename gives the validity day (J−1). The nominal production
date is the following calendar day, independent of when the job runs.
Both jobs’ COGs use Float32 with DEFLATE and the floating-point predictor.
The native grid, georeferencing, concentration units and NoData are preserved.

## Files and optional publication

All PREV’AIR jobs write under `PATH_DATA` (default `./output/data`).

- `<territory>/measurements/<statistic>/<pollutant>/<end-UTC>.geojson`
- `metropole/forecasts/chimere/<statistic>/<pollutant>/<production>/<validity>.tif`
- `metropole/analyses/chimere/<statistic>/<pollutant>/<production>/<validity>.tif`

For S3 publication, install rclone and set `S3_ENDPOINT`, `S3_REGION`,
`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and `S3_BUCKET`.
`S3_BUCKET_PATH` optionally prefixes the relative paths. The bucket must
already exist. All PREV’AIR jobs pass `S3_ACL` to rclone via `--s3-acl` for uploaded objects.
It defaults to `private`. Set it to `public-read` to allow public reads.
An invalid ACL or incomplete configuration triggers a warning and keeps files local.
Each successful run uses `rclone copy` with a manifest limited to its final
GeoJSON or COG files. Remote files are never deleted and bucket ACLs are unchanged.

Run `pnpm test` and `pnpm lint` locally. The offline GDAL integration test
requires `gdal_create`, `gdal_translate` and `gdalinfo`.

## License

Licensed under the [MIT license](LICENSE.md).

Copyright (c) 2026-present [KALISIO](https://github.com/kalisio)

[<img src="https://kalisio.github.io/kalisioscope/kalisio/kalisio-logo-light.svg" alt="KALISIO" height="96">](https://github.com/kalisio)
