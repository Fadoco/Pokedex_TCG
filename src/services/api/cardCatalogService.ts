import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import { catalogLanguages, type CatalogLanguage } from '../../interfaces/catalogLanguage'
import type { CardApiAdapter, CatalogSyncResult } from './types'
import { PokemonTcgAdapter } from './pokemonTcgAdapter'
import { TcgDexAdapter } from './tcgdexAdapter'
import { databaseService } from '../../database/databaseService'

const CACHE_PREFIX = 'pokedex:card-search:'
const ETAG_PREFIX = 'pokedex:tcgdex-etag:'

interface CatalogStorage {
  searchCards(query: string, page: number, pageSize: number, language?: CatalogLanguage | 'all'): Promise<CardSearchResult>
  countCards(language?: CatalogLanguage | 'all'): Promise<number>
  getPrintings?(source: CatalogCard['source'], id: string): Promise<CatalogCard[]>
  saveCards(cards: CatalogCard[], onProgress?: (processed: number, total: number) => void): Promise<void>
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

  async search(query: string, page = 1, pageSize = 24, language: CatalogLanguage | 'all' = 'en'): Promise<CardSearchResult> {
    const localCount = await this.storage.countCards(language)
    if (localCount > 0) return this.storage.searchCards(query, page, pageSize, language)

    const remoteLanguage = language === 'all' ? 'en' : language
    const cacheKey = `${CACHE_PREFIX}${remoteLanguage}:${query.toLowerCase().trim()}:${page}:${pageSize}`
    const cached = localStorage.getItem(cacheKey)
    if (cached) {
      try {
        return JSON.parse(cached) as CardSearchResult
      } catch {
        localStorage.removeItem(cacheKey)
      }
    }

    const errors: string[] = []
    const adapters = remoteLanguage === 'en'
      ? this.adapters
      : this.adapters.filter((adapter) => adapter.source === 'tcgdex')
    for (const adapter of adapters) {
      try {
        const result = await adapter.searchCards(query, page, pageSize, remoteLanguage)
        localStorage.setItem(cacheKey, JSON.stringify(result))
        return result
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `Falha na fonte ${adapter.source}`)
      }
    }

    throw new Error(`Nenhuma fonte disponivel. ${errors.join(' | ')}`)
  }

  private async getCatalogForSync(adapter: CardApiAdapter, language: CatalogLanguage): Promise<CatalogSyncResult> {
    if (!adapter.listAllCards) throw new Error('A fonte TCGdex nao esta disponivel para sincronizacao')
    const etagKey = `${ETAG_PREFIX}${language}`
    const etag = localStorage.getItem(etagKey) ?? undefined
    const result: CatalogSyncResult = adapter.syncCatalog
      ? await adapter.syncCatalog(language, etag)
      : { cards: await adapter.listAllCards(language), notModified: false }

    if (result.notModified && await this.storage.countCards(language) === 0) {
      localStorage.removeItem(etagKey)
      const retry: CatalogSyncResult = adapter.syncCatalog
        ? await adapter.syncCatalog(language)
        : { cards: await adapter.listAllCards(language), notModified: false }
      if (retry.notModified) {
        throw new Error(`A fonte confirmou que nao houve mudanca, mas o catalogo local esta vazio para ${language}`)
      }
      if (retry.etag) localStorage.setItem(etagKey, retry.etag)
      return retry
    }

    if (result.etag) localStorage.setItem(etagKey, result.etag)
    else if (!result.notModified) localStorage.removeItem(etagKey)
    return result
  }

  async syncCompleteCatalog(language: CatalogLanguage = 'en', onProgress?: (processed: number, total: number) => void) {
    const adapter = this.adapters.find((source) => source.source === 'tcgdex' && source.listAllCards)
    if (!adapter?.listAllCards) throw new Error('A fonte TCGdex nao esta disponivel para sincronizacao')

    const result = await this.getCatalogForSync(adapter, language)
    if (result.notModified) {
      const localCount = await this.storage.countCards(language)
      onProgress?.(localCount, localCount)
      return localCount
    }
    const cards = result.cards
    if (cards.length === 0) throw new Error('A fonte retornou um catalogo vazio; nenhum dado foi salvo')
    onProgress?.(0, cards.length)
    await this.storage.saveCards(cards, onProgress)
    return cards.length
  }

  async syncAllCatalogs(
    onProgress?: (language: CatalogLanguage, index: number, processed: number, total: number) => void,
  ) {
    const adapter = this.adapters.find((source) => source.source === 'tcgdex' && source.listAllCards)
    if (!adapter?.listAllCards) throw new Error('A fonte TCGdex nao esta disponivel para sincronizacao')

    let totalSaved = 0
    for (const [index, { code }] of catalogLanguages.entries()) {
      const result = await this.getCatalogForSync(adapter, code)
      if (result.notModified) {
        const localCount = await this.storage.countCards(code)
        onProgress?.(code, index, localCount, localCount)
        totalSaved += localCount
        continue
      }
      const cards = result.cards
      if (cards.length === 0) throw new Error(`A fonte retornou um catalogo vazio para ${code}; a sincronizacao foi interrompida`)
      onProgress?.(code, index, 0, cards.length)
      await this.storage.saveCards(cards, (processed, total) => onProgress?.(code, index, processed, total))
      totalSaved += cards.length
    }
    return totalSaved
  }

  countLocalCards(language: CatalogLanguage | 'all' = 'en') {
    return this.storage.countCards(language)
  }

  getPrintings(source: CatalogCard['source'], id: string) {
    return this.storage.getPrintings?.(source, id) ?? Promise.resolve([])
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
