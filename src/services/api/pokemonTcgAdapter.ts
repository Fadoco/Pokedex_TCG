import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import type { CardApiAdapter } from './types'

interface PokemonTcgCard {
  id: string
  name: string
  number: string
  rarity?: string
  hp?: string
  types?: string[]
  artist?: string
  set?: { id: string; name: string }
  images?: { small: string; large: string }
  tcgplayer?: unknown
  cardmarket?: unknown
  updatedAt?: string
  supertype?: string
  subtypes?: string[]
  evolvesFrom?: string
  evolvesTo?: string[]
  rules?: string[]
  nationalPokedexNumbers?: number[]
  abilities?: Array<{ name: string; text?: string; type?: string }>
  attacks?: Array<{ name: string; cost?: string[]; damage?: string; text?: string }>
  weaknesses?: Array<{ type: string; value?: string }>
  resistances?: Array<{ type: string; value?: string }>
  retreatCost?: string[]
}

export class PokemonTcgAdapter implements CardApiAdapter {
  readonly source = 'pokemon-tcg' as const

  async searchCards(query: string, page: number, pageSize: number): Promise<CardSearchResult> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      orderBy: 'name',
    })
    if (query.trim()) params.set('q', `name:"${query.trim().replaceAll('"', '')}"`)

    const response = await fetch(`https://api.pokemontcg.io/v2/cards?${params}`)
    if (!response.ok) throw new Error(`Pokemon TCG API respondeu com status ${response.status}`)

    const payload = await response.json() as { data: PokemonTcgCard[]; totalCount?: number }
    return {
      cards: payload.data.map((card) => this.normalizeCard(card)),
      page,
      pageSize,
      totalCount: payload.totalCount,
      source: this.source,
    }
  }

  async getCard(id: string): Promise<CatalogCard | null> {
    const response = await fetch(`https://api.pokemontcg.io/v2/cards/${encodeURIComponent(id)}`)
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Pokemon TCG API respondeu com status ${response.status}`)

    const payload = await response.json() as { data: PokemonTcgCard }
    return this.normalizeCard(payload.data)
  }

  private normalizeCard(card: PokemonTcgCard): CatalogCard {
    const hp = Number(card.hp)
    return {
      id: card.id,
      name: card.name,
      localNumber: card.number,
      rarity: card.rarity,
      hp: Number.isFinite(hp) ? hp : undefined,
      types: card.types ?? [],
      setId: card.set?.id,
      setName: card.set?.name,
      language: 'en',
      imageSmall: card.images?.small,
      imageLarge: card.images?.large,
      artist: card.artist,
      source: this.source,
      sourceUpdatedAt: card.updatedAt,
      category: card.supertype,
      subtypes: card.subtypes ?? [],
      stage: card.subtypes?.find((subtype) => ['Basic', 'Stage 1', 'Stage 2'].includes(subtype)),
      description: card.rules?.join(' '),
      nationalPokedexNumbers: card.nationalPokedexNumbers ?? [],
      evolvesFrom: card.evolvesFrom,
      evolvesTo: card.evolvesTo ?? [],
      abilities: (card.abilities ?? []).map((ability) => ({
        name: ability.name,
        effect: ability.text,
        type: ability.type,
      })),
      attacks: (card.attacks ?? []).map((attack) => ({
        name: attack.name,
        cost: attack.cost ?? [],
        damage: attack.damage,
        effect: attack.text,
      })),
      weaknesses: (card.weaknesses ?? []).map((weakness) => ({
        type: weakness.type,
        value: weakness.value,
      })),
      resistances: (card.resistances ?? []).map((resistance) => ({
        type: resistance.type,
        value: resistance.value,
      })),
      retreatCost: card.retreatCost?.length,
      raw: card,
    }
  }
}
