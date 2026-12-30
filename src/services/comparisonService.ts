import type { CatalogCard } from '../interfaces/card'
import type { ComparisonCard } from '../interfaces/comparison'

const STORAGE_KEY = 'pokedex:comparison:v1'
const MAX_COMPARISON_CARDS = 3

function readCards(): ComparisonCard[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error('Os dados do comparador estao invalidos')
  return parsed as ComparisonCard[]
}

function normalizeCard(card: CatalogCard): ComparisonCard {
  return {
    id: card.id,
    source: card.source,
    language: card.language,
    name: card.name,
    localNumber: card.localNumber,
    setName: card.setName,
    imageSmall: card.imageSmall,
    hp: card.hp,
    rarity: card.rarity,
    attacks: card.attacks.map((attack) => ({ name: attack.name, damage: attack.damage, cost: attack.cost })),
    abilities: card.abilities.map((ability) => ability.name),
    weaknesses: card.weaknesses.map((weakness) => `${weakness.type}${weakness.value ? ` ${weakness.value}` : ''}`),
    resistances: card.resistances.map((resistance) => `${resistance.type}${resistance.value ? ` ${resistance.value}` : ''}`),
    retreatCost: card.retreatCost,
  }
}

function addCards(cardsToAdd: CatalogCard[]) {
  const cards = readCards()
  const keys = new Set(cards.map((card) => `${card.source}:${card.language ?? 'en'}:${card.id}`))
  const additions = cardsToAdd
    .filter((card) => {
      const key = `${card.source}:${card.language}:${card.id}`
      if (keys.has(key)) return false
      keys.add(key)
      return true
    })
    .map(normalizeCard)
  if (cards.length + additions.length > MAX_COMPARISON_CARDS) {
    throw new Error(`O comparador aceita ate ${MAX_COMPARISON_CARDS} cartas`)
  }
  const combined = [...cards, ...additions]
  if (additions.length > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify(combined))
  return combined
}

export const comparisonService = {
  list() {
    return readCards()
  },

  add(card: CatalogCard) {
    return addCards([card])
  },

  addMany(cardsToAdd: CatalogCard[]) {
    return addCards(cardsToAdd)
  },

  remove(source: CatalogCard['source'], id: string, language = 'en') {
    const cards = readCards().filter((card) => card.source !== source || card.id !== id || (card.language ?? 'en') !== language)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards))
    return cards
  },

  clear() {
    localStorage.removeItem(STORAGE_KEY)
  },

  replace(cards: ComparisonCard[]) {
    if (cards.length > MAX_COMPARISON_CARDS) {
      throw new Error(`O comparador aceita ate ${MAX_COMPARISON_CARDS} cartas`)
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards))
  },
}
