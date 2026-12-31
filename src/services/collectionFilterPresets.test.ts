import { describe, expect, it } from 'vitest'
import type { CollectionFilterPreset } from './collectionFilterPresets'
import {
  listCollectionFilterPresets,
  removeCollectionFilterPreset,
  restoreCollectionFilterPresets,
  saveCollectionFilterPreset,
  validateCollectionFilterPresets,
} from './collectionFilterPresets'

function createStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } as Storage
}

const preset: CollectionFilterPreset = {
  id: 'preset-1',
  name: 'Trocas',
  query: '',
  condition: 'all',
  language: 'pt',
  rarity: 'all',
  type: 'all',
  setName: 'Base',
  category: 'Trocas',
  finish: 'all',
  duplicatesOnly: true,
  purchasePriceMissing: false,
  groupMode: 'category',
  sortMode: 'quantity',
}

describe('collectionFilterPresets', () => {
  it('saves, reads, and removes a named set of collection filters', () => {
    const storage = createStorage()

    expect(saveCollectionFilterPreset(preset, storage)).toEqual([preset])
    expect(listCollectionFilterPresets(storage)).toEqual([preset])
    expect(removeCollectionFilterPreset(preset.id, storage)).toEqual([])
  })

  it('rejects duplicate names and malformed saved data without replacing it', () => {
    const storage = createStorage()
    saveCollectionFilterPreset(preset, storage)

    expect(() => saveCollectionFilterPreset({ ...preset, id: 'preset-2', name: 'trocas' }, storage))
      .toThrow('Já existe')
    expect(listCollectionFilterPresets(storage)).toEqual([preset])

    storage.setItem('carddex:collection-filter-presets:v1', '{')
    expect(() => listCollectionFilterPresets(storage)).toThrow('inválidos')
    expect(storage.getItem('carddex:collection-filter-presets:v1')).toBe('{')
  })

  it('validates and restores saved presets without accepting duplicate names', () => {
    const storage = createStorage()

    expect(validateCollectionFilterPresets([preset])).toEqual([preset])
    restoreCollectionFilterPresets([preset], storage)
    expect(listCollectionFilterPresets(storage)).toEqual([preset])
    expect(() => restoreCollectionFilterPresets([
      preset,
      { ...preset, id: 'preset-2', name: ' trocas ' },
    ], storage)).toThrow('repetidos')
    expect(listCollectionFilterPresets(storage)).toEqual([preset])
  })

  it('upgrades older saved presets without the purchase-price filter', () => {
    const { purchasePriceMissing: _purchasePriceMissing, ...legacyPreset } = preset

    expect(validateCollectionFilterPresets([legacyPreset])).toEqual([preset])
  })
})
