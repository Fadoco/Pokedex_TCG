import type { CatalogCard } from './card'

export type CardCondition = 'Near Mint' | 'Lightly Played' | 'Moderately Played' | 'Heavily Played' | 'Damaged'

export interface UserCollectionItem {
  key: string
  cardId: string
  source: CatalogCard['source']
  language?: string
  name: string
  imageSmall?: string
  setName?: string
  cardNumber: string
  rarity?: string
  category?: string
  quantity: number
  condition: CardCondition
  finish: string
  acquiredAt?: string
  purchasePrice?: number
  purchaseCurrency?: 'USD' | 'BRL'
  storageLocation?: string
  notes?: string
  updatedAt: string
}

export interface CollectionSyncChange {
  key: string
  updatedAt: string
  deleted: boolean
  item?: UserCollectionItem
}
