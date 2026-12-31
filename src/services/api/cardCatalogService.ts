import type {
  CardSearchResult,
  CatalogCard,
  CatalogSetSummary,
  CatalogStorageSummary,
} from '../../interfaces/card'
import { catalogLanguages, isCatalogLanguage, type CatalogLanguage } from '../../interfaces/catalogLanguage'
import type { CardApiAdapter, CatalogSyncResult } from './types'
import { PokemonTcgAdapter } from './pokemonTcgAdapter'
import { TcgDexAdapter } from './tcgdexAdapter'
import { databaseService } from '../../database/databaseService'

const CACHE_PREFIX = 'pokedex:card-search:'
const ETAG_PREFIX = 'pokedex:tcgdex-etag:'
const CONTENT_LENGTH_PREFIX = 'pokedex:tcgdex-content-length:'

export interface IllustrativeCardImage {
  imageUrl: string
  language: CatalogLanguage
}

interface CatalogStorage {
  searchCards(query: string, page: number, pageSize: number, language?: CatalogLanguage | 'all'): Promise<CardSearchResult>
  countCards(language?: CatalogLanguage | 'all'): Promise<number>
  listCatalogSets?(language: CatalogLanguage | 'all'): Promise<CatalogSetSummary[]>
  getCatalogStorageSummary?(language: CatalogLanguage): Promise<CatalogStorageSummary>
  removeCatalogLanguage?(language: CatalogLanguage): Promise<void>
  listCardsInSet?(source: CatalogCard['source'], setId: string, language: CatalogLanguage): Promise<CatalogCard[]>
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
    if (localCount > 0) {
      const localResult = await this.storage.searchCards(query, page, pageSize, language)
      if (!query.trim() || localResult.cards.length > 0 || (localResult.totalCount ?? 0) > 0) return localResult
    }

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
      return retry
    }

    return result
  }

  private async saveCatalogRevision(
    language: CatalogLanguage,
    result: CatalogSyncResult,
    adapter: CardApiAdapter,
  ) {
    let { etag, contentLength } = result
    if (!result.notModified && !etag && adapter.getCatalogRevision) {
      const revision = await adapter.getCatalogRevision(language)
      etag = revision.etag
      contentLength = revision.contentLength ?? contentLength
    }

    const etagKey = `${ETAG_PREFIX}${language}`
    const contentLengthKey = `${CONTENT_LENGTH_PREFIX}${language}`
    if (etag) localStorage.setItem(etagKey, etag)
    else if (!result.notModified) localStorage.removeItem(etagKey)
    if (contentLength) localStorage.setItem(contentLengthKey, contentLength)
    else if (!result.notModified) localStorage.removeItem(contentLengthKey)
  }

  async hasCatalogUpdates(): Promise<boolean> {
    const adapter = this.adapters.find((source) => source.source === 'tcgdex')
    const getCatalogRevision = adapter?.getCatalogRevision
    if (!adapter || !getCatalogRevision) throw new Error('A verificacao de atualizacoes TCGdex nao esta disponivel')

    const results = await Promise.all(catalogLanguages.map(async ({ code }) => {
      if (await this.storage.countCards(code) === 0) return true

      const etag = localStorage.getItem(`${ETAG_PREFIX}${code}`) ?? undefined
      const contentLength = localStorage.getItem(`${CONTENT_LENGTH_PREFIX}${code}`)
      if (!etag && !contentLength) return true

      const revision = await getCatalogRevision.call(adapter, code, etag)
      if (revision.notModified) return false
      if (etag && revision.etag) return etag !== revision.etag
      if (contentLength && revision.contentLength) return contentLength !== revision.contentLength
      return true
    }))

    return results.some(Boolean)
  }

  async syncCompleteCatalog(language: CatalogLanguage = 'en', onProgress?: (processed: number, total: number) => void) {
    const adapter = this.adapters.find((source) => source.source === 'tcgdex' && source.listAllCards)
    if (!adapter?.listAllCards) throw new Error('A fonte TCGdex nao esta disponivel para sincronizacao')

    const result = await this.getCatalogForSync(adapter, language)
    if (result.notModified) {
      const localCount = await this.storage.countCards(language)
      await this.saveCatalogRevision(language, result, adapter)
      onProgress?.(localCount, localCount)
      return localCount
    }
    const cards = result.cards
    if (cards.length === 0) throw new Error('A fonte retornou um catalogo vazio; nenhum dado foi salvo')
    onProgress?.(0, cards.length)
    await this.storage.saveCards(cards, onProgress)
    await this.saveCatalogRevision(language, result, adapter)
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
        await this.saveCatalogRevision(code, result, adapter)
        onProgress?.(code, index, localCount, localCount)
        totalSaved += localCount
        continue
      }
      const cards = result.cards
      if (cards.length === 0) throw new Error(`A fonte retornou um catalogo vazio para ${code}; a sincronizacao foi interrompida`)
      onProgress?.(code, index, 0, cards.length)
      await this.storage.saveCards(cards, (processed, total) => onProgress?.(code, index, processed, total))
      await this.saveCatalogRevision(code, result, adapter)
      totalSaved += cards.length
    }
    return totalSaved
  }

  countLocalCards(language: CatalogLanguage | 'all' = 'en') {
    return this.storage.countCards(language)
  }

  getCatalogStorageSummary(language: CatalogLanguage) {
    if (!isCatalogLanguage(language)) throw new Error('O idioma do catálogo offline é inválido')
    if (!this.storage.getCatalogStorageSummary) {
      throw new Error('O armazenamento atual não permite consultar o catálogo offline')
    }
    return this.storage.getCatalogStorageSummary(language)
  }

  async removeLocalCatalog(language: CatalogLanguage) {
    if (!isCatalogLanguage(language)) throw new Error('O idioma do catálogo offline é inválido')
    if (!this.storage.removeCatalogLanguage) {
      throw new Error('O armazenamento atual não permite remover o catálogo offline')
    }

    const cachePrefixes = [
      `${CACHE_PREFIX}${language}:`,
      `pokedex:card-detail:tcgdex:${language}:`,
    ]
    const cachedKeys: string[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && cachePrefixes.some((prefix) => key.startsWith(prefix))) cachedKeys.push(key)
    }
    cachedKeys.forEach((key) => localStorage.removeItem(key))
    localStorage.removeItem(`${ETAG_PREFIX}${language}`)
    localStorage.removeItem(`${CONTENT_LENGTH_PREFIX}${language}`)
    await this.storage.removeCatalogLanguage(language)
  }

  listCatalogSets(language: CatalogLanguage | 'all' = 'all') {
    if (!this.storage.listCatalogSets) {
      throw new Error('O armazenamento atual nao permite consultar as colecoes do catalogo')
    }
    return this.storage.listCatalogSets(language)
  }

  listCardsInSet(source: CatalogCard['source'], setId: string, language: CatalogLanguage) {
    if (!this.storage.listCardsInSet) {
      throw new Error('O armazenamento atual nao permite consultar cartas por colecao')
    }
    return this.storage.listCardsInSet(source, setId, language)
  }

  getPrintings(source: CatalogCard['source'], id: string) {
    return this.storage.getPrintings?.(source, id) ?? Promise.resolve([])
  }

  async findIllustrativeImage(
    source: CatalogCard['source'],
    id: string,
    originalLanguage: CatalogLanguage,
    imageSize: 'small' | 'large' = 'small',
    excludedImageUrls: readonly string[] = [],
  ): Promise<IllustrativeCardImage | null> {
    if (source !== 'tcgdex') return null

    const imageUrlFor = (card: CatalogCard) => {
      const urls = imageSize === 'large'
        ? [card.imageLarge, card.imageSmall]
        : [card.imageSmall, card.imageLarge]
      return urls.find((url): url is string => (
        typeof url === 'string' && url.length > 0 && !excludedImageUrls.includes(url)
      ))
    }
    const printings = await this.getPrintings(source, id)
    const localPrinting = printings.find((printing) => (
      printing.language !== originalLanguage && Boolean(imageUrlFor(printing))
    ))
    const localImageUrl = localPrinting && imageUrlFor(localPrinting)
    if (localPrinting && localImageUrl && isCatalogLanguage(localPrinting.language)) {
      return {
        imageUrl: localImageUrl,
        language: localPrinting.language,
      }
    }

    const errors: string[] = []
    for (const { code } of catalogLanguages) {
      if (code === originalLanguage) continue
      try {
        const card = await this.getCard(source, id, code)
        const imageUrl = card && imageUrlFor(card)
        if (card && imageUrl) return { imageUrl, language: code }
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `Falha ao consultar o idioma ${code}`)
      }
    }

    if (errors.length > 0) {
      throw new Error(`Não foi possível procurar imagens em outros idiomas. ${errors.join(' | ')}`)
    }
    return null
  }

  async getCard(
    source: CatalogCard['source'],
    id: string,
    language: CatalogLanguage = 'en',
    options: { forceRefresh?: boolean } = {},
  ): Promise<CatalogCard | null> {
    const forceRefresh = options.forceRefresh === true
    const cacheKey = `pokedex:card-detail:${source}:${language}:${id}`
    const cached = localStorage.getItem(cacheKey)
    let staleCard: CatalogCard | null = null
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as { card?: CatalogCard; cachedAt?: string } | CatalogCard
        const cachedCard = 'card' in parsed && parsed.card ? parsed.card : parsed as CatalogCard
        const cachedAt = 'card' in parsed ? Date.parse(parsed.cachedAt ?? '') : Number.NaN
        staleCard = cachedCard
        if (!forceRefresh && Number.isFinite(cachedAt) && Date.now() - cachedAt < 7 * 24 * 60 * 60 * 1000) return cachedCard
      } catch {
        localStorage.removeItem(cacheKey)
      }
    }

    const adapter = this.adapters.find((entry) => entry.source === source)
    if (!adapter) {
      if (staleCard && !forceRefresh) return staleCard
      throw new Error(`Nenhuma fonte configurada para ${source}`)
    }

    try {
      const card = await adapter.getCard(id, source === 'tcgdex' ? language : 'en')
      if (card) {
        localStorage.setItem(cacheKey, JSON.stringify({ card, cachedAt: new Date().toISOString() }))
        return card
      }
    } catch (error) {
      if (staleCard && !forceRefresh) return staleCard
      throw error
    }
    return forceRefresh ? null : staleCard
  }
}

export const cardCatalogService = new CardCatalogService()
