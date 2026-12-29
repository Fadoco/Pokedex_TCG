import type { CatalogCard } from './card'

export interface ComparisonCard {
  id: string
  source: CatalogCard['source']
  language?: string
  name: string
  localNumber: string
  setName?: string
  imageSmall?: string
  hp?: number
  rarity?: string
  attacks: Array<{ name: string; damage?: string; cost: string[] }>
  abilities: string[]
  weaknesses: string[]
  resistances: string[]
  retreatCost?: number
}
