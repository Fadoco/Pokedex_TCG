import type { UserCollectionItem } from '../interfaces/collection'
import type { SharedCard } from '../interfaces/share'

const STORAGE_KEY = 'carddex:trade-quantities:v1'

export type TradeQuantities = Record<string, number>

function notifyTradeListChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pokedex:trade-list-changed'))
}

function validateQuantities(value: unknown): TradeQuantities {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('O registro de quantidades para troca está inválido')
  }
  const entries = Object.entries(value)
  if (entries.some(([key, quantity]) => (
    !key || key.length > 400 || !Number.isInteger(quantity) || Number(quantity) < 0
  ))) {
    throw new Error('O registro de quantidades para troca contém dados inválidos')
  }
  return Object.fromEntries(entries.filter(([, quantity]) => Number(quantity) > 0))
}

export function createTradeCards(items: UserCollectionItem[], quantities: TradeQuantities): SharedCard[] {
  return items.flatMap((item) => {
    const quantity = Math.min(
      Math.max(0, Math.floor(quantities[item.key] ?? 0)),
      Math.max(0, item.quantity - 1),
    )
    if (quantity === 0) return []
    return [{
      id: item.cardId,
      source: item.source,
      language: item.language ?? 'en',
      name: item.name,
      imageSmall: item.imageSmall,
      setName: item.setName,
      cardNumber: item.cardNumber,
      rarity: item.rarity,
      quantity,
    }]
  })
}

export class TradeListService {
  list(): TradeQuantities {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return {}
    try {
      return validateQuantities(JSON.parse(stored) as unknown)
    } catch (error) {
      throw new Error(`Não foi possível ler as quantidades para troca: ${error instanceof Error ? error.message : 'dados inválidos'}`)
    }
  }

  setQuantity(key: string, quantity: number, maxAvailable: number): TradeQuantities {
    if (!key || !Number.isInteger(quantity) || quantity < 0
      || !Number.isInteger(maxAvailable) || maxAvailable < 0 || quantity > maxAvailable) {
      throw new Error('A quantidade para troca deve respeitar as cópias extras disponíveis')
    }
    const updated = this.list()
    if (quantity === 0) delete updated[key]
    else updated[key] = quantity
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyTradeListChanged()
    return updated
  }

  remove(key: string): TradeQuantities {
    const updated = this.list()
    if (!Object.hasOwn(updated, key)) return updated
    delete updated[key]
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
    notifyTradeListChanged()
    return updated
  }

  replace(value: unknown) {
    const quantities = validateQuantities(value)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(quantities))
    notifyTradeListChanged()
    return quantities
  }
}

export const tradeListService = new TradeListService()
