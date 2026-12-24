---
title: Geod’air stations
---

# Geod’air stations

`jobfile.geodair-stations.js` updates the MongoDB catalogue of French air quality monitoring stations. The [measurement import](./measurements.md) runs independently.

## Inputs

For metropolitan and overseas France, each run requests the [Geod’air station export](https://www.geodair.fr/api-ext/station/export) as semicolon-separated UTF-8 CSV. The job applies no date or status filter. Each station needs a nonempty code, valid longitude and latitude, and a numeric altitude when supplied.

## Outputs

The job inserts or updates one GeoJSON point per `properties.stationCode` in `geodair-stations`. Coordinates use longitude, latitude order. The collection has a unique station code index and a geospatial index. Records absent from a later export remain in MongoDB without automatic expiry.

The `properties` object includes the station code, `altitude` (a number or `null`), and the following fields when supplied.

- `name`, `alias`, `description`, `type`, `status`, `environment` and `mobility` describe the site.
- `organization` and `organizationCode` identify the operator.
- `city` and `cityCode` identify the municipality.

## Configuration

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `API_KEY` | `string` | Yes | — | Geod’air API key for the station export. |
| `DB_URL` | `string` | No | `mongodb://127.0.0.1:27017/geodair` | MongoDB connection URI including the database. |

## Constraints

The station export requires Geod’air API access. The MongoDB account needs permission to write stations and create indexes.
