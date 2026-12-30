import type {
  CollectionSearchOptions,
  CollectionSearchResult,
  CollectionSummary,
  CollectionSyncChange,
  UserCollectionItem,
} from '../interfaces/collection'
import type { CatalogCard } from '../interfaces/card'
import { isCatalogLanguage } from '../interfaces/catalogLanguage'
import { databaseService } from '../database/databaseService'
import { createCollectionSearchCursor, normalizeCollectionSearchCursor } from '../database/collectionPagination'

const STORAGE_KEY = 'pokedex:user-collection:v1'
const BACKUP_VERSION = 1

interface CollectionBackup {
  version: number
  exportedAt: string
  items: UserCollectionItem[]
}

export interface CollectionCsvImportResult {
  added: number
  skippedExisting: number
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
  if (entry.types !== undefined && (!Array.isArray(entry.types)
    || entry.types.length > 8
    || !entry.types.every((type) => typeof type === 'string' && type.length <= 32))) {
    throw new Error('O backup contém tipos de carta inválidos')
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

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        cell += character
      }
      continue
    }
    if (character === '"') {
      if (cell.length > 0) throw new Error('O CSV contém aspas fora de posição')
      quoted = true
    } else if (character === ';') {
      row.push(cell)
      cell = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && csv[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some((value) => value.trim() !== '')) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }

  if (quoted) throw new Error('O CSV contém um campo sem aspas de fechamento')
  row.push(cell)
  if (row.some((value) => value.trim() !== '')) rows.push(row)
  return rows
}

function csvValue(row: string[], columns: Map<string, number>, name: string) {
  const index = columns.get(name)
  return index === undefined ? '' : (row[index] ?? '').trim()
}

function parseCsvPrice(value: string, rowNumber: number) {
  if (!value) return undefined
  const normalized = value.replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    throw new Error(`Valor pago inválido na linha ${rowNumber}`)
  }
  return Number(normalized)
}

function isValidAcquisitionDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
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
      .filter((item) => options.rarity === undefined || options.rarity === 'all' || item.rarity === options.rarity)
      .filter((item) => options.type === undefined || options.type === 'all' || item.types?.includes(options.type))
      .filter((item) => options.setName === undefined || options.setName === 'all' || item.setName === options.setName)
      .filter((item) => options.category === undefined || options.category === 'all' || item.category === options.category)
      .filter((item) => options.finish === undefined || options.finish === 'all' || item.finish === options.finish)
      .filter((item) => !options.duplicatesOnly || item.quantity > 1)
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
    const rarities = new Set<string>()
    const categories = new Set<string>()
    const types = new Set<string>()
    const setNames = new Set<string>()
    const finishes = new Set<string>()
    for (const item of items) {
      if (item.purchasePrice !== undefined && item.purchaseCurrency) {
        investedByCurrency[item.purchaseCurrency] =
          (investedByCurrency[item.purchaseCurrency] ?? 0) + item.purchasePrice * item.quantity
      }
      if (item.rarity) rarities.add(item.rarity)
      if (item.category) categories.add(item.category)
      item.types?.forEach((type) => types.add(type))
      if (item.setName) setNames.add(item.setName)
      if (item.finish) finishes.add(item.finish)
    }
    return {
      uniqueCount: items.length,
      totalQuantity: items.reduce((total, item) => total + item.quantity, 0),
      duplicateQuantity: items.reduce((total, item) => total + Math.max(item.quantity - 1, 0), 0),
      investedByCurrency,
      languages: [...new Set(items.map((item) => item.language ?? 'en'))].sort(),
      rarities: [...rarities].sort((left, right) => left.localeCompare(right)),
      categories: [...categories].sort((left, right) => left.localeCompare(right)),
      types: [...types].sort((left, right) => left.localeCompare(right)),
      setNames: [...setNames].sort((left, right) => left.localeCompare(right)),
      finishes: [...finishes].sort((left, right) => left.localeCompare(right)),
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
    if (item.types !== undefined && (item.types.length > 8
      || !item.types.every((type) => type.length <= 32))) {
      throw new Error('Os tipos de carta são inválidos')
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

  async updateMany(
    keys: string[],
    changes: Partial<Pick<UserCollectionItem, 'condition' | 'finish' | 'category' | 'storageLocation'>>,
  ): Promise<UserCollectionItem[]> {
    await this.ensureLegacyMigration()
    const selectedKeys = new Set(keys)
    if (selectedKeys.size === 0) throw new Error('Selecione ao menos uma carta para editar')
    if (Object.keys(changes).length === 0) throw new Error('Escolha ao menos um campo para atualizar')
    if (changes.condition !== undefined && !isCondition(changes.condition)) {
      throw new Error('A conservação selecionada é inválida')
    }
    if (changes.finish !== undefined && !changes.finish.trim()) {
      throw new Error('O acabamento selecionado é inválido')
    }

    const existingItems = await this.storage.listCollectionItems()
    const updatedAt = new Date().toISOString()
    const updatedItems = existingItems
      .filter((item) => selectedKeys.has(item.key))
      .map((item) => ({ ...item, ...changes, updatedAt }))
    if (updatedItems.length === 0) throw new Error('As cartas selecionadas não estão mais na coleção')

    await this.storage.upsertCollectionItems(updatedItems)
    await this.queueSyncChanges(updatedItems.map((item) => ({
      key: item.key,
      updatedAt: item.updatedAt,
      deleted: false,
      item,
    })))
    return updatedItems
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
        types: existing?.types ?? addition.card.types,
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

  async importCsv(csv: string): Promise<CollectionCsvImportResult> {
    await this.ensureLegacyMigration()
    const rows = parseCsvRows(csv.replace(/^\uFEFF/, ''))
    if (rows.length < 2) throw new Error('O CSV não contém cartas para importar')
    if (rows.length > 50_001) throw new Error('O CSV excede o limite de 50.000 cartas')

    const headers = rows[0].map((header) => header.trim())
    const columns = new Map(headers.map((header, index) => [header, index]))
    const requiredHeaders = ['Nome', 'ID', 'Fonte', 'Idioma', 'Numero', 'Quantidade', 'Conservacao', 'Acabamento']
    const missingHeader = requiredHeaders.find((header) => !columns.has(header))
    if (missingHeader) throw new Error(`O CSV não contém a coluna obrigatória "${missingHeader}"`)

    const existingKeys = new Set((await this.storage.listCollectionItems()).map((item) => item.key))
    const importedKeys = new Set<string>()
    const imported: UserCollectionItem[] = []

    for (const [index, row] of rows.slice(1).entries()) {
      const rowNumber = index + 2
      if (row.length !== headers.length) throw new Error(`Número de colunas inválido na linha ${rowNumber}`)
      const name = csvValue(row, columns, 'Nome')
      const cardId = csvValue(row, columns, 'ID')
      const source = csvValue(row, columns, 'Fonte')
      const language = csvValue(row, columns, 'Idioma')
      const quantityText = csvValue(row, columns, 'Quantidade')
      const condition = csvValue(row, columns, 'Conservacao')
      const finish = csvValue(row, columns, 'Acabamento')
      const quantity = Number(quantityText)

      if (!name || !cardId || (source !== 'tcgdex' && source !== 'pokemon-tcg')) {
        throw new Error(`Identificação da carta inválida na linha ${rowNumber}`)
      }
      if (!isCatalogLanguage(language)) throw new Error(`Idioma inválido na linha ${rowNumber}`)
      if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`Quantidade inválida na linha ${rowNumber}`)
      if (!isCondition(condition)) throw new Error(`Conservação inválida na linha ${rowNumber}`)
      if (!finish) throw new Error(`Acabamento inválido na linha ${rowNumber}`)

      const acquiredAt = csvValue(row, columns, 'Data de aquisicao')
      if (acquiredAt && !isValidAcquisitionDate(acquiredAt)) {
        throw new Error(`Data de aquisição inválida na linha ${rowNumber}`)
      }
      const purchasePrice = parseCsvPrice(csvValue(row, columns, 'Valor pago'), rowNumber)
      const purchaseCurrencyValue = csvValue(row, columns, 'Moeda')
      if (purchaseCurrencyValue && purchaseCurrencyValue !== 'BRL' && purchaseCurrencyValue !== 'USD') {
        throw new Error(`Moeda inválida na linha ${rowNumber}`)
      }
      if (purchasePrice !== undefined && !purchaseCurrencyValue) {
        throw new Error(`Moeda inválida na linha ${rowNumber}`)
      }
      const purchaseCurrency: UserCollectionItem['purchaseCurrency'] = purchaseCurrencyValue === 'BRL'
        || purchaseCurrencyValue === 'USD' ? purchaseCurrencyValue : undefined
      const notesIndex = columns.get('Observacoes')
      const notes = notesIndex === undefined ? '' : row[notesIndex] ?? ''
      const key = cardKey(source, cardId, language)
      if (existingKeys.has(key) || importedKeys.has(key)) {
        importedKeys.add(key)
        continue
      }
      importedKeys.add(key)
      imported.push({
        key,
        cardId,
        source,
        language,
        name,
        setName: csvValue(row, columns, 'Colecao') || undefined,
        cardNumber: csvValue(row, columns, 'Numero'),
        rarity: csvValue(row, columns, 'Raridade') || undefined,
        quantity,
        condition,
        finish,
        category: csvValue(row, columns, 'Categoria') || undefined,
        acquiredAt: acquiredAt || undefined,
        purchasePrice,
        purchaseCurrency: purchasePrice === undefined ? undefined : purchaseCurrency,
        storageLocation: csvValue(row, columns, 'Local') || undefined,
        notes: notes.trim() ? notes : undefined,
        updatedAt: new Date().toISOString(),
      })
    }

    if (imported.length > 0) {
      await this.storage.upsertCollectionItems(imported)
      await this.queueSyncChanges(imported.map((item) => ({
        key: item.key,
        updatedAt: item.updatedAt,
        deleted: false,
        item,
      })))
    }
    return {
      added: imported.length,
      skippedExisting: rows.length - 1 - imported.length,
    }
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
