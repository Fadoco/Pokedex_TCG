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

export type CollectionSortMode = 'recent' | 'name' | 'rarity' | 'quantity'

export interface CollectionSearchOptions {
  query?: string
  condition?: string
  language?: string
  sort?: CollectionSortMode
  page: number
  pageSize: number
}

export interface CollectionSearchResult {
  items: UserCollectionItem[]
  page: number
  pageSize: number
  totalCount: number
  hasMore: boolean
}

export interface CollectionSummary {
  uniqueCount: number
  totalQuantity: number
  duplicateQuantity: number
  investedByCurrency: Record<string, number>
  languages: string[]
}
