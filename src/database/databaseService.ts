import { Capacitor } from '@capacitor/core'
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'
import type {
  CardReference,
  CatalogCard,
  CatalogSetSummary,
  CatalogStorageSummary,
  CardSearchResult,
} from '../interfaces/card'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'
import type { PriceHistoryEntry } from '../interfaces/price'
import type {
  CollectionSearchOptions,
  CollectionSearchResult,
  CollectionSummary,
  CollectionHistoryEntry,
  CollectionSyncChange,
  UserCollectionItem,
} from '../interfaces/collection'
import { hasCatalogCardChanged, toIndexedCard, type IndexedCard } from './catalogCardPersistence'
import { createCollectionSearchCursor, normalizeCollectionSearchCursor } from './collectionPagination'
import { migrations, schemaVersion } from './migrations'

interface DatabaseAdapter {
  initialize(): Promise<void>
  saveCards(cards: CatalogCard[], onProgress?: (processed: number, total: number) => void): Promise<void>
  searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage | 'all'): Promise<CardSearchResult>
  countCards(language: CatalogLanguage | 'all'): Promise<number>
  listCatalogSets(language: CatalogLanguage | 'all'): Promise<CatalogSetSummary[]>
  getCatalogStorageSummary(language: CatalogLanguage): Promise<CatalogStorageSummary>
  removeCatalogLanguage(language: CatalogLanguage): Promise<void>
  listCardsInSet(source: CatalogCard['source'], setId: string, language: CatalogLanguage): Promise<CatalogCard[]>
  getPrintings(source: CatalogCard['source'], id: string): Promise<CatalogCard[]>
  savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]): Promise<void>
  getPriceHistory(card: CardReference): Promise<PriceHistoryEntry[]>
  listCollectionItems(): Promise<UserCollectionItem[]>
  getCollectionItem(key: string): Promise<UserCollectionItem | undefined>
  searchCollectionItems(options: CollectionSearchOptions): Promise<CollectionSearchResult>
  getCollectionSummary(): Promise<CollectionSummary>
  upsertCollectionItems(items: UserCollectionItem[]): Promise<void>
  removeCollectionItem(key: string): Promise<void>
  listCollectionSyncChanges(): Promise<CollectionSyncChange[]>
  queueCollectionSyncChanges(changes: CollectionSyncChange[]): Promise<void>
  removeCollectionSyncChange(key: string, expectedUpdatedAt: string): Promise<void>
  addCollectionHistoryEntries(entries: CollectionHistoryEntry[]): Promise<void>
  listCollectionHistory(itemKey: string, limit?: number): Promise<CollectionHistoryEntry[]>
  listAllCollectionHistory(): Promise<CollectionHistoryEntry[]>
  markCollectionHistorySynced(itemKey: string): Promise<void>
}

function normalizeDbCard(row: Record<string, unknown>): CatalogCard {
  const rawJson = typeof row.raw_json === 'string' ? row.raw_json : '{}'
  const raw = JSON.parse(rawJson) as { image?: string; images?: { small?: string; large?: string }; set?: { name?: string } }
  const imageBase = raw.image
  const language = typeof row.language_code === 'string' ? row.language_code : 'en'
  const storedId = String(row.source_id)
  const idPrefix = `${language}:`
  return {
    id: storedId.startsWith(idPrefix) ? storedId.slice(idPrefix.length) : storedId,
    name: String(row.name ?? 'Nome indisponivel'),
    originalName: typeof row.original_name === 'string' ? row.original_name : String(row.name ?? 'Nome indisponivel'),
    localNumber: String(row.card_number ?? ''),
    rarity: typeof row.rarity === 'string' && row.rarity ? row.rarity : undefined,
    hp: typeof row.hp === 'number' ? row.hp : undefined,
    types: [],
    setId: typeof row.set_code === 'string' ? row.set_code : undefined,
    setName: raw.set?.name,
    language,
    imageSmall: raw.images?.small ?? (imageBase ? `${imageBase}/low.webp` : undefined),
    imageLarge: raw.images?.large ?? (imageBase ? `${imageBase}/high.webp` : undefined),
    source: String(row.source_name) === 'pokemon-tcg' ? 'pokemon-tcg' : 'tcgdex',
    subtypes: [],
    nationalPokedexNumbers: [],
    evolvesTo: [],
    abilities: [],
    attacks: [],
    weaknesses: [],
    resistances: [],
    raw,
  }
}

function normalizeCollectionRow(row: Record<string, unknown>): UserCollectionItem {
  return {
    key: String(row.item_key),
    source: String(row.source_name) as CatalogCard['source'],
    cardId: String(row.card_id),
    language: String(row.language_code),
    name: String(row.name),
    imageSmall: typeof row.image_small === 'string' ? row.image_small : undefined,
    setName: typeof row.set_name === 'string' ? row.set_name : undefined,
    cardNumber: String(row.card_number),
    rarity: typeof row.rarity === 'string' ? row.rarity : undefined,
    types: parseCollectionTypes(row.types_json),
    quantity: Number(row.quantity),
    condition: String(row.condition) as UserCollectionItem['condition'],
    finish: String(row.finish),
    acquiredAt: typeof row.acquired_at === 'string' ? row.acquired_at : undefined,
    purchasePrice: typeof row.purchase_price === 'number' ? row.purchase_price : undefined,
    purchaseCurrency: typeof row.purchase_currency === 'string'
      ? row.purchase_currency as UserCollectionItem['purchaseCurrency']
      : undefined,
    storageLocation: typeof row.storage_location === 'string' ? row.storage_location : undefined,
    notes: typeof row.notes === 'string' ? row.notes : undefined,
    category: typeof row.category === 'string' ? row.category : undefined,
    updatedAt: String(row.updated_at),
  }
}

function parseCollectionTypes(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || !value) return undefined
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('Os tipos de carta salvos na coleção estão inválidos')
  const types: string[] = []
  for (const type of parsed) {
    if (typeof type !== 'string') throw new Error('Os tipos de carta salvos na coleção estão inválidos')
    types.push(type)
  }
  return types
}

function normalizeIndexedCollectionItem(item: UserCollectionItem): UserCollectionItem {
  return { ...item, rarity: item.rarity || undefined }
}

function storedCardId(card: CatalogCard) {
  return card.source === 'tcgdex' ? `${card.language}:${card.id}` : card.id
}

function setNameFromRaw(rawJson: unknown, fallback: string) {
  if (typeof rawJson !== 'string') return fallback
  const raw = JSON.parse(rawJson) as { set?: { name?: unknown } }
  return typeof raw.set?.name === 'string' ? raw.set.name : fallback
}

function sortSetSummaries(summaries: CatalogSetSummary[]) {
  return summaries.sort((left, right) => (
    left.language.localeCompare(right.language)
    || left.setName.localeCompare(right.setName)
    || left.setId.localeCompare(right.setId)
  ))
}

function priceHistoryCardId(card: CardReference) {
  return `${card.language}:${card.id}`
}

class NativeSqliteAdapter implements DatabaseAdapter {
  private connection = new SQLiteConnection(CapacitorSQLite)
  private dbName = 'pokedex_tcg.db'
  private database: Awaited<ReturnType<SQLiteConnection['createConnection']>> | null = null

  async initialize() {
    const consistency = await this.connection.checkConnectionsConsistency()
    const hasConnection = (await this.connection.isConnection(this.dbName, false)).result
    if (consistency.result && hasConnection) {
      this.database = await this.connection.retrieveConnection(this.dbName, false)
    } else {
      this.database = await this.connection.createConnection(this.dbName, false, 'no-encryption', 1, false)
    }
    await this.database.open()

    await this.database.execute(`CREATE TABLE IF NOT EXISTS collection_items (
      item_key TEXT PRIMARY KEY,
      source_name TEXT NOT NULL,
      card_id TEXT NOT NULL,
      language_code TEXT NOT NULL DEFAULT 'en',
      name TEXT NOT NULL,
      image_small TEXT,
      set_name TEXT,
      card_number TEXT NOT NULL,
      rarity TEXT,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      condition TEXT NOT NULL,
      finish TEXT NOT NULL,
      acquired_at TEXT,
      purchase_price REAL,
      purchase_currency TEXT,
      storage_location TEXT,
      notes TEXT,
      types_json TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(source_name, card_id, language_code)
    )`)
    const collectionColumns = await this.database.query('PRAGMA table_info(collection_items)')
    if (!(collectionColumns.values ?? []).some((column) => column.name === 'category')) {
      await this.database.execute('ALTER TABLE collection_items ADD COLUMN category TEXT')
    }
    if (!(collectionColumns.values ?? []).some((column) => column.name === 'types_json')) {
      await this.database.execute('ALTER TABLE collection_items ADD COLUMN types_json TEXT')
    }
    for (const statement of migrations) await this.database.execute(statement)
    await this.database.execute(
      `UPDATE cards SET source_id = COALESCE(language_code, 'en') || ':' || source_id
       WHERE source_name = 'tcgdex' AND instr(source_id, ':') = 0`,
    )
    await this.database.execute(
      `UPDATE cards
       SET id = source_name || ':' || COALESCE(language_code, 'en') || ':' ||
         substr(source_id, instr(source_id, ':') + 1)
       WHERE source_name = 'tcgdex' AND instr(source_id, ':') > 0
         AND id = source_name || ':' || substr(source_id, instr(source_id, ':') + 1)`,
    )
    await this.database.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)')
    await this.database.run('INSERT OR IGNORE INTO schema_migrations(version) VALUES (?)', [schemaVersion])
  }

  private getDb() {
    if (!this.database) throw new Error('Banco de dados nao inicializado')
    return this.database
  }

  async saveCards(cards: CatalogCard[], onProgress?: (saved: number, total: number) => void) {
    const db = this.getDb()
    const sql = `INSERT INTO cards (
      id, source_id, source_name, name, original_name, card_number, set_code, language_code,
      rarity, hp, raw_json, first_seen_at, last_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source_name, source_id) DO UPDATE SET
      name = excluded.name,
      original_name = excluded.original_name,
      card_number = excluded.card_number,
      set_code = excluded.set_code,
      language_code = excluded.language_code,
      rarity = excluded.rarity,
      hp = excluded.hp,
      raw_json = excluded.raw_json,
      last_updated_at = excluded.last_updated_at
    WHERE cards.name IS NOT excluded.name
      OR cards.original_name IS NOT excluded.original_name
      OR cards.card_number IS NOT excluded.card_number
      OR cards.set_code IS NOT excluded.set_code
      OR cards.language_code IS NOT excluded.language_code
      OR cards.rarity IS NOT excluded.rarity
      OR cards.hp IS NOT excluded.hp
      OR cards.raw_json IS NOT excluded.raw_json`

    const now = new Date().toISOString()
    const batchSize = 400
    for (let offset = 0; offset < cards.length; offset += batchSize) {
      const batch = cards.slice(offset, offset + batchSize)
      const set = batch.map((card) => ({
        statement: sql,
        values: [
          `${card.source}:${card.language}:${card.id}`,
          storedCardId(card),
          card.source,
          card.name,
          card.originalName ?? card.name,
          card.localNumber,
          card.setId ?? null,
          card.language,
          card.rarity ?? null,
          card.hp ?? null,
          JSON.stringify(card.raw),
          now,
          now,
        ],
      }))
      await db.executeSet(set)
      onProgress?.(Math.min(offset + batch.length, cards.length), cards.length)
    }
  }

  async searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage | 'all'): Promise<CardSearchResult> {
    const db = this.getDb()
    const pattern = `%${query.trim()}%`
    const numericQuery = /^\d+$/.test(query.trim()) ? Number(query.trim()) : undefined
    const languageClause = language === 'all' ? '' : 'language_code = ? AND '
    const where = query.trim()
      ? `WHERE ${languageClause}(
          name LIKE ? COLLATE NOCASE OR card_number LIKE ? COLLATE NOCASE OR set_code LIKE ? COLLATE NOCASE
          ${numericQuery === undefined ? '' : 'OR CAST(card_number AS INTEGER) = ?'}
        )`
      : language === 'all' ? '' : 'WHERE language_code = ?'
    const values = query.trim()
      ? numericQuery === undefined
        ? language === 'all' ? [pattern, pattern, pattern] : [language, pattern, pattern, pattern]
        : language === 'all'
          ? [pattern, pattern, pattern, numericQuery]
          : [language, pattern, pattern, pattern, numericQuery]
      : language === 'all' ? [] : [language]
    const countResult = await db.query(`SELECT COUNT(*) AS count FROM cards ${where}`, values)
    const totalCount = Number(countResult.values?.[0]?.count ?? 0)
    const result = await db.query(
      `SELECT source_id, source_name, name, original_name, card_number, set_code, language_code, rarity, hp, raw_json
       FROM cards ${where}
       ORDER BY name COLLATE NOCASE
       LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    )
    return {
      cards: (result.values ?? []).map((row) => normalizeDbCard(row)),
      page,
      pageSize,
      totalCount,
      source: 'tcgdex',
    }
  }

  async countCards(language: CatalogLanguage | 'all') {
    const result = language === 'all'
      ? await this.getDb().query('SELECT COUNT(*) AS count FROM cards')
      : await this.getDb().query('SELECT COUNT(*) AS count FROM cards WHERE language_code = ?', [language])
    return Number(result.values?.[0]?.count ?? 0)
  }

  async listCatalogSets(language: CatalogLanguage | 'all') {
    const where = language === 'all' ? '' : 'AND language_code = ?'
    const values = language === 'all' ? [] : [language]
    const result = await this.getDb().query(
      `SELECT source_name, language_code, set_code, COUNT(*) AS total_count, MIN(raw_json) AS sample_json
       FROM cards
       WHERE set_code IS NOT NULL ${where}
       GROUP BY source_name, language_code, set_code`,
      values,
    )
    return sortSetSummaries((result.values ?? []).map((row) => {
      const setId = String(row.set_code)
      return {
        source: String(row.source_name) === 'pokemon-tcg' ? 'pokemon-tcg' : 'tcgdex',
        setId,
        setName: setNameFromRaw(row.sample_json, setId),
        language: String(row.language_code),
        totalCards: Number(row.total_count),
      }
    }))
  }

  async getCatalogStorageSummary(language: CatalogLanguage): Promise<CatalogStorageSummary> {
    const result = await this.getDb().query(
      `SELECT COUNT(*) AS card_count, COUNT(DISTINCT set_code) AS set_count
       FROM cards WHERE source_name = 'tcgdex' AND language_code = ?`,
      [language],
    )
    const row = result.values?.[0]
    return {
      cardCount: Number(row?.card_count ?? 0),
      setCount: Number(row?.set_count ?? 0),
    }
  }

  async removeCatalogLanguage(language: CatalogLanguage) {
    await this.getDb().run(
      "DELETE FROM cards WHERE source_name = 'tcgdex' AND language_code = ?",
      [language],
    )
  }

  async listCardsInSet(source: CatalogCard['source'], setId: string, language: CatalogLanguage) {
    const result = await this.getDb().query(
      `SELECT source_id, source_name, name, original_name, card_number, set_code, language_code, rarity, hp, raw_json
       FROM cards
       WHERE source_name = ? AND set_code = ? AND language_code = ?
       ORDER BY card_number COLLATE NOCASE, name COLLATE NOCASE`,
      [source, setId, language],
    )
    return (result.values ?? []).map((row) => normalizeDbCard(row))
  }

  async getPrintings(source: CatalogCard['source'], id: string) {
    const result = await this.getDb().query(
      `SELECT source_id, source_name, name, original_name, card_number, set_code, language_code, rarity, hp, raw_json
       FROM cards WHERE source_name = ? AND (
         (source_name = 'tcgdex' AND substr(source_id, instr(source_id, ':') + 1) = ?)
         OR (source_name != 'tcgdex' AND source_id = ?)
       ) ORDER BY language_code`,
      [source, id, id],
    )
    return (result.values ?? []).map((row) => normalizeDbCard(row))
  }

  async savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]) {
    const db = this.getDb()
    const cardId = priceHistoryCardId(card)
    for (const entry of entries) {
      const recent = await db.query(
        `SELECT id FROM price_history
         WHERE source_name = ? AND card_id = ? AND market_source = ? AND price_kind = ? AND currency = ?
           AND substr(fetched_at, 1, 10) = substr(?, 1, 10) AND amount = ?
         LIMIT 1`,
        [card.source, cardId, entry.marketSource, entry.label, entry.currency, entry.fetchedAt, entry.amount],
      )
      if ((recent.values?.length ?? 0) > 0) continue
      await db.run(
        `INSERT INTO price_history (
          source_name, card_id, market_source, price_kind, amount, currency, observed_at, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [card.source, cardId, entry.marketSource, entry.label, entry.amount, entry.currency, entry.observedAt ?? null, entry.fetchedAt],
      )
      await db.run(
        `DELETE FROM price_history
         WHERE source_name = ? AND card_id = ? AND market_source = ? AND price_kind = ? AND currency = ?
           AND id NOT IN (
             SELECT id FROM price_history
             WHERE source_name = ? AND card_id = ? AND market_source = ? AND price_kind = ? AND currency = ?
             ORDER BY fetched_at DESC LIMIT 52
           )`,
        [card.source, cardId, entry.marketSource, entry.label, entry.currency, card.source, cardId, entry.marketSource, entry.label, entry.currency],
      )
    }
  }

  async getPriceHistory(card: CardReference) {
    const result = await this.getDb().query(
      `SELECT market_source, price_kind, amount, currency, observed_at, fetched_at
       FROM price_history WHERE source_name = ? AND card_id = ? ORDER BY fetched_at DESC LIMIT 500`,
      [card.source, priceHistoryCardId(card)],
    )
    return (result.values ?? []).map((row) => ({
      marketSource: String(row.market_source),
      label: String(row.price_kind),
      amount: Number(row.amount),
      currency: String(row.currency) as PriceHistoryEntry['currency'],
      observedAt: typeof row.observed_at === 'string' ? row.observed_at : undefined,
      fetchedAt: String(row.fetched_at),
    }))
  }

  async listCollectionItems() {
    const result = await this.getDb().query(
      `SELECT item_key, source_name, card_id, language_code, name, image_small, set_name,
        card_number, rarity, quantity, condition, finish, acquired_at, purchase_price,
        purchase_currency, storage_location, notes, category, types_json, updated_at
       FROM collection_items ORDER BY updated_at DESC`,
    )
    return (result.values ?? []).map(normalizeCollectionRow)
  }

  async getCollectionItem(key: string) {
    const result = await this.getDb().query(
      `SELECT item_key, source_name, card_id, language_code, name, image_small, set_name,
        card_number, rarity, quantity, condition, finish, acquired_at, purchase_price,
        purchase_currency, storage_location, notes, category, types_json, updated_at
       FROM collection_items WHERE item_key = ? LIMIT 1`,
      [key],
    )
    const row = result.values?.[0]
    return row ? normalizeCollectionRow(row) : undefined
  }

  async searchCollectionItems(options: CollectionSearchOptions): Promise<CollectionSearchResult> {
    const db = this.getDb()
    const where: string[] = []
    const values: unknown[] = []
    if (options.condition && options.condition !== 'all') {
      where.push('condition = ?')
      values.push(options.condition)
    }
    if (options.language && options.language !== 'all') {
      where.push('language_code = ?')
      values.push(options.language)
    }
    if (options.rarity && options.rarity !== 'all') {
      where.push('rarity = ?')
      values.push(options.rarity)
    }
    if (options.type && options.type !== 'all') {
      where.push('types_json LIKE ?')
      values.push(`%"${options.type}"%`)
    }
    if (options.setName && options.setName !== 'all') {
      where.push('set_name = ?')
      values.push(options.setName)
    }
    if (options.category && options.category !== 'all') {
      where.push('category = ?')
      values.push(options.category)
    }
    if (options.finish && options.finish !== 'all') {
      where.push('finish = ?')
      values.push(options.finish)
    }
    if (options.duplicatesOnly) where.push('quantity > 1')
    if (options.purchasePriceMissing) where.push('purchase_price IS NULL')
    const search = (options.query ?? '').trim()
    if (search) {
      const pattern = `%${search}%`
      where.push(`(name LIKE ? COLLATE NOCASE OR set_name LIKE ? COLLATE NOCASE
        OR card_number LIKE ? COLLATE NOCASE OR rarity LIKE ? COLLATE NOCASE
        OR category LIKE ? COLLATE NOCASE OR notes LIKE ? COLLATE NOCASE)`)
      values.push(pattern, pattern, pattern, pattern, pattern, pattern)
    }
    const sort = options.sort ?? 'recent'
    const cursor = normalizeCollectionSearchCursor(options.cursor, sort)
    if (cursor) {
      if (sort === 'name') {
        where.push('(name COLLATE NOCASE > ? OR (name COLLATE NOCASE = ? AND item_key > ?))')
        values.push(cursor.value, cursor.value, cursor.key)
      } else if (sort === 'rarity') {
        where.push(`(COALESCE(rarity, '') COLLATE NOCASE > ?
          OR (COALESCE(rarity, '') COLLATE NOCASE = ? AND item_key > ?))`)
        values.push(cursor.value, cursor.value, cursor.key)
      } else if (sort === 'quantity') {
        where.push('(quantity < ? OR (quantity = ? AND item_key < ?))')
        values.push(cursor.value, cursor.value, cursor.key)
      } else {
        where.push('(updated_at < ? OR (updated_at = ? AND item_key < ?))')
        values.push(cursor.value, cursor.value, cursor.key)
      }
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const orderBy = sort === 'name'
      ? 'name COLLATE NOCASE ASC, item_key ASC'
      : sort === 'rarity'
        ? "COALESCE(rarity, '') COLLATE NOCASE ASC, item_key ASC"
        : sort === 'quantity'
          ? 'quantity DESC, item_key DESC'
          : 'updated_at DESC, item_key DESC'
    const pageSize = Math.min(Math.max(1, options.pageSize), 100)
    const result = await db.query(
      `SELECT item_key, source_name, card_id, language_code, name, image_small, set_name,
        card_number, rarity, quantity, condition, finish, acquired_at, purchase_price,
        purchase_currency, storage_location, notes, category, types_json, updated_at
       FROM collection_items ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ?`,
      [...values, pageSize + 1],
    )
    const rows = (result.values ?? []).map(normalizeCollectionRow)
    const hasMore = rows.length > pageSize
    const items = rows.slice(0, pageSize)
    return {
      items,
      pageSize,
      hasMore,
      ...(hasMore ? { nextCursor: createCollectionSearchCursor(items[items.length - 1], sort) } : {}),
    }
  }

  async getCollectionSummary(): Promise<CollectionSummary> {
    const db = this.getDb()
    const totals = await db.query(
      `SELECT COUNT(*) AS unique_count,
        COALESCE(SUM(quantity), 0) AS total_quantity,
        COALESCE(SUM(CASE WHEN quantity > 1 THEN quantity - 1 ELSE 0 END), 0) AS duplicate_quantity
       FROM collection_items`,
    )
    const invested = await db.query(
      `SELECT purchase_currency, COALESCE(SUM(purchase_price * quantity), 0) AS amount
       FROM collection_items
       WHERE purchase_price IS NOT NULL AND purchase_currency IS NOT NULL
       GROUP BY purchase_currency`,
    )
    const languages = await db.query(
      `SELECT DISTINCT language_code FROM collection_items ORDER BY language_code`,
    )
    const rarities = await db.query(
      `SELECT DISTINCT rarity FROM collection_items WHERE rarity IS NOT NULL AND rarity <> '' ORDER BY rarity COLLATE NOCASE`,
    )
    const categories = await db.query(
      `SELECT DISTINCT category FROM collection_items WHERE category IS NOT NULL AND category <> '' ORDER BY category COLLATE NOCASE`,
    )
    const types = await db.query(
      `SELECT DISTINCT types_json FROM collection_items WHERE types_json IS NOT NULL AND types_json <> ''`,
    )
    const setNames = await db.query(
      `SELECT DISTINCT set_name FROM collection_items WHERE set_name IS NOT NULL AND set_name <> '' ORDER BY set_name COLLATE NOCASE`,
    )
    const finishes = await db.query(
      `SELECT DISTINCT finish FROM collection_items WHERE finish <> '' ORDER BY finish COLLATE NOCASE`,
    )
    const investedByCurrency: Record<string, number> = {}
    for (const row of invested.values ?? []) {
      investedByCurrency[String(row.purchase_currency)] = Number(row.amount)
    }
    return {
      uniqueCount: Number(totals.values?.[0]?.unique_count ?? 0),
      totalQuantity: Number(totals.values?.[0]?.total_quantity ?? 0),
      duplicateQuantity: Number(totals.values?.[0]?.duplicate_quantity ?? 0),
      investedByCurrency,
      languages: (languages.values ?? []).map((row) => String(row.language_code)),
      rarities: (rarities.values ?? []).map((row) => String(row.rarity)),
      categories: (categories.values ?? []).map((row) => String(row.category)),
      types: [...new Set((types.values ?? []).flatMap((row) => {
        return parseCollectionTypes(row.types_json) ?? []
      }))].sort((left, right) => left.localeCompare(right)),
      setNames: (setNames.values ?? []).map((row) => String(row.set_name)),
      finishes: (finishes.values ?? []).map((row) => String(row.finish)),
    }
  }

  async upsertCollectionItems(items: UserCollectionItem[]) {
    if (items.length === 0) return
    const db = this.getDb()
    const sql = `INSERT INTO collection_items (
      item_key, source_name, card_id, language_code, name, image_small, set_name, card_number,
      rarity, quantity, condition, finish, acquired_at, purchase_price, purchase_currency,
      storage_location, notes, category, types_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_key) DO UPDATE SET
      name = excluded.name, image_small = excluded.image_small, set_name = excluded.set_name,
      card_number = excluded.card_number, rarity = excluded.rarity, quantity = excluded.quantity,
      condition = excluded.condition, finish = excluded.finish, acquired_at = excluded.acquired_at,
      purchase_price = excluded.purchase_price, purchase_currency = excluded.purchase_currency,
      storage_location = excluded.storage_location, notes = excluded.notes, category = excluded.category,
      types_json = excluded.types_json, updated_at = excluded.updated_at`
    await db.executeSet(items.map((item) => ({
      statement: sql,
      values: [
        item.key, item.source, item.cardId, item.language ?? 'en', item.name, item.imageSmall ?? null,
        item.setName ?? null, item.cardNumber, item.rarity ?? null, item.quantity, item.condition,
        item.finish, item.acquiredAt ?? null, item.purchasePrice ?? null, item.purchaseCurrency ?? null,
        item.storageLocation ?? null,         item.notes ?? null, item.category ?? null, item.types ? JSON.stringify(item.types) : null, item.updatedAt,
      ],
    })))
  }

  async removeCollectionItem(key: string) {
    await this.getDb().run('DELETE FROM collection_items WHERE item_key = ?', [key])
  }

  async listCollectionSyncChanges() {
    const result = await this.getDb().query(
      'SELECT item_key, updated_at, deleted, item_json FROM collection_sync_outbox',
    )
    return (result.values ?? []).map((row) => ({
      key: String(row.item_key),
      updatedAt: String(row.updated_at),
      deleted: Number(row.deleted) === 1,
      item: typeof row.item_json === 'string' ? JSON.parse(row.item_json) as UserCollectionItem : undefined,
    }))
  }

  async queueCollectionSyncChanges(changes: CollectionSyncChange[]) {
    if (changes.length === 0) return
    const sql = `INSERT INTO collection_sync_outbox (item_key, updated_at, deleted, item_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(item_key) DO UPDATE SET
        updated_at = excluded.updated_at,
        deleted = excluded.deleted,
        item_json = excluded.item_json
      WHERE excluded.updated_at >= collection_sync_outbox.updated_at`
    await this.getDb().executeSet(changes.map((change) => ({
      statement: sql,
      values: [change.key, change.updatedAt, change.deleted ? 1 : 0, change.item ? JSON.stringify(change.item) : null],
    })))
  }

  async removeCollectionSyncChange(key: string, expectedUpdatedAt: string) {
    await this.getDb().run(
      'DELETE FROM collection_sync_outbox WHERE item_key = ? AND updated_at = ?',
      [key, expectedUpdatedAt],
    )
  }

  async addCollectionHistoryEntries(entries: CollectionHistoryEntry[]) {
    if (entries.length === 0) return
    const db = this.getDb()
    await db.executeSet(entries.map((entry) => ({
      statement: `INSERT OR IGNORE INTO collection_history
        (id, item_key, name, action, origin, sync_state, changed_at, snapshot_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      values: [
        entry.id,
        entry.itemKey,
        entry.name,
        entry.action,
        entry.origin,
        entry.syncState,
        entry.changedAt,
        JSON.stringify(entry.snapshot),
      ],
    })))
    await db.run('DELETE FROM collection_history WHERE id NOT IN (SELECT id FROM collection_history ORDER BY changed_at DESC LIMIT 1000)')
  }

  async listCollectionHistory(itemKey: string, limit = 100) {
    const result = await this.getDb().query(
      `SELECT id, item_key, name, action, origin, sync_state, changed_at, snapshot_json
       FROM collection_history WHERE item_key = ? ORDER BY changed_at DESC LIMIT ?`,
      [itemKey, Math.min(Math.max(1, limit), 1000)],
    )
    return (result.values ?? []).map((row) => ({
      id: String(row.id),
      itemKey: String(row.item_key),
      name: String(row.name),
      action: String(row.action) as CollectionHistoryEntry['action'],
      origin: String(row.origin) as CollectionHistoryEntry['origin'],
      syncState: String(row.sync_state) as CollectionHistoryEntry['syncState'],
      changedAt: String(row.changed_at),
      snapshot: JSON.parse(String(row.snapshot_json)) as CollectionHistoryEntry['snapshot'],
    }))
  }

  async listAllCollectionHistory() {
    const result = await this.getDb().query(
      `SELECT id, item_key, name, action, origin, sync_state, changed_at, snapshot_json
       FROM collection_history ORDER BY changed_at DESC LIMIT 1000`,
    )
    return (result.values ?? []).map((row) => ({
      id: String(row.id),
      itemKey: String(row.item_key),
      name: String(row.name),
      action: String(row.action) as CollectionHistoryEntry['action'],
      origin: String(row.origin) as CollectionHistoryEntry['origin'],
      syncState: String(row.sync_state) as CollectionHistoryEntry['syncState'],
      changedAt: String(row.changed_at),
      snapshot: JSON.parse(String(row.snapshot_json)) as CollectionHistoryEntry['snapshot'],
    }))
  }

  async markCollectionHistorySynced(itemKey: string) {
    await this.getDb().run(
      "UPDATE collection_history SET sync_state = 'synced' WHERE item_key = ? AND sync_state IN ('local', 'pending')",
      [itemKey],
    )
  }
}

interface IndexedPriceHistoryEntry extends PriceHistoryEntry {
  key: string
  cardKey: string
}

class WebStorageAdapter implements DatabaseAdapter {
  private database: IDBDatabase | null = null

  async initialize() {
    this.database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('pokedex-tcg', 12)
      let blockedTimer: number | undefined
      const clearBlockedTimer = () => {
        if (blockedTimer !== undefined) window.clearTimeout(blockedTimer)
      }
      request.onupgradeneeded = (event) => {
        const database = request.result
        if (!database.objectStoreNames.contains('metadata')) database.createObjectStore('metadata')
        if (!database.objectStoreNames.contains('cards')) {
          const store = database.createObjectStore('cards', { keyPath: 'dbId' })
          store.createIndex('name', 'name')
          store.createIndex('number', 'localNumber')
          store.createIndex('setId', 'setId')
          store.createIndex('rarity', 'rarity')
          store.createIndex('language', 'language')
          store.createIndex('language-name', ['language', 'name'])
          store.createIndex('sourceCardId', ['source', 'id'])
        } else {
          const store = request.transaction?.objectStore('cards')
          if (store && !store.indexNames.contains('setId')) store.createIndex('setId', 'setId')
          if (store && !store.indexNames.contains('language')) store.createIndex('language', 'language')
          if (store && !store.indexNames.contains('language-name')) {
            store.createIndex('language-name', ['language', 'name'])
          }
          if (store && !store.indexNames.contains('sourceCardId')) store.createIndex('sourceCardId', ['source', 'id'])
        }
        if (!database.objectStoreNames.contains('image-overrides')) {
          database.createObjectStore('image-overrides', { keyPath: 'key' })
        }
        if (!database.objectStoreNames.contains('price-history')) {
          const store = database.createObjectStore('price-history', { keyPath: 'key' })
          store.createIndex('cardKey', 'cardKey')
        }
        if (!database.objectStoreNames.contains('collection-items')) {
          const store = database.createObjectStore('collection-items', { keyPath: 'key' })
          store.createIndex('updatedAt', 'updatedAt')
          store.createIndex('setName', 'setName')
          store.createIndex('language', 'language')
          store.createIndex('name', 'name')
          store.createIndex('rarity', 'rarity')
          store.createIndex('quantity', 'quantity')
          store.createIndex('condition', 'condition')
          store.createIndex('category', 'category')
        } else {
          const store = request.transaction?.objectStore('collection-items')
          if (store && !store.indexNames.contains('name')) store.createIndex('name', 'name')
          if (store && !store.indexNames.contains('rarity')) store.createIndex('rarity', 'rarity')
          if (store && !store.indexNames.contains('quantity')) store.createIndex('quantity', 'quantity')
          if (store && !store.indexNames.contains('condition')) store.createIndex('condition', 'condition')
          if (store && !store.indexNames.contains('category')) store.createIndex('category', 'category')
        }
        const collectionStore = request.transaction?.objectStore('collection-items')
        const collectionSortIndexes: Array<[string, string[]]> = [
          ['sortName', ['name', 'key']],
          ['sortRarity', ['rarity', 'key']],
          ['sortQuantity', ['quantity', 'key']],
          ['sortRecent', ['updatedAt', 'key']],
        ]
        for (const [name, keyPath] of collectionSortIndexes) {
          if (collectionStore && !collectionStore.indexNames.contains(name)) {
            collectionStore.createIndex(name, keyPath)
          }
        }
        if ((event as IDBVersionChangeEvent).oldVersion < 10) {
          const rarityRequest = collectionStore?.openCursor()
          if (rarityRequest) {
            rarityRequest.onsuccess = () => {
              const cursor = rarityRequest.result
              if (!cursor) return
              const item = cursor.value as UserCollectionItem
              if (typeof item.rarity !== 'string') cursor.update({ ...item, rarity: '' })
              cursor.continue()
            }
          }
        }
        if (!database.objectStoreNames.contains('collection-sync-outbox')) {
          database.createObjectStore('collection-sync-outbox', { keyPath: 'key' })
        }
        if (!database.objectStoreNames.contains('collection-history')) {
          const store = database.createObjectStore('collection-history', { keyPath: 'id' })
          store.createIndex('itemKey', 'itemKey')
          store.createIndex('changedAt', 'changedAt')
        }
        if (!database.objectStoreNames.contains('profile-media')) {
          database.createObjectStore('profile-media', { keyPath: 'key' })
        }
        if ((event as IDBVersionChangeEvent).oldVersion < 4) {
          const store = request.transaction?.objectStore('cards')
          const cursorRequest = store?.openCursor()
          if (cursorRequest) {
            cursorRequest.onsuccess = () => {
              const cursor = cursorRequest.result
              if (!cursor) return
              const card = cursor.value as IndexedCard
              const dbId = `${card.source}:${card.language || 'en'}:${card.id}`
              if (card.dbId !== dbId) {
                cursor.delete()
                store?.put({ ...card, dbId })
              }
              cursor.continue()
            }
          }
        }
      }
      request.onsuccess = () => {
        clearBlockedTimer()
        this.database = request.result
        this.database.onversionchange = () => this.database?.close()
        resolve(request.result)
      }
      request.onerror = () => {
        clearBlockedTimer()
        reject(request.error)
      }
      request.onblocked = () => {
        if (blockedTimer === undefined) {
          blockedTimer = window.setTimeout(
            () => reject(new Error('Feche outras abas do Pokedex TCG para concluir a atualizacao do banco local')),
            10000,
          )
        }
      }
    })
  }

  private getDb() {
    if (!this.database) throw new Error('Banco de dados web nao inicializado')
    return this.database
  }

  async saveCards(cards: CatalogCard[], onProgress?: (processed: number, total: number) => void) {
    const db = this.getDb()
    const batchSize = 500
    for (let offset = 0; offset < cards.length; offset += batchSize) {
      const batch = cards.slice(offset, offset + batchSize)
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('cards', 'readwrite')
        const store = transaction.objectStore('cards')
        batch.forEach((card) => {
          const indexedCard = toIndexedCard(card)
          const request = store.get(indexedCard.dbId)
          request.onsuccess = () => {
            const previous = request.result as IndexedCard | undefined
            if (hasCatalogCardChanged(previous, indexedCard)) store.put(indexedCard)
          }
        })
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error ?? new Error('Gravacao do catalogo foi cancelada'))
      })
      onProgress?.(Math.min(offset + batch.length, cards.length), cards.length)
    }
  }

  async searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage | 'all'): Promise<CardSearchResult> {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const numericQuery = /^\d+$/.test(normalizedQuery)
      ? normalizedQuery.replace(/^0+(?=\d)/, '')
      : undefined
    const start = (page - 1) * pageSize
    return new Promise<CardSearchResult>((resolve, reject) => {
      const transaction = this.getDb().transaction('cards', 'readonly')
      const store = transaction.objectStore('cards')
      const request = language === 'all'
        ? store.index('name').openCursor()
        : store.index('language-name').openCursor(IDBKeyRange.bound([language], [language, []]))
      const matchingCards: CatalogCard[] = []
      let totalCount = 0
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const card = cursor.value as IndexedCard
        const matchesLanguage = language === 'all' || card.language === language
        const matchesQuery = !normalizedQuery
          || card.name.toLocaleLowerCase().includes(normalizedQuery)
          || card.localNumber.toLocaleLowerCase().includes(normalizedQuery)
          || (numericQuery !== undefined && card.localNumber.split('/')[0].replace(/^0+(?=\d)/, '') === numericQuery)
          || card.setId?.toLocaleLowerCase().includes(normalizedQuery)
        if (matchesLanguage && matchesQuery) {
          if (totalCount >= start && totalCount < start + pageSize) matchingCards.push(card)
          totalCount += 1
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('A busca no catálogo foi cancelada'))
      transaction.oncomplete = () => resolve({
        cards: matchingCards,
        page,
        pageSize,
        totalCount,
        source: 'tcgdex',
      })
    })
  }

  async countCards(language: CatalogLanguage | 'all') {
    return new Promise<number>((resolve, reject) => {
      const store = this.getDb().transaction('cards', 'readonly').objectStore('cards')
      const request = language === 'all' ? store.count() : store.index('language').count(language)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async listCatalogSets(language: CatalogLanguage | 'all') {
    return new Promise<CatalogSetSummary[]>((resolve, reject) => {
      const transaction = this.getDb().transaction('cards', 'readonly')
      const store = transaction.objectStore('cards')
      const request = language === 'all'
        ? store.openCursor()
        : store.index('language').openCursor(language)
      const summaries = new Map<string, CatalogSetSummary>()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const card = cursor.value as IndexedCard
        if (card.setId) {
          const key = `${card.source}:${card.language}:${card.setId}`
          const summary = summaries.get(key)
          if (summary) summary.totalCards += 1
          else summaries.set(key, {
            source: card.source,
            setId: card.setId,
            setName: card.setName ?? card.setId,
            language: card.language,
            totalCards: 1,
          })
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('A leitura das coleções do catálogo foi cancelada'))
      transaction.oncomplete = () => resolve(sortSetSummaries([...summaries.values()]))
    })
  }

  async getCatalogStorageSummary(language: CatalogLanguage): Promise<CatalogStorageSummary> {
    return new Promise<CatalogStorageSummary>((resolve, reject) => {
      const transaction = this.getDb().transaction('cards', 'readonly')
      const request = transaction.objectStore('cards').index('language').openCursor(language)
      let cardCount = 0
      const setIds = new Set<string>()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const card = cursor.value as IndexedCard
        if (card.source === 'tcgdex') {
          cardCount += 1
          if (card.setId) setIds.add(card.setId)
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Leitura do armazenamento offline foi cancelada'))
      transaction.oncomplete = () => resolve({ cardCount, setCount: setIds.size })
    })
  }

  async removeCatalogLanguage(language: CatalogLanguage) {
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('cards', 'readwrite')
      const request = transaction.objectStore('cards').index('language').openCursor(language)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const card = cursor.value as IndexedCard
        if (card.source === 'tcgdex') cursor.delete()
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Remocao do catalogo offline foi cancelada'))
    })
  }

  async listCardsInSet(source: CatalogCard['source'], setId: string, language: CatalogLanguage) {
    return new Promise<CatalogCard[]>((resolve, reject) => {
      const request = this.getDb().transaction('cards', 'readonly')
        .objectStore('cards').index('setId').getAll(setId)
      request.onsuccess = () => {
        const cards = (request.result as IndexedCard[])
          .filter((card) => card.source === source && card.language === language)
          .sort((left, right) => left.localNumber.localeCompare(right.localNumber, undefined, { numeric: true }))
        resolve(cards)
      }
      request.onerror = () => reject(request.error)
    })
  }

  async getPrintings(source: CatalogCard['source'], id: string) {
    return new Promise<CatalogCard[]>((resolve, reject) => {
      const request = this.getDb().transaction('cards', 'readonly')
        .objectStore('cards').index('sourceCardId').getAll([source, id])
      request.onsuccess = () => resolve(request.result as CatalogCard[])
      request.onerror = () => reject(request.error)
    })
  }

  async savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]) {
    const database = this.getDb()
    const cardKey = `${card.source}:${priceHistoryCardId(card)}`
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('price-history', 'readwrite')
      const store = transaction.objectStore('price-history')
      entries.forEach((entry) => {
        const dateKey = entry.fetchedAt.slice(0, 10)
        const key = `${cardKey}:${entry.marketSource}:${entry.label}:${entry.currency}:${dateKey}`
        store.put({ ...entry, key, cardKey } satisfies IndexedPriceHistoryEntry)
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Gravacao do historico de precos foi cancelada'))
    })
  }

  async getPriceHistory(card: CardReference) {
    const cardKey = `${card.source}:${priceHistoryCardId(card)}`
    return new Promise<PriceHistoryEntry[]>((resolve, reject) => {
      const request = this.getDb().transaction('price-history', 'readonly')
        .objectStore('price-history').index('cardKey').getAll(cardKey)
      request.onsuccess = () => {
        const entries = request.result as IndexedPriceHistoryEntry[]
        resolve(entries.sort((left, right) => right.fetchedAt.localeCompare(left.fetchedAt)).slice(0, 500))
      }
      request.onerror = () => reject(request.error)
    })
  }

  async listCollectionItems() {
    return new Promise<UserCollectionItem[]>((resolve, reject) => {
      const request = this.getDb().transaction('collection-items', 'readonly')
        .objectStore('collection-items').index('updatedAt').openCursor(null, 'prev')
      const items: UserCollectionItem[] = []
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) {
          resolve(items)
          return
        }
        items.push(normalizeIndexedCollectionItem(cursor.value as UserCollectionItem))
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
    })
  }

  async getCollectionItem(key: string) {
    return new Promise<UserCollectionItem | undefined>((resolve, reject) => {
      const request = this.getDb().transaction('collection-items', 'readonly')
        .objectStore('collection-items').get(key)
      request.onsuccess = () => resolve(request.result
        ? normalizeIndexedCollectionItem(request.result as UserCollectionItem)
        : undefined)
      request.onerror = () => reject(request.error)
    })
  }

  async searchCollectionItems(options: CollectionSearchOptions): Promise<CollectionSearchResult> {
    const pageSize = Math.min(Math.max(1, options.pageSize), 100)
    const sort = options.sort ?? 'recent'
    const cursor = normalizeCollectionSearchCursor(options.cursor, sort)
    const normalizedQuery = (options.query ?? '').trim().toLocaleLowerCase()
    return new Promise<CollectionSearchResult>((resolve, reject) => {
      const transaction = this.getDb().transaction('collection-items', 'readonly')
      const store = transaction.objectStore('collection-items')
      const indexName = sort === 'name'
        ? 'sortName'
        : sort === 'rarity'
          ? 'sortRarity'
          : sort === 'quantity'
            ? 'sortQuantity'
            : 'sortRecent'
      const direction: IDBCursorDirection = sort === 'quantity' || sort === 'recent'
        ? 'prev'
        : 'next'
      const range = cursor
        ? direction === 'next'
          ? IDBKeyRange.lowerBound([cursor.value, cursor.key], true)
          : IDBKeyRange.upperBound([cursor.value, cursor.key], true)
        : null
      const request = store.index(indexName).openCursor(range, direction)
      const items: UserCollectionItem[] = []
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const item = normalizeIndexedCollectionItem(cursor.value as UserCollectionItem)
        const matchesCondition = !options.condition || options.condition === 'all' || item.condition === options.condition
        const matchesLanguage = !options.language || options.language === 'all' || (item.language ?? 'en') === options.language
        const matchesRarity = !options.rarity || options.rarity === 'all' || item.rarity === options.rarity
        const matchesType = !options.type || options.type === 'all' || item.types?.includes(options.type)
        const matchesSet = !options.setName || options.setName === 'all' || item.setName === options.setName
        const matchesCategory = !options.category || options.category === 'all' || item.category === options.category
        const matchesFinish = !options.finish || options.finish === 'all' || item.finish === options.finish
        const matchesDuplicates = !options.duplicatesOnly || item.quantity > 1
        const matchesPurchasePrice = !options.purchasePriceMissing || item.purchasePrice === undefined
        const matchesQuery = !normalizedQuery || [
          item.name, item.setName, item.cardNumber, item.rarity, item.category, item.notes,
        ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery))
        if (matchesCondition && matchesLanguage && matchesRarity && matchesType && matchesSet && matchesCategory && matchesFinish && matchesDuplicates && matchesPurchasePrice && matchesQuery) {
          items.push(item)
          if (items.length > pageSize) return
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('A busca da colecao foi cancelada'))
      transaction.oncomplete = () => {
        const hasMore = items.length > pageSize
        const pageItems = items.slice(0, pageSize)
        resolve({
          items: pageItems,
          pageSize,
          hasMore,
          ...(hasMore ? { nextCursor: createCollectionSearchCursor(pageItems[pageItems.length - 1], sort) } : {}),
        })
      }
    })
  }

  async getCollectionSummary(): Promise<CollectionSummary> {
    return new Promise<CollectionSummary>((resolve, reject) => {
      const transaction = this.getDb().transaction('collection-items', 'readonly')
      const request = transaction.objectStore('collection-items').openCursor()
      let uniqueCount = 0
      let totalQuantity = 0
      let duplicateQuantity = 0
      const investedByCurrency: Record<string, number> = {}
      const languages = new Set<string>()
      const rarities = new Set<string>()
      const categories = new Set<string>()
      const types = new Set<string>()
      const setNames = new Set<string>()
      const finishes = new Set<string>()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const item = normalizeIndexedCollectionItem(cursor.value as UserCollectionItem)
        uniqueCount += 1
        totalQuantity += item.quantity
        duplicateQuantity += Math.max(item.quantity - 1, 0)
        languages.add(item.language ?? 'en')
        if (item.rarity) rarities.add(item.rarity)
        if (item.category) categories.add(item.category)
        item.types?.forEach((type) => types.add(type))
        if (item.setName) setNames.add(item.setName)
        if (item.finish) finishes.add(item.finish)
        if (item.purchasePrice !== undefined && item.purchaseCurrency) {
          investedByCurrency[item.purchaseCurrency] =
            (investedByCurrency[item.purchaseCurrency] ?? 0) + item.purchasePrice * item.quantity
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Leitura do resumo da colecao foi cancelada'))
      transaction.oncomplete = () => resolve({
        uniqueCount,
        totalQuantity,
        duplicateQuantity,
        investedByCurrency,
        languages: [...languages].sort(),
        rarities: [...rarities].sort((left, right) => left.localeCompare(right)),
        categories: [...categories].sort((left, right) => left.localeCompare(right)),
        types: [...types].sort((left, right) => left.localeCompare(right)),
        setNames: [...setNames].sort((left, right) => left.localeCompare(right)),
        finishes: [...finishes].sort((left, right) => left.localeCompare(right)),
      })
    })
  }

  async upsertCollectionItems(items: UserCollectionItem[]) {
    if (items.length === 0) return
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-items', 'readwrite')
      const store = transaction.objectStore('collection-items')
      items.forEach((item) => store.put({ ...item, rarity: item.rarity ?? '' }))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Gravacao da colecao foi cancelada'))
    })
  }

  async removeCollectionItem(key: string) {
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-items', 'readwrite')
      transaction.objectStore('collection-items').delete(key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Remocao da carta foi cancelada'))
    })
  }

  async listCollectionSyncChanges() {
    return new Promise<CollectionSyncChange[]>((resolve, reject) => {
      const request = this.getDb().transaction('collection-sync-outbox', 'readonly')
        .objectStore('collection-sync-outbox').getAll()
      request.onsuccess = () => resolve(request.result as CollectionSyncChange[])
      request.onerror = () => reject(request.error)
    })
  }

  async queueCollectionSyncChanges(changes: CollectionSyncChange[]) {
    if (changes.length === 0) return
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-sync-outbox', 'readwrite')
      const store = transaction.objectStore('collection-sync-outbox')
      changes.forEach((change) => {
        const request = store.get(change.key)
        request.onsuccess = () => {
          const current = request.result as CollectionSyncChange | undefined
          if (!current || change.updatedAt >= current.updatedAt) store.put(change)
        }
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Fila de sincronizacao foi cancelada'))
    })
  }

  async removeCollectionSyncChange(key: string, expectedUpdatedAt: string) {
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-sync-outbox', 'readwrite')
      const store = transaction.objectStore('collection-sync-outbox')
      const request = store.get(key)
      request.onsuccess = () => {
        const current = request.result as CollectionSyncChange | undefined
        if (current?.updatedAt === expectedUpdatedAt) store.delete(key)
      }
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Fila de sincronizacao foi cancelada'))
    })
  }

  async addCollectionHistoryEntries(entries: CollectionHistoryEntry[]) {
    if (entries.length === 0) return
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-history', 'readwrite')
      const store = transaction.objectStore('collection-history')
      entries.forEach((entry) => store.put(entry))
      const count = store.count()
      count.onsuccess = () => {
        let excess = count.result - 1000
        if (excess <= 0) return
        const cursorRequest = store.index('changedAt').openCursor()
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result
          if (!cursor || excess <= 0) return
          cursor.delete()
          excess -= 1
          cursor.continue()
        }
      }
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Gravacao do historico da colecao foi cancelada'))
    })
  }

  async listCollectionHistory(itemKey: string, limit = 100) {
    return new Promise<CollectionHistoryEntry[]>((resolve, reject) => {
      const request = this.getDb().transaction('collection-history', 'readonly')
        .objectStore('collection-history').index('itemKey').getAll(itemKey)
      request.onsuccess = () => resolve((request.result as CollectionHistoryEntry[])
        .sort((left, right) => right.changedAt.localeCompare(left.changedAt))
        .slice(0, Math.min(Math.max(1, limit), 1000)))
      request.onerror = () => reject(request.error)
    })
  }

  async listAllCollectionHistory() {
    return new Promise<CollectionHistoryEntry[]>((resolve, reject) => {
      const transaction = this.getDb().transaction('collection-history', 'readonly')
      const request = transaction.objectStore('collection-history').index('changedAt').openCursor(null, 'prev')
      const entries: CollectionHistoryEntry[] = []
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor || entries.length >= 1000) return
        entries.push(cursor.value as CollectionHistoryEntry)
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.oncomplete = () => resolve(entries)
      transaction.onerror = () => reject(transaction.error)
    })
  }

  async markCollectionHistorySynced(itemKey: string) {
    const database = this.getDb()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collection-history', 'readwrite')
      const store = transaction.objectStore('collection-history')
      const request = store.index('itemKey').openCursor(itemKey)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const entry = cursor.value as CollectionHistoryEntry
        if (entry.syncState === 'local' || entry.syncState === 'pending') {
          cursor.update({ ...entry, syncState: 'synced' })
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Atualizacao do historico foi cancelada'))
    })
  }
}

class DatabaseService implements DatabaseAdapter {
  private adapter: DatabaseAdapter = Capacitor.isNativePlatform()
    ? new NativeSqliteAdapter()
    : new WebStorageAdapter()

  initialize() {
    return this.adapter.initialize()
  }

  saveCards(cards: CatalogCard[], onProgress?: (processed: number, total: number) => void) {
    return this.adapter.saveCards(cards, onProgress)
  }

  searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage | 'all' = 'en') {
    return this.adapter.searchCards(query, page, pageSize, language)
  }

  countCards(language: CatalogLanguage | 'all' = 'en') {
    return this.adapter.countCards(language)
  }

  listCatalogSets(language: CatalogLanguage | 'all' = 'all') {
    return this.adapter.listCatalogSets(language)
  }

  getCatalogStorageSummary(language: CatalogLanguage) {
    return this.adapter.getCatalogStorageSummary(language)
  }

  removeCatalogLanguage(language: CatalogLanguage) {
    return this.adapter.removeCatalogLanguage(language)
  }

  listCardsInSet(source: CatalogCard['source'], setId: string, language: CatalogLanguage) {
    return this.adapter.listCardsInSet(source, setId, language)
  }

  getPrintings(source: CatalogCard['source'], id: string) {
    return this.adapter.getPrintings(source, id)
  }

  savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]) {
    return this.adapter.savePriceHistory(card, entries)
  }

  getPriceHistory(card: CardReference) {
    return this.adapter.getPriceHistory(card)
  }

  listCollectionItems() {
    return this.adapter.listCollectionItems()
  }

  getCollectionItem(key: string) {
    return this.adapter.getCollectionItem(key)
  }

  searchCollectionItems(options: CollectionSearchOptions) {
    return this.adapter.searchCollectionItems(options)
  }

  getCollectionSummary() {
    return this.adapter.getCollectionSummary()
  }

  upsertCollectionItems(items: UserCollectionItem[]) {
    return this.adapter.upsertCollectionItems(items)
  }

  removeCollectionItem(key: string) {
    return this.adapter.removeCollectionItem(key)
  }

  listCollectionSyncChanges() {
    return this.adapter.listCollectionSyncChanges()
  }

  queueCollectionSyncChanges(changes: CollectionSyncChange[]) {
    return this.adapter.queueCollectionSyncChanges(changes)
  }

  removeCollectionSyncChange(key: string, expectedUpdatedAt: string) {
    return this.adapter.removeCollectionSyncChange(key, expectedUpdatedAt)
  }

  addCollectionHistoryEntries(entries: CollectionHistoryEntry[]) {
    return this.adapter.addCollectionHistoryEntries(entries)
  }

  listCollectionHistory(itemKey: string, limit?: number) {
    return this.adapter.listCollectionHistory(itemKey, limit)
  }

  listAllCollectionHistory() {
    return this.adapter.listAllCollectionHistory()
  }

  markCollectionHistorySynced(itemKey: string) {
    return this.adapter.markCollectionHistorySynced(itemKey)
  }
}

export const databaseService = new DatabaseService()
