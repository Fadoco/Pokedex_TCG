import type { UserCollectionItem } from '../interfaces/collection'
import type { CatalogCard } from '../interfaces/card'

const STORAGE_KEY = 'pokedex:user-collection:v1'
const BACKUP_VERSION = 1

interface CollectionBackup {
  version: number
  exportedAt: string
  items: UserCollectionItem[]
}

function readItems(): UserCollectionItem[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return []

  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error('Os dados da colecao local estao invalidos')
  return parsed as UserCollectionItem[]
}

function cardKey(source: CatalogCard['source'], id: string) {
  return `${source}:${id}`
}

export const collectionService = {
  list(): UserCollectionItem[] {
    return readItems().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  },

  upsert(item: Omit<UserCollectionItem, 'key' | 'updatedAt'>): UserCollectionItem {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error('A quantidade deve ser um numero inteiro maior que zero')
    }
    if (item.purchasePrice !== undefined && (!Number.isFinite(item.purchasePrice) || item.purchasePrice < 0)) {
      throw new Error('O valor pago deve ser um numero valido e nao negativo')
    }

    const key = cardKey(item.source, item.cardId)
    const saved: UserCollectionItem = { ...item, key, updatedAt: new Date().toISOString() }
    const items = readItems().filter((existing) => existing.key !== key)
    items.unshift(saved)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    return saved
  },

  remove(key: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readItems().filter((item) => item.key !== key)))
  },

  getKey(source: CatalogCard['source'], id: string) {
    return cardKey(source, id)
  },

  exportCsv(): string {
    const headers = [
      'Nome', 'ID', 'Fonte', 'Idioma', 'Colecao', 'Numero', 'Quantidade', 'Conservacao',
      'Acabamento', 'Data de aquisicao', 'Valor pago', 'Moeda', 'Local', 'Observacoes',
    ]
    const csvCell = (value: string | number | undefined) => {
      let text = value === undefined ? '' : String(value)
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
      return `"${text.replaceAll('"', '""')}"`
    }
    const rows = this.list().map((item) => [
      item.name, item.cardId, item.source, item.language ?? 'en', item.setName, item.cardNumber, item.quantity,
      item.condition, item.finish, item.acquiredAt, item.purchasePrice,
      item.purchaseCurrency, item.storageLocation, item.notes,
    ])
    return [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')
  },

  createBackup(): CollectionBackup {
    return {
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      items: this.list(),
    }
  },

  restoreBackup(value: unknown): number {
    if (typeof value !== 'object' || value === null || !('version' in value) || !('items' in value)) {
      throw new Error('Arquivo de backup invalido')
    }
    const backup = value as Partial<CollectionBackup>
    if (backup.version !== BACKUP_VERSION || !Array.isArray(backup.items)) {
      throw new Error('Versao ou formato de backup nao suportado')
    }

    for (const entry of backup.items) {
      if (typeof entry !== 'object' || entry === null
        || typeof entry.cardId !== 'string'
        || typeof entry.name !== 'string'
        || typeof entry.cardNumber !== 'string'
        || (entry.source !== 'tcgdex' && entry.source !== 'pokemon-tcg')
        || !Number.isInteger(entry.quantity)
        || entry.quantity < 1
        || !['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'].includes(entry.condition)
        || typeof entry.finish !== 'string') {
        throw new Error('O backup contem um registro de carta invalido')
      }
    }

    for (const entry of backup.items) {
      this.upsert({
        cardId: entry.cardId,
        source: entry.source,
        language: entry.language ?? 'en',
        name: entry.name,
        imageSmall: entry.imageSmall,
        setName: entry.setName,
        cardNumber: entry.cardNumber,
        quantity: entry.quantity,
        condition: entry.condition,
        finish: entry.finish,
        acquiredAt: entry.acquiredAt,
        purchasePrice: entry.purchasePrice,
        purchaseCurrency: entry.purchaseCurrency,
        storageLocation: entry.storageLocation,
        notes: entry.notes,
      })
    }
    return backup.items.length
  },
}
