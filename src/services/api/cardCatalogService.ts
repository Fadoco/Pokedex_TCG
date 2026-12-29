import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import type { CatalogLanguage } from '../../interfaces/catalogLanguage'
import type { CardApiAdapter } from './types'
import { PokemonTcgAdapter } from './pokemonTcgAdapter'
import { TcgDexAdapter } from './tcgdexAdapter'
import { databaseService } from '../../database/databaseService'

const CACHE_PREFIX = 'pokedex:card-search:'

interface CatalogStorage {
  searchCards(query: string, page: number, pageSize: number, language?: CatalogLanguage): Promise<CardSearchResult>
  countCards(language?: CatalogLanguage): Promise<number>
  saveCards(cards: CatalogCard[], onProgress?: (saved: number, total: number) => void): Promise<void>
}

export class CardCatalogService {
  private adapters: CardApiAdapter[]
  private storage: CatalogStorage

  constructor(
    adapters: CardApiAdapter[] = [new TcgDexAdapter(), new PokemonTcgAdapter()],
    storage: CatalogStorage = databaseService,
  ) {
    this.adapters = adapters
    this.storage = storage
  }

  async search(query: string, page = 1, pageSize = 24, language: CatalogLanguage = 'en'): Promise<CardSearchResult> {
    const localCount = await this.storage.countCards(language)
    if (localCount > 0) return this.storage.searchCards(query, page, pageSize, language)

    const cacheKey = `${CACHE_PREFIX}${language}:${query.toLowerCase().trim()}:${page}:${pageSize}`
    const cached = localStorage.getItem(cacheKey)
    if (cached) {
      try {
        return JSON.parse(cached) as CardSearchResult
      } catch {
        localStorage.removeItem(cacheKey)
      }
    }

    const errors: string[] = []
    const adapters = language === 'en'
      ? this.adapters
      : this.adapters.filter((adapter) => adapter.source === 'tcgdex')
    for (const adapter of adapters) {
      try {
        const result = await adapter.searchCards(query, page, pageSize, language)
        localStorage.setItem(cacheKey, JSON.stringify(result))
        return result
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `Falha na fonte ${adapter.source}`)
      }
    }

    throw new Error(`Nenhuma fonte disponivel. ${errors.join(' | ')}`)
  }

  async syncCompleteCatalog(language: CatalogLanguage = 'en', onProgress?: (saved: number, total: number) => void) {
    const adapter = this.adapters.find((source) => source.source === 'tcgdex' && source.listAllCards)
    if (!adapter?.listAllCards) throw new Error('A fonte TCGdex nao esta disponivel para sincronizacao')

    const cards = await adapter.listAllCards(language)
    if (cards.length === 0) throw new Error('A fonte retornou um catalogo vazio; nenhum dado foi salvo')
    onProgress?.(0, cards.length)
    await this.storage.saveCards(cards, onProgress)
    return cards.length
  }

  countLocalCards(language: CatalogLanguage = 'en') {
    return this.storage.countCards(language)
  }

  async getCard(source: CatalogCard['source'], id: string, language: CatalogLanguage = 'en'): Promise<CatalogCard | null> {
    const cacheKey = `pokedex:card-detail:${source}:${language}:${id}`
    const cached = localStorage.getItem(cacheKey)
    let staleCard: CatalogCard | null = null
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as { card?: CatalogCard; cachedAt?: string } | CatalogCard
        const cachedCard = 'card' in parsed && parsed.card ? parsed.card : parsed as CatalogCard
        const cachedAt = 'card' in parsed ? Date.parse(parsed.cachedAt ?? '') : Number.NaN
        staleCard = cachedCard
        if (Number.isFinite(cachedAt) && Date.now() - cachedAt < 7 * 24 * 60 * 60 * 1000) return cachedCard
      } catch {
        localStorage.removeItem(cacheKey)
      }
    }

    const adapter = this.adapters.find((entry) => entry.source === source)
    if (!adapter) {
      if (staleCard) return staleCard
      throw new Error(`Nenhuma fonte configurada para ${source}`)
    }

    try {
      const card = await adapter.getCard(id, source === 'tcgdex' ? language : 'en')
      if (card) {
        localStorage.setItem(cacheKey, JSON.stringify({ card, cachedAt: new Date().toISOString() }))
        return card
      }
    } catch (error) {
      if (staleCard) return staleCard
      throw error
    }
    return staleCard
  }
}

export const cardCatalogService = new CardCatalogService()
