import { describe, expect, it } from 'vitest'
import { migrations, schemaVersion } from './migrations'

describe('database migrations', () => {
  it('exposes a positive schema version', () => {
    expect(schemaVersion).toBeGreaterThan(0)
  })

  it('creates the core offline and catalog tables', () => {
    expect(migrations.join('\n')).toContain('CREATE TABLE IF NOT EXISTS cards')
    expect(migrations.join('\n')).toContain('CREATE TABLE IF NOT EXISTS sets')
    expect(migrations.join('\n')).toContain('CREATE TABLE IF NOT EXISTS favorites')
    expect(migrations.join('\n')).toContain('CREATE TABLE IF NOT EXISTS user_collection')
    expect(migrations.join('\n')).toContain('CREATE TABLE IF NOT EXISTS price_history')
  })

  it('creates indexes for catalog searches', () => {
    expect(migrations.join('\n')).toContain('idx_cards_name')
    expect(migrations.join('\n')).toContain('idx_cards_number')
    expect(migrations.join('\n')).toContain('idx_cards_set')
    expect(migrations.join('\n')).toContain('idx_cards_language')
  })
})
