import type { CatalogCard } from '../interfaces/card'
import type { FavoriteCard } from '../interfaces/favorite'

const STORAGE_KEY = 'carddex:wishlist:v1'

function wishlistKey(card: Pick<CatalogCard, 'source' | 'language' | 'id'>) {
  return `${card.source}:${card.language}:${card.id}`
}

export function filterWishlistNotInCollection(
  items: readonly FavoriteCard[],
  collectionKeys: ReadonlySet<string>,
): FavoriteCard[] {
  return items.filter((item) => !collectionKeys.has(item.key))
}

function notifyWishlistChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pokedex:wishlist-changed'))
}

export class WishlistService {
  list(): FavoriteCard[] {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return []
    try {
      const items = JSON.parse(stored) as FavoriteCard[]
      if (!Array.isArray(items)) throw new Error('Formato inválido')
      return items.filter((item) => item && typeof item.key === 'string' && typeof item.cardId === 'string')
    } catch (error) {
      throw new Error(`Não foi possível ler a lista de desejos: ${error instanceof Error ? error.message : 'dados inválidos'}`)
    }
  }

  add(card: CatalogCard): FavoriteCard[] {
    return this.addMany([card])
  }

  addMany(cards: CatalogCard[]): FavoriteCard[] {
    const items = this.list()
    const keys = new Set(items.map((item) => item.key))
    const additions = cards.flatMap((card) => {
      const key = wishlistKey(card)
      if (keys.has(key)) return []
      keys.add(key)
      return [{
        key,
        cardId: card.id,
        source: card.source,
        language: card.language,
        name: card.name,
        localNumber: card.localNumber,
        setName: card.setName,
        imageSmall: card.imageSmall,
        addedAt: new Date().toISOString(),
      }]
    })
    if (additions.length === 0) return items
    const updated = [...additions, ...items]
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyWishlistChanged()
    return updated
  }

  remove(key: string): FavoriteCard[] {
    const updated = this.list().filter((item) => item.key !== key)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyWishlistChanged()
    return updated
  }

  replace(items: FavoriteCard[]) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    notifyWishlistChanged()
    return items
  }

  isWishlisted(card: Pick<CatalogCard, 'source' | 'language' | 'id'>) {
    const key = wishlistKey(card)
    return this.list().some((item) => item.key === key)
  }
}

export const wishlistService = new WishlistService()
