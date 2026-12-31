import type { CatalogCard } from '../interfaces/card'
import type { FavoriteCard } from '../interfaces/favorite'

const STORAGE_KEY = 'pokedex:favorites'

function notifyFavoritesChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pokedex:favorites-changed'))
}

function favoriteKey(card: Pick<CatalogCard, 'source' | 'language' | 'id'>) {
  return `${card.source}:${card.language}:${card.id}`
}

export class FavoritesService {
  hasSavedFavorites() {
    return localStorage.getItem(STORAGE_KEY) !== null
  }

  list(): FavoriteCard[] {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return []
    try {
      const items = JSON.parse(stored) as FavoriteCard[]
      if (!Array.isArray(items)) throw new Error('Formato invalido')
      return items.filter((item) => item && typeof item.key === 'string' && typeof item.cardId === 'string')
    } catch (error) {
      throw new Error(`Nao foi possivel ler os favoritos: ${error instanceof Error ? error.message : 'dados invalidos'}`)
    }
  }

  add(card: CatalogCard): FavoriteCard[] {
    const items = this.list()
    const key = favoriteKey(card)
    if (items.some((item) => item.key === key)) return items
    const favorite: FavoriteCard = {
      key,
      cardId: card.id,
      source: card.source,
      language: card.language,
      name: card.name,
      localNumber: card.localNumber,
      setName: card.setName,
      imageSmall: card.imageSmall,
      addedAt: new Date().toISOString(),
    }
    const updated = [favorite, ...items]
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyFavoritesChanged()
    return updated
  }

  toggle(card: CatalogCard): FavoriteCard[] {
    const key = favoriteKey(card)
    return this.isFavorite(card) ? this.remove(key) : this.add(card)
  }

  remove(key: string): FavoriteCard[] {
    const updated = this.list().filter((item) => item.key !== key)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyFavoritesChanged()
    return updated
  }

  replace(items: FavoriteCard[]): FavoriteCard[] {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    notifyFavoritesChanged()
    return items
  }

  isFavorite(card: Pick<CatalogCard, 'source' | 'language' | 'id'>) {
    return this.list().some((item) => item.key === favoriteKey(card))
  }
}

export const favoritesService = new FavoritesService()
