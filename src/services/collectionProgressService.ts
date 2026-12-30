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

export interface CollectionExpansionPace {
  daysRemaining: number
  cardsPerWeek: number | null
}

export interface CollectionExpansionGoalReminder {
  progress: CollectionSetProgress
  targetDate: string
  daysRemaining: number
}

export interface CollectionExpansionGoalDeadline {
  source: CollectionSetProgress['source']
  language: string
  setName: string
  targetDate: string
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

export function calculateExpansionPace(
  missingCards: number,
  targetDate: string,
  today = new Date(),
): CollectionExpansionPace {
  if (!Number.isInteger(missingCards) || missingCards < 0) {
    throw new Error('A quantidade de cartas faltantes é inválida')
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    throw new Error('A data da meta de expansão é inválida')
  }
  const targetParts = targetDate.split('-').map(Number)
  if (targetParts.length !== 3 || !targetParts.every(Number.isInteger)) {
    throw new Error('A data da meta de expansão é inválida')
  }
  const [year, month, day] = targetParts
  const target = new Date(Date.UTC(year, month - 1, day))
  if (target.getUTCFullYear() !== year || target.getUTCMonth() !== month - 1 || target.getUTCDate() !== day) {
    throw new Error('A data da meta de expansão é inválida')
  }
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const daysRemaining = Math.max(0, Math.ceil((target.getTime() - start) / 86_400_000))
  return {
    daysRemaining,
    cardsPerWeek: daysRemaining > 0 ? Math.ceil((missingCards * 7) / daysRemaining) : null,
  }
}

export function getUpcomingExpansionGoalReminders(
  progress: CollectionSetProgress[],
  plans: CollectionExpansionGoalDeadline[],
  today = new Date(),
): CollectionExpansionGoalReminder[] {
  const progressByKey = new Map(progress.map((entry) => [
    `${entry.source}:${entry.language}:${entry.setName}`,
    entry,
  ]))
  return plans.flatMap((plan) => {
    const entry = progressByKey.get(`${plan.source}:${plan.language}:${plan.setName}`)
    if (!entry || entry.missingCards === 0) return []
    const { daysRemaining } = calculateExpansionPace(entry.missingCards, plan.targetDate, today)
    return daysRemaining <= 7
      ? [{ progress: entry, targetDate: plan.targetDate, daysRemaining }]
      : []
  }).sort((left, right) => (
    left.daysRemaining - right.daysRemaining
    || left.progress.setName.localeCompare(right.progress.setName)
  ))
}
