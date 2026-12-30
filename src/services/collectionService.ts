import type {
  CollectionSearchOptions,
  CollectionSearchResult,
  CollectionSummary,
  CollectionSyncChange,
  UserCollectionItem,
} from '../interfaces/collection'
import type { CatalogCard } from '../interfaces/card'
import { databaseService } from '../database/databaseService'
import { createCollectionSearchCursor, normalizeCollectionSearchCursor } from '../database/collectionPagination'

const STORAGE_KEY = 'pokedex:user-collection:v1'
const BACKUP_VERSION = 1

interface CollectionBackup {
  version: number
  exportedAt: string
  items: UserCollectionItem[]
}

interface CollectionStorage {
  listCollectionItems(): Promise<UserCollectionItem[]>
  searchCollectionItems?(options: CollectionSearchOptions): Promise<CollectionSearchResult>
  getCollectionSummary?(): Promise<CollectionSummary>
  upsertCollectionItems(items: UserCollectionItem[]): Promise<void>
  removeCollectionItem(key: string): Promise<void>
  queueCollectionSyncChanges?(changes: CollectionSyncChange[]): Promise<void>
  listCollectionSyncChanges?(): Promise<CollectionSyncChange[]>
  removeCollectionSyncChange?(key: string, expectedUpdatedAt: string): Promise<void>
}

function cardKey(source: CatalogCard['source'], id: string, language = 'en') {
  return `${source}:${language}:${id}`
}

function isCondition(value: unknown): value is UserCollectionItem['condition'] {
  return ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'].includes(String(value))
}

function normalizeItem(value: unknown): UserCollectionItem {
  if (typeof value !== 'object' || value === null) throw new Error('O backup contem um registro de carta invalido')
  const entry = value as Partial<UserCollectionItem>
  if (typeof entry.cardId !== 'string'
    || typeof entry.name !== 'string'
    || typeof entry.cardNumber !== 'string'
    || (entry.source !== 'tcgdex' && entry.source !== 'pokemon-tcg')
    || !Number.isInteger(entry.quantity)
    || Number(entry.quantity) < 1
    || !isCondition(entry.condition)
    || typeof entry.finish !== 'string') {
    throw new Error('O backup contem um registro de carta invalido')
  }
  if (entry.purchasePrice !== undefined && (!Number.isFinite(entry.purchasePrice) || entry.purchasePrice < 0)) {
    throw new Error('O backup contem um valor pago invalido')
  }
  const language = typeof entry.language === 'string' ? entry.language : 'en'
  return {
    ...entry,
    key: cardKey(entry.source, entry.cardId, language),
    language,
    quantity: Number(entry.quantity),
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date(0).toISOString(),
  } as UserCollectionItem
}

function normalizeSyncChanges(value: unknown): CollectionSyncChange[] {
  if (!Array.isArray(value)) throw new Error('A fila de sincronizacao do backup esta invalida')
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error('A fila de sincronizacao do backup contem uma alteracao invalida')
    }
    const change = entry as Partial<CollectionSyncChange>
    if (typeof change.key !== 'string'
      || typeof change.updatedAt !== 'string'
      || !Number.isFinite(Date.parse(change.updatedAt))
      || typeof change.deleted !== 'boolean') {
      throw new Error('A fila de sincronizacao do backup contem uma alteracao invalida')
    }
    if (change.deleted) {
      if (change.item !== undefined) throw new Error('Uma remocao pendente nao pode conter uma carta')
      return { key: change.key, updatedAt: change.updatedAt, deleted: true }
    }
    const item = normalizeItem(change.item)
    if (item.key !== change.key || item.updatedAt !== change.updatedAt) {
      throw new Error('A alteracao pendente nao corresponde a carta do backup')
    }
    return { key: change.key, updatedAt: change.updatedAt, deleted: false, item }
  })
}

export class CollectionService {
  private migration: Promise<void> | null = null
  private readonly storage: CollectionStorage

  constructor(storage: CollectionStorage = databaseService) {
    this.storage = storage
  }

  private ensureLegacyMigration() {
    if (!this.migration) {
      this.migration = this.migrateLegacyItems().catch((error: unknown) => {
        this.migration = null
        throw error
      })
    }
    return this.migration
  }

  private async migrateLegacyItems() {
    if (typeof localStorage === 'undefined') return
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('Os dados antigos da colecao local estao invalidos')
    const currentItems = await this.storage.listCollectionItems()
    const existingKeys = new Set(currentItems.map((item) => item.key))
    const legacyItems = parsed.map(normalizeItem)
    const missingItems = legacyItems.filter((item) => !existingKeys.has(item.key))
    await this.storage.upsertCollectionItems(missingItems)

    const migratedKeys = new Set((await this.storage.listCollectionItems()).map((item) => item.key))
    if (legacyItems.every((item) => migratedKeys.has(item.key))) localStorage.removeItem(STORAGE_KEY)
  }

  private async queueSyncChanges(changes: CollectionSyncChange[]) {
    if (changes.length === 0) return
    await this.storage.queueCollectionSyncChanges?.(changes)
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('pokedex:collection-changed'))
  }

  async list(): Promise<UserCollectionItem[]> {
    await this.ensureLegacyMigration()
    return (await this.storage.listCollectionItems()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async search(options: CollectionSearchOptions): Promise<CollectionSearchResult> {
    await this.ensureLegacyMigration()
    if (this.storage.searchCollectionItems) return this.storage.searchCollectionItems(options)

    const sort = options.sort ?? 'recent'
    const cursor = normalizeCollectionSearchCursor(options.cursor, sort)
    const normalizedQuery = (options.query ?? '').trim().toLocaleLowerCase()
    const matches = (await this.storage.listCollectionItems())
      .filter((item) => options.condition === undefined || options.condition === 'all' || item.condition === options.condition)
      .filter((item) => options.language === undefined || options.language === 'all' || (item.language ?? 'en') === options.language)
      .filter((item) => !normalizedQuery || [
        item.name, item.setName, item.cardNumber, item.rarity, item.category, item.notes,
      ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery)))
      .sort((left, right) => {
        if (sort === 'name') return left.name.localeCompare(right.name) || left.key.localeCompare(right.key)
        if (sort === 'rarity') return (left.rarity ?? '').localeCompare(right.rarity ?? '') || left.key.localeCompare(right.key)
        if (sort === 'quantity') return right.quantity - left.quantity || right.key.localeCompare(left.key)
        return right.updatedAt.localeCompare(left.updatedAt) || right.key.localeCompare(left.key)
      })
      .filter((item) => {
        if (!cursor) return true
        if (sort === 'quantity') {
          return item.quantity < Number(cursor.value)
            || (item.quantity === cursor.value && item.key < cursor.key)
        }
        if (sort === 'recent') {
          return item.updatedAt < String(cursor.value)
            || (item.updatedAt === cursor.value && item.key < cursor.key)
        }
        const value = sort === 'name' ? item.name : item.rarity ?? ''
        return value > String(cursor.value) || (value === cursor.value && item.key > cursor.key)
      })
    const pageSize = Math.min(Math.max(1, options.pageSize), 100)
    const pageItems = matches.slice(0, pageSize + 1)
    const hasMore = pageItems.length > pageSize
    const items = pageItems.slice(0, pageSize)
    return {
      items,
      pageSize,
      hasMore,
      ...(hasMore ? { nextCursor: createCollectionSearchCursor(items[items.length - 1], sort) } : {}),
    }
  }

  async getSummary(): Promise<CollectionSummary> {
    await this.ensureLegacyMigration()
    if (this.storage.getCollectionSummary) return this.storage.getCollectionSummary()

    const items = await this.storage.listCollectionItems()
    const investedByCurrency: Record<string, number> = {}
    for (const item of items) {
      if (item.purchasePrice !== undefined && item.purchaseCurrency) {
        investedByCurrency[item.purchaseCurrency] =
          (investedByCurrency[item.purchaseCurrency] ?? 0) + item.purchasePrice * item.quantity
      }
    }
    return {
      uniqueCount: items.length,
      totalQuantity: items.reduce((total, item) => total + item.quantity, 0),
      duplicateQuantity: items.reduce((total, item) => total + Math.max(item.quantity - 1, 0), 0),
      investedByCurrency,
      languages: [...new Set(items.map((item) => item.language ?? 'en'))].sort(),
    }
  }

  async upsert(item: Omit<UserCollectionItem, 'key' | 'updatedAt'>): Promise<UserCollectionItem> {
    await this.ensureLegacyMigration()
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error('A quantidade deve ser um numero inteiro maior que zero')
    }
    if (item.purchasePrice !== undefined && (!Number.isFinite(item.purchasePrice) || item.purchasePrice < 0)) {
      throw new Error('O valor pago deve ser um numero valido e nao negativo')
    }

    const language = item.language ?? 'en'
    const saved: UserCollectionItem = {
      ...item,
      language,
      key: cardKey(item.source, item.cardId, language),
      updatedAt: new Date().toISOString(),
    }
    await this.storage.upsertCollectionItems([saved])
    await this.queueSyncChanges([{ key: saved.key, updatedAt: saved.updatedAt, deleted: false, item: saved }])
    return saved
  }

  async addCopies(cards: CatalogCard[]): Promise<UserCollectionItem[]> {
    await this.ensureLegacyMigration()
    if (cards.length === 0) return []

    const additions = new Map<string, { card: CatalogCard; quantity: number }>()
    for (const card of cards) {
      if (!card.id || !card.name || !card.language) {
        throw new Error('A leitura em lote contém uma carta sem identificador ou dados básicos')
      }
      const key = cardKey(card.source, card.id, card.language)
      const current = additions.get(key)
      if (current) current.quantity += 1
      else additions.set(key, { card, quantity: 1 })
    }

    const existingItems = new Map((await this.storage.listCollectionItems()).map((item) => [item.key, item]))
    const savedAt = new Date().toISOString()
    const savedItems = [...additions.entries()].map(([key, addition]) => {
      const existing = existingItems.get(key)
      return {
        ...(existing ?? {}),
        key,
        cardId: addition.card.id,
        source: addition.card.source,
        language: addition.card.language,
        name: existing?.name ?? addition.card.name,
        imageSmall: existing?.imageSmall ?? addition.card.imageSmall,
        setName: existing?.setName ?? addition.card.setName,
        cardNumber: existing?.cardNumber ?? addition.card.localNumber,
        rarity: existing?.rarity ?? addition.card.rarity,
        quantity: (existing?.quantity ?? 0) + addition.quantity,
        condition: existing?.condition ?? 'Near Mint',
        finish: existing?.finish ?? 'Normal',
        updatedAt: savedAt,
      } satisfies UserCollectionItem
    })

    await this.storage.upsertCollectionItems(savedItems)
    await this.queueSyncChanges(savedItems.map((item) => ({
      key: item.key,
      updatedAt: item.updatedAt,
      deleted: false,
      item,
    })))
    return savedItems
  }

  async remove(key: string): Promise<void> {
    await this.ensureLegacyMigration()
    await this.storage.removeCollectionItem(key)
    await this.queueSyncChanges([{ key, updatedAt: new Date().toISOString(), deleted: true }])
  }

  async applyRemoteItem(item: UserCollectionItem): Promise<void> {
    await this.ensureLegacyMigration()
    await this.storage.upsertCollectionItems([item])
  }

  async applyRemoteDeletion(key: string): Promise<void> {
    await this.ensureLegacyMigration()
    await this.storage.removeCollectionItem(key)
  }

  async clearSyncChange(key: string, expectedUpdatedAt: string): Promise<void> {
    await this.storage.removeCollectionSyncChange?.(key, expectedUpdatedAt)
  }

  async listSyncChanges(): Promise<CollectionSyncChange[]> {
    if (!this.storage.listCollectionSyncChanges) return []
    return this.storage.listCollectionSyncChanges()
  }

  validateSyncChanges(value: unknown): CollectionSyncChange[] {
    return normalizeSyncChanges(value)
  }

  async restoreSyncChanges(value: unknown): Promise<void> {
    const changes = normalizeSyncChanges(value)
    if (changes.length > 0 && !this.storage.queueCollectionSyncChanges) {
      throw new Error('Este armazenamento nao permite restaurar a fila de sincronizacao')
    }
    await this.storage.queueCollectionSyncChanges?.(changes)
  }

  getKey(source: CatalogCard['source'], id: string, language = 'en') {
    return cardKey(source, id, language)
  }

  async exportCsv(): Promise<string> {
    const headers = [
      'Nome', 'ID', 'Fonte', 'Idioma', 'Colecao', 'Numero', 'Raridade', 'Quantidade', 'Conservacao',
      'Acabamento', 'Categoria', 'Data de aquisicao', 'Valor pago', 'Moeda', 'Local', 'Observacoes',
    ]
    const csvCell = (value: string | number | undefined) => {
      let text = value === undefined ? '' : String(value)
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
      return `"${text.replaceAll('"', '""')}"`
    }
    const rows = (await this.list()).map((item) => [
      item.name, item.cardId, item.source, item.language ?? 'en', item.setName, item.cardNumber,
      item.rarity, item.quantity, item.condition, item.finish, item.category, item.acquiredAt,
      item.purchasePrice, item.purchaseCurrency, item.storageLocation, item.notes,
    ])
    return [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')
  }

  async createBackup(): Promise<CollectionBackup> {
    return {
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      items: await this.list(),
    }
  }

  async restoreBackup(value: unknown): Promise<number> {
    await this.ensureLegacyMigration()
    if (typeof value !== 'object' || value === null || !('version' in value) || !('items' in value)) {
      throw new Error('Arquivo de backup invalido')
    }

    const backup = value as Partial<CollectionBackup>
    if (backup.version !== BACKUP_VERSION || !Array.isArray(backup.items)) {
      throw new Error('Versao ou formato de backup nao suportado')
    }

    const items = backup.items.map((entry) => normalizeItem(entry))
    const deduplicated = new Map(items.map((item) => [item.key, item]))
    const restored = [...deduplicated.values()]
    await this.storage.upsertCollectionItems(restored)
    await this.queueSyncChanges(restored.map((item) => ({
      key: item.key,
      updatedAt: item.updatedAt,
      deleted: false,
      item,
    })))
    return items.length
  }
}

export const collectionService = new CollectionService()
