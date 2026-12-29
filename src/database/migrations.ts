export const schemaVersion = 3

export const migrations = [
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    operation TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    records_affected INTEGER DEFAULT 0,
    error_message TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    name TEXT,
    original_name TEXT,
    card_number TEXT,
    set_code TEXT,
    language_code TEXT,
    release_date TEXT,
    rarity TEXT,
    hp INTEGER,
    raw_json TEXT,
    first_seen_at TEXT NOT NULL,
    last_updated_at TEXT NOT NULL,
    UNIQUE(source_name, source_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cards_name ON cards(name)`,
  `CREATE INDEX IF NOT EXISTS idx_cards_number ON cards(card_number)`,
  `CREATE INDEX IF NOT EXISTS idx_cards_set ON cards(set_code)`,
  `CREATE INDEX IF NOT EXISTS idx_cards_rarity ON cards(rarity)`,
  `CREATE INDEX IF NOT EXISTS idx_cards_language ON cards(language_code)`,
  `CREATE TABLE IF NOT EXISTS sets (
    id TEXT PRIMARY KEY,
    source_name TEXT NOT NULL,
    code TEXT,
    name TEXT,
    release_date TEXT,
    raw_json TEXT,
    last_updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS favorites (
    card_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    FOREIGN KEY(card_id) REFERENCES cards(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS search_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query TEXT NOT NULL,
    filters_json TEXT,
    searched_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_collection (
    source_name TEXT NOT NULL,
    card_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
    condition TEXT NOT NULL,
    finish TEXT NOT NULL,
    acquired_at TEXT,
    purchase_price REAL,
    purchase_currency TEXT,
    storage_location TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(source_name, card_id)
  )`,
  `CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_name TEXT NOT NULL,
    card_id TEXT NOT NULL,
    market_source TEXT NOT NULL,
    price_kind TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    observed_at TEXT,
    fetched_at TEXT NOT NULL,
    exchange_rate REAL,
    exchange_rate_date TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_price_history_card_date
    ON price_history(source_name, card_id, fetched_at)`,
]
