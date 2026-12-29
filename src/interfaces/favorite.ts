import type { CatalogCard } from './card'

export interface FavoriteCard {
  key: string
  cardId: string
  source: CatalogCard['source']
  language: string
  name: string
  localNumber: string
  setName?: string
  imageSmall?: string
  addedAt: string
}
