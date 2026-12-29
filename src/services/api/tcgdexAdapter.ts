import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import type { CatalogLanguage } from '../../interfaces/catalogLanguage'
import type { CardApiAdapter, CatalogSyncResult } from './types'

interface TcgDexBriefCard {
  id: string
  localId: string
  name: string
  image?: string
}

interface TcgDexCardDetail extends TcgDexBriefCard {
  rarity?: string
  hp?: number
  types?: string[]
  illustrator?: string
  category?: string
  stage?: string
  description?: string
  dexId?: number[]
  evolvesFrom?: string
  evolvesTo?: string[]
  abilities?: Array<{ name: string; effect?: string; type?: string }>
  attacks?: Array<{ name: string; cost?: string[]; damage?: number | string; effect?: string }>
  weaknesses?: Array<{ type: string; value?: string }>
  resistances?: Array<{ type: string; value?: string }>
  retreat?: number
  set?: {
    id: string
    name: string
  }
  updated?: string
}

function isBriefCard(value: unknown): value is TcgDexBriefCard {
  if (typeof value !== 'object' || value === null) return false
  const card = value as Record<string, unknown>
  return typeof card.id === 'string'
    && typeof card.localId === 'string'
    && typeof card.name === 'string'
    && (card.image === undefined || typeof card.image === 'string')
}

const BASE_URL = 'https://api.tcgdex.net/v2'

function catalogUrl(language: CatalogLanguage) {
  return import.meta.env.PROD ? `/api/tcgdex/${language}/cards` : `${BASE_URL}/${language}/cards`
}

export class TcgDexAdapter implements CardApiAdapter {
  readonly source = 'tcgdex' as const
  private readonly catalogs = new Map<CatalogLanguage, Promise<TcgDexBriefCard[]>>()

  async searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage = 'en'): Promise<CardSearchResult> {
    const briefCards = await this.loadBriefCards(language)
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const numericQuery = /^\d+$/.test(normalizedQuery)
      ? normalizedQuery.replace(/^0+(?=\d)/, '')
      : undefined
    const matchingCards = briefCards.filter((card) => !normalizedQuery
      || card.name.toLocaleLowerCase().includes(normalizedQuery)
      || card.localId.toLocaleLowerCase().includes(normalizedQuery)
      || (numericQuery !== undefined && card.localId.replace(/^0+(?=\d)/, '') === numericQuery)
      || card.id.toLocaleLowerCase().includes(normalizedQuery))
    const start = (page - 1) * pageSize
    const cards = matchingCards
      .slice(start, start + pageSize)
      .map((card) => this.normalizeBriefCard(card, language))

    return {
      cards,
      page,
      pageSize,
      totalCount: matchingCards.length,
      source: this.source,
    }
  }

  async listAllCards(language: CatalogLanguage = 'en'): Promise<CatalogCard[]> {
    const cards = await this.loadBriefCards(language)
    return cards.map((card) => this.normalizeBriefCard(card, language))
  }

  async syncCatalog(language: CatalogLanguage, etag?: string): Promise<CatalogSyncResult> {
    const headers = new Headers()
    if (etag && import.meta.env.PROD) headers.set('If-None-Match', etag)
    const response = await fetch(catalogUrl(language), { headers, cache: 'no-store' })
    if (response.status === 304) {
      return { cards: [], etag: response.headers.get('ETag') ?? etag, notModified: true }
    }
    if (!response.ok) throw new Error(`TCGdex respondeu com status ${response.status}`)
    const values: unknown = await response.json()
    if (!Array.isArray(values) || !values.every(isBriefCard)) {
      throw new Error('TCGdex retornou um catalogo em formato invalido')
    }
    const cards = values as TcgDexBriefCard[]
    this.catalogs.set(language, Promise.resolve(cards))
    return {
      cards: cards.map((card) => this.normalizeBriefCard(card, language)),
      etag: response.headers.get('ETag') ?? undefined,
      notModified: false,
    }
  }

  private loadBriefCards(language: CatalogLanguage) {
    const cached = this.catalogs.get(language)
    if (cached) return cached

    const request = fetch(catalogUrl(language))
      .then(async (response) => {
        if (!response.ok) throw new Error(`TCGdex respondeu com status ${response.status}`)
        const cards: unknown = await response.json()
        if (!Array.isArray(cards) || !cards.every(isBriefCard)) {
          throw new Error('TCGdex retornou um catalogo em formato invalido')
        }
        return cards
      })
      .catch((error: unknown) => {
        if (this.catalogs.get(language) === request) this.catalogs.delete(language)
        throw error
      })

    if (this.catalogs.size >= 2) {
      const oldestLanguage = this.catalogs.keys().next().value
      if (oldestLanguage) this.catalogs.delete(oldestLanguage)
    }
    this.catalogs.set(language, request)
    return request
  }

  async getCard(id: string, language: CatalogLanguage = 'en'): Promise<CatalogCard | null> {
    const response = await fetch(`${BASE_URL}/${language}/cards/${encodeURIComponent(id)}`)
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`TCGdex respondeu com status ${response.status}`)

    const card = await response.json() as TcgDexCardDetail
    return this.normalizeDetailCard(card, language)
  }

  private normalizeBriefCard(card: TcgDexBriefCard, language: CatalogLanguage = 'en'): CatalogCard {
    return {
      id: card.id,
      originalName: card.name,
      name: card.name,
      localNumber: card.localId,
      language,
      imageSmall: card.image ? `${card.image}/low.webp` : undefined,
      imageLarge: card.image ? `${card.image}/high.webp` : undefined,
      types: [],
      source: this.source,
      subtypes: [],
      nationalPokedexNumbers: [],
      evolvesTo: [],
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      retreatCost: undefined,
      raw: card,
    }
  }

  private normalizeDetailCard(card: TcgDexCardDetail, language: CatalogLanguage = 'en'): CatalogCard {
    return {
      id: card.id,
      originalName: card.name,
      name: card.name,
      localNumber: card.localId,
      rarity: card.rarity,
      hp: card.hp,
      types: card.types ?? [],
      setId: card.set?.id,
      setName: card.set?.name,
      language,
      imageSmall: card.image ? `${card.image}/low.webp` : undefined,
      imageLarge: card.image ? `${card.image}/high.webp` : undefined,
      artist: card.illustrator,
      source: this.source,
      sourceUpdatedAt: card.updated,
      category: card.category,
      subtypes: [],
      stage: card.stage,
      description: card.description,
      nationalPokedexNumbers: card.dexId ?? [],
      evolvesFrom: card.evolvesFrom,
      evolvesTo: card.evolvesTo ?? [],
      abilities: (card.abilities ?? []).map((ability) => ({
        name: ability.name,
        effect: ability.effect,
        type: ability.type,
      })),
      attacks: (card.attacks ?? []).map((attack) => ({
        name: attack.name,
        cost: attack.cost ?? [],
        damage: attack.damage === undefined ? undefined : String(attack.damage),
        effect: attack.effect,
      })),
      weaknesses: (card.weaknesses ?? []).map((weakness) => ({
        type: weakness.type,
        value: weakness.value,
      })),
      resistances: (card.resistances ?? []).map((resistance) => ({
        type: resistance.type,
        value: resistance.value,
      })),
      retreatCost: card.retreat,
      raw: card,
    }
  }
}
