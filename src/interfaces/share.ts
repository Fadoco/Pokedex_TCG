import type { CatalogCard } from './card'

export interface SharedCard {
  id: string
  source: CatalogCard['source']
  language: string
  name: string
  imageSmall?: string
  setName?: string
  cardNumber: string
  rarity?: string
  quantity?: number
}

export interface ShareSnapshot {
  version: 1
  createdAt: string
  title?: string
  profile?: {
    name?: string
    nickname?: string
    bio?: string
    favoritePokemon?: string
    favoriteCard?: SharedCard
  }
  stats?: {
    uniqueCards: number
    totalCards: number
  }
  collection?: SharedCard[]
  card?: SharedCard
}
