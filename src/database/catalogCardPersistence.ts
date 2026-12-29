import type { CatalogCard } from '../interfaces/card'

export interface IndexedCard extends CatalogCard {
  dbId: string
}

export function toIndexedCard(card: CatalogCard): IndexedCard {
  return {
    ...card,
    dbId: `${card.source}:${card.language}:${card.id}`,
  }
}

export function hasCatalogCardChanged(previous: IndexedCard | undefined, next: IndexedCard) {
  return !previous || JSON.stringify(previous) !== JSON.stringify(next)
}
