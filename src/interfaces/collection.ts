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
  types?: string[]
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

export interface CollectionHistoryEntry {
  id: string
  itemKey: string
  name: string
  action: 'added' | 'updated' | 'removed'
  origin: 'this-device' | 'other-device'
  syncState: 'local' | 'pending' | 'synced' | 'received'
  changedAt: string
  snapshot: Pick<UserCollectionItem, 'quantity' | 'condition' | 'finish' | 'language' | 'setName' | 'cardNumber' | 'category' | 'storageLocation'>
}

export type CollectionSortMode = 'recent' | 'name' | 'rarity' | 'quantity'

export interface CollectionSearchCursor {
  sort: CollectionSortMode
  value: string | number
  key: string
}

export interface CollectionSearchOptions {
  query?: string
  condition?: string
  language?: string
  rarity?: string
  type?: string
  setName?: string
  category?: string
  finish?: string
  duplicatesOnly?: boolean
  purchasePriceMissing?: boolean
  sort?: CollectionSortMode
  cursor?: CollectionSearchCursor
  pageSize: number
}

export interface CollectionSearchResult {
  items: UserCollectionItem[]
  pageSize: number
  hasMore: boolean
  nextCursor?: CollectionSearchCursor
}

export interface CollectionSummary {
  uniqueCount: number
  totalQuantity: number
  duplicateQuantity: number
  investedByCurrency: Record<string, number>
  languages: string[]
  rarities: string[]
  categories: string[]
  types: string[]
  setNames: string[]
  finishes: string[]
}
