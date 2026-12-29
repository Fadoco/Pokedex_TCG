import type { CollectionSyncChange, UserCollectionItem } from '../interfaces/collection'
import type { CatalogCard } from '../interfaces/card'
import { databaseService } from '../database/databaseService'

const STORAGE_KEY = 'pokedex:user-collection:v1'
const BACKUP_VERSION = 1

interface CollectionBackup {
  version: number
  exportedAt: string
  items: UserCollectionItem[]
}

interface CollectionStorage {
  listCollectionItems(): Promise<UserCollectionItem[]>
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
