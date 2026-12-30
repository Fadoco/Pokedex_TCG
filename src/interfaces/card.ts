export interface CardAttack {
  name: string
  cost: string[]
  damage?: string
  effect?: string
}

export interface CardAbility {
  name: string
  effect?: string
  type?: string
}

export interface CardEffect {
  type: string
  value?: string
}

export interface CatalogCard {
  id: string
  originalName?: string
  name: string
  localNumber: string
  rarity?: string
  hp?: number
  types: string[]
  setId?: string
  setName?: string
  language: string
  imageSmall?: string
  imageLarge?: string
  artist?: string
  source: 'pokemon-tcg' | 'tcgdex'
  sourceUpdatedAt?: string
  category?: string
  subtypes: string[]
  stage?: string
  description?: string
  nationalPokedexNumbers: number[]
  evolvesFrom?: string
  evolvesTo: string[]
  abilities: CardAbility[]
  attacks: CardAttack[]
  weaknesses: CardEffect[]
  resistances: CardEffect[]
  retreatCost?: number
  raw: unknown
}

export interface CatalogSetSummary {
  source: CatalogCard['source']
  setId: string
  setName: string
  language: string
  totalCards: number
}

export interface CatalogStorageSummary {
  cardCount: number
  setCount: number
}

export type CardReference = Pick<CatalogCard, 'source' | 'id' | 'language'>

export interface CatalogCardGroup {
  key: string
  source: CatalogCard['source']
  printings: CatalogCard[]
  primary: CatalogCard
}

export interface CardSearchResult {
  cards: CatalogCard[]
  page: number
  pageSize: number
  totalCount?: number
  source: CatalogCard['source']
}
