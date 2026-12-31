import type { UserCollectionItem } from '../interfaces/collection'

export interface ProfileCollectionSummary {
  totalQuantity: number
  uniqueCards: number
  recentCards: UserCollectionItem[]
}

export function summarizeProfileCollection(items: readonly UserCollectionItem[]): ProfileCollectionSummary {
  return {
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
    uniqueCards: new Set(items.map((item) => item.key)).size,
    recentCards: [...items]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, 4),
  }
}
