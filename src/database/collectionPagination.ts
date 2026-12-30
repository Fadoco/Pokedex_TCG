import type {
  CollectionSearchCursor,
  CollectionSortMode,
  UserCollectionItem,
} from '../interfaces/collection'

export function collectionSortValue(item: UserCollectionItem, sort: CollectionSortMode): string | number {
  if (sort === 'name') return item.name
  if (sort === 'rarity') return item.rarity ?? ''
  if (sort === 'quantity') return item.quantity
  return item.updatedAt
}

export function createCollectionSearchCursor(
  item: UserCollectionItem,
  sort: CollectionSortMode,
): CollectionSearchCursor {
  return { sort, value: collectionSortValue(item, sort), key: item.key }
}

export function normalizeCollectionSearchCursor(
  cursor: CollectionSearchCursor | undefined,
  sort: CollectionSortMode,
): CollectionSearchCursor | undefined {
  if (cursor === undefined) return undefined
  const expectsNumber = sort === 'quantity'
  if (cursor.sort !== sort
    || typeof cursor.key !== 'string'
    || cursor.key.length === 0
    || (expectsNumber
      ? typeof cursor.value !== 'number' || !Number.isSafeInteger(cursor.value) || cursor.value < 1
      : typeof cursor.value !== 'string')) {
    throw new Error('O cursor de paginação da coleção é inválido.')
  }
  return cursor
}
