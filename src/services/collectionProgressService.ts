import type { CatalogSetSummary } from '../interfaces/card'
import type { UserCollectionItem } from '../interfaces/collection'

export interface CollectionSetProgress {
  source: CatalogSetSummary['source']
  language: string
  setName: string
  totalCards: number
  ownedCards: number
  missingCards: number
  percentage: number
}

interface ProgressAccumulator {
  source: CatalogSetSummary['source']
  language: string
  setName: string
  totalCards: number
  ownedKeys: Set<string>
}

function progressKey(source: string, language: string, setName: string) {
  return `${source}:${language}:${setName}`
}

export function buildCollectionSetProgress(
  catalogSets: CatalogSetSummary[],
  collection: UserCollectionItem[],
): CollectionSetProgress[] {
  const groups = new Map<string, ProgressAccumulator>()
  for (const set of catalogSets) {
    const key = progressKey(set.source, set.language, set.setName)
    const group = groups.get(key)
    if (group) group.totalCards += set.totalCards
    else groups.set(key, {
      source: set.source,
      language: set.language,
      setName: set.setName,
      totalCards: set.totalCards,
      ownedKeys: new Set(),
    })
  }

  for (const item of collection) {
    if (!item.setName) continue
    const group = groups.get(progressKey(item.source, item.language ?? 'en', item.setName))
    group?.ownedKeys.add(item.key)
  }

  return [...groups.values()]
    .map((group) => {
      const ownedCards = Math.min(group.ownedKeys.size, group.totalCards)
      return {
        source: group.source,
        language: group.language,
        setName: group.setName,
        totalCards: group.totalCards,
        ownedCards,
        missingCards: Math.max(0, group.totalCards - ownedCards),
        percentage: group.totalCards > 0 ? Math.round((ownedCards / group.totalCards) * 100) : 0,
      }
    })
    .sort((left, right) => (
      left.percentage - right.percentage
      || left.setName.localeCompare(right.setName)
      || left.language.localeCompare(right.language)
    ))
}
