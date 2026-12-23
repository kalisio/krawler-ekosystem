import { is } from '@kalisio/common-core/predicates'

export const territories = [
  { id: 'europe', prevairCode: 'EURO' },
  {
    id: 'metropole',
    prevairCode: 'FRAM',
    forecastModel: 'chimere',
    geodairRegions: [
      'FR11', 'FR24', 'FR27', 'FR28', 'FR32', 'FR44',
      'FR52', 'FR53', 'FR75', 'FR76', 'FR84', 'FR93', 'FR94'
    ],
    timezone: 'UTC'
  },
  { id: 'caraibes', prevairCode: 'DROMATLW' },
  { id: 'guadeloupe', prevairCode: 'GUADE', geodairRegions: ['FR01'], timezone: 'America/Guadeloupe' },
  { id: 'martinique', prevairCode: 'MARTI', geodairRegions: ['FR02'], timezone: 'America/Martinique' },
  { id: 'guyane', prevairCode: 'GUYAN', geodairRegions: ['FR03'], timezone: 'America/Cayenne' },
  { id: 'reunion', prevairCode: 'REUNIO', geodairRegions: ['FR04'], timezone: 'Indian/Reunion' },
  { id: 'ocean-indien', prevairCode: 'DROMINDW' },
  { id: 'mayotte', prevairCode: 'MAYOTT', geodairRegions: ['FR06'], timezone: 'Indian/Mayotte' }
]

export const geodairTerritories = territories.filter(territory => territory.geodairRegions?.length)

const byRegion = new Map()
for (const territory of geodairTerritories) {
  for (const region of territory.geodairRegions) byRegion.set(region, territory)
}

export function getGeodairTerritory (zasCode) {
  if (!is.nonEmptyString(zasCode)) return undefined
  return byRegion.get(zasCode.trim().slice(0, 4))
}
