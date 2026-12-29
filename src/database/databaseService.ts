import { Capacitor } from '@capacitor/core'
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'
import type { CatalogCard, CardSearchResult } from '../interfaces/card'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'
import type { PriceHistoryEntry } from '../interfaces/price'
import { migrations, schemaVersion } from './migrations'

interface DatabaseAdapter {
  initialize(): Promise<void>
  saveCards(cards: CatalogCard[], onProgress?: (saved: number, total: number) => void): Promise<void>
  searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage): Promise<CardSearchResult>
  countCards(language: CatalogLanguage): Promise<number>
  savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]): Promise<void>
  getPriceHistory(card: CatalogCard): Promise<PriceHistoryEntry[]>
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
    localNumber: String(row.card_number ?? ''),
    rarity: typeof row.rarity === 'string' ? row.rarity : undefined,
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

function storedCardId(card: CatalogCard) {
  return card.source === 'tcgdex' ? `${card.language}:${card.id}` : card.id
}

function priceHistoryCardId(card: CatalogCard) {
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
      id, source_id, source_name, name, card_number, set_code, language_code,
      rarity, hp, raw_json, first_seen_at, last_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source_name, source_id) DO UPDATE SET
      name = excluded.name,
      card_number = excluded.card_number,
      set_code = excluded.set_code,
      language_code = excluded.language_code,
      rarity = excluded.rarity,
      hp = excluded.hp,
      raw_json = excluded.raw_json,
      last_updated_at = excluded.last_updated_at`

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

  async searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage): Promise<CardSearchResult> {
    const db = this.getDb()
    const pattern = `%${query.trim()}%`
    const numericQuery = /^\d+$/.test(query.trim()) ? Number(query.trim()) : undefined
    const where = query.trim()
      ? `WHERE language_code = ? AND (
          name LIKE ? COLLATE NOCASE OR card_number LIKE ? COLLATE NOCASE OR set_code LIKE ? COLLATE NOCASE
          ${numericQuery === undefined ? '' : 'OR CAST(card_number AS INTEGER) = ?'}
        )`
      : 'WHERE language_code = ?'
    const values = query.trim()
      ? numericQuery === undefined
        ? [language, pattern, pattern, pattern]
        : [language, pattern, pattern, pattern, numericQuery]
      : [language]
    const countResult = await db.query(`SELECT COUNT(*) AS count FROM cards ${where}`, values)
    const totalCount = Number(countResult.values?.[0]?.count ?? 0)
    const result = await db.query(
      `SELECT source_id, source_name, name, card_number, set_code, language_code, rarity, hp, raw_json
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

  async countCards(language: CatalogLanguage) {
    const result = await this.getDb().query('SELECT COUNT(*) AS count FROM cards WHERE language_code = ?', [language])
    return Number(result.values?.[0]?.count ?? 0)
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

  async getPriceHistory(card: CatalogCard) {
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
}

interface IndexedCard extends CatalogCard {
  dbId: string
}

interface IndexedPriceHistoryEntry extends PriceHistoryEntry {
  key: string
  cardKey: string
}

class WebStorageAdapter implements DatabaseAdapter {
  private database: IDBDatabase | null = null
  private cardsCache: Promise<IndexedCard[]> | null = null

  async initialize() {
    this.database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('pokedex-tcg', 4)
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
        } else {
          const store = request.transaction?.objectStore('cards')
          if (store && !store.indexNames.contains('language')) store.createIndex('language', 'language')
        }
        if (!database.objectStoreNames.contains('image-overrides')) {
          database.createObjectStore('image-overrides', { keyPath: 'key' })
        }
        if (!database.objectStoreNames.contains('price-history')) {
          const store = database.createObjectStore('price-history', { keyPath: 'key' })
          store.createIndex('cardKey', 'cardKey')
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

  async saveCards(cards: CatalogCard[], onProgress?: (saved: number, total: number) => void) {
    const db = this.getDb()
    const batchSize = 500
    for (let offset = 0; offset < cards.length; offset += batchSize) {
      const batch = cards.slice(offset, offset + batchSize)
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('cards', 'readwrite')
        const store = transaction.objectStore('cards')
        batch.forEach((card) => store.put({
          ...card,
          dbId: `${card.source}:${card.language}:${card.id}`,
        } satisfies IndexedCard))
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error ?? new Error('Gravacao do catalogo foi cancelada'))
      })
      this.cardsCache = null
      onProgress?.(Math.min(offset + batch.length, cards.length), cards.length)
    }
  }

  private loadCards() {
    if (!this.cardsCache) {
      const request = new Promise<IndexedCard[]>((resolve, reject) => {
        const request = this.getDb().transaction('cards', 'readonly').objectStore('cards').getAll()
        request.onsuccess = () => resolve(request.result as IndexedCard[])
        request.onerror = () => reject(request.error)
      })
      this.cardsCache = request.catch((error: unknown) => {
        this.cardsCache = null
        throw error
      })
    }
    return this.cardsCache
  }

  async searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage): Promise<CardSearchResult> {
    const cards = await this.loadCards()
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const numericQuery = /^\d+$/.test(normalizedQuery)
      ? normalizedQuery.replace(/^0+(?=\d)/, '')
      : undefined
    const matching = cards
      .filter((card) => !normalizedQuery
        ? card.language === language
        : card.language === language && (
        card.name.toLocaleLowerCase().includes(normalizedQuery)
        || card.localNumber.toLocaleLowerCase().includes(normalizedQuery)
        || (numericQuery !== undefined && card.localNumber.split('/')[0].replace(/^0+(?=\d)/, '') === numericQuery)
        || card.setId?.toLocaleLowerCase().includes(normalizedQuery)))
      .sort((a, b) => a.name.localeCompare(b.name))
    const start = (page - 1) * pageSize
    return {
      cards: matching.slice(start, start + pageSize),
      page,
      pageSize,
      totalCount: matching.length,
      source: 'tcgdex',
    }
  }

  async countCards(language: CatalogLanguage) {
    return new Promise<number>((resolve, reject) => {
      const request = this.getDb().transaction('cards', 'readonly').objectStore('cards').index('language').count(language)
      request.onsuccess = () => resolve(request.result)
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

  async getPriceHistory(card: CatalogCard) {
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
}

class DatabaseService implements DatabaseAdapter {
  private adapter: DatabaseAdapter = Capacitor.isNativePlatform()
    ? new NativeSqliteAdapter()
    : new WebStorageAdapter()

  initialize() {
    return this.adapter.initialize()
  }

  saveCards(cards: CatalogCard[], onProgress?: (saved: number, total: number) => void) {
    return this.adapter.saveCards(cards, onProgress)
  }

  searchCards(query: string, page: number, pageSize: number, language: CatalogLanguage = 'en') {
    return this.adapter.searchCards(query, page, pageSize, language)
  }

  countCards(language: CatalogLanguage = 'en') {
    return this.adapter.countCards(language)
  }

  savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]) {
    return this.adapter.savePriceHistory(card, entries)
  }

  getPriceHistory(card: CatalogCard) {
    return this.adapter.getPriceHistory(card)
  }
}

export const databaseService = new DatabaseService()
