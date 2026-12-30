import type { DeckCardEntry, LocalDeck } from '../interfaces/deck'

const STORAGE_KEY = 'carddex:decks:v1'
export const deckSize = 60

function isDeckCard(value: unknown): value is DeckCardEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const entry = value as Record<string, unknown>
  const card = entry.card
  if (typeof card !== 'object' || card === null || Array.isArray(card)) return false
  const cardValue = card as Record<string, unknown>
  return typeof entry.key === 'string'
    && cardValue.key === entry.key
    && typeof cardValue.cardId === 'string'
    && (cardValue.source === 'tcgdex' || cardValue.source === 'pokemon-tcg')
    && (cardValue.language === undefined || typeof cardValue.language === 'string')
    && typeof cardValue.name === 'string'
    && typeof cardValue.cardNumber === 'string'
    && Number.isInteger(cardValue.quantity)
    && Number(cardValue.quantity) > 0
    && ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'].includes(String(cardValue.condition))
    && typeof cardValue.finish === 'string'
    && cardValue.finish.length > 0
    && (cardValue.updatedAt === undefined
      || (typeof cardValue.updatedAt === 'string' && Number.isFinite(Date.parse(cardValue.updatedAt))))
    && (cardValue.types === undefined
      || (Array.isArray(cardValue.types) && cardValue.types.every((type) => typeof type === 'string')))
    && typeof entry.quantity === 'number'
    && Number.isInteger(entry.quantity)
    && entry.quantity > 0
    && (entry.wishlistOnly === undefined || typeof entry.wishlistOnly === 'boolean')
}

function isDeck(value: unknown): value is LocalDeck {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const deck = value as Record<string, unknown>
  return typeof deck.id === 'string'
    && typeof deck.name === 'string'
    && typeof deck.createdAt === 'string'
    && Number.isFinite(Date.parse(deck.createdAt))
    && typeof deck.updatedAt === 'string'
    && Number.isFinite(Date.parse(deck.updatedAt))
    && Array.isArray(deck.cards)
    && deck.cards.every(isDeckCard)
}

function readDecks(): LocalDeck[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error('As listas de decks locais estão inválidas')
  }
  if (!Array.isArray(parsed) || !parsed.every(isDeck)) {
    throw new Error('As listas de decks locais estão inválidas')
  }
  return parsed
}

function validateDecks(value: unknown): LocalDeck[] {
  if (!Array.isArray(value) || !value.every(isDeck)) {
    throw new Error('O backup contém listas de decks inválidas')
  }
  value.forEach(validateDeck)
  if (new Set(value.map((deck) => deck.id)).size !== value.length) {
    throw new Error('O backup contém decks duplicados')
  }
  return value
}

function validateDeck(deck: LocalDeck) {
  if (!deck.name.trim() || deck.name.trim().length > 80) {
    throw new Error('O deck precisa ter um nome de até 80 caracteres')
  }
  const keys = new Set<string>()
  let total = 0
  for (const entry of deck.cards) {
    if (!entry.key || entry.key !== entry.card.key || !Number.isInteger(entry.quantity) || entry.quantity < 1) {
      throw new Error('O deck contém uma carta ou quantidade inválida')
    }
    if (keys.has(entry.key)) throw new Error('O deck contém a mesma impressão mais de uma vez')
    keys.add(entry.key)
    total += entry.quantity
  }
  if (total > deckSize) throw new Error(`Um deck de teste não pode passar de ${deckSize} cartas`)
}

export const deckService = {
  list() {
    return readDecks().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  },

  validateBackup(value: unknown) {
    return validateDecks(value)
  },

  replace(value: unknown) {
    const decks = validateDecks(value)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
  },

  create(name: string) {
    const now = new Date().toISOString()
    const deck: LocalDeck = {
      id: crypto.randomUUID(),
      name: name.trim(),
      createdAt: now,
      updatedAt: now,
      cards: [],
    }
    validateDeck(deck)
    const decks = readDecks()
    decks.push(deck)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
    return deck
  },

  save(deck: LocalDeck) {
    validateDeck(deck)
    const decks = readDecks()
    const index = decks.findIndex((entry) => entry.id === deck.id)
    if (index === -1) throw new Error('O deck selecionado não existe mais')
    const saved = { ...deck, name: deck.name.trim(), updatedAt: new Date().toISOString() }
    decks[index] = saved
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
    return saved
  },

  remove(id: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readDecks().filter((deck) => deck.id !== id)))
  },
}
