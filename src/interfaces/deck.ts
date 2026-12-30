import type { UserCollectionItem } from './collection'

export interface DeckCardEntry {
  key: string
  card: UserCollectionItem
  quantity: number
  wishlistOnly?: boolean
}

export interface LocalDeck {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  cards: DeckCardEntry[]
}
