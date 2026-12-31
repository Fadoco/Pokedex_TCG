import type { CardCondition, CollectionSortMode } from '../interfaces/collection'

const storageKey = 'carddex:collection-filter-presets:v1'
const maxPresets = 20
const conditions: CardCondition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged']

export interface CollectionFilterPreset {
  id: string
  name: string
  query: string
  condition: string
  language: string
  rarity: string
  type: string
  setName: string
  category: string
  finish: string
  duplicatesOnly: boolean
  purchasePriceMissing: boolean
  groupMode: 'none' | 'set' | 'language' | 'category'
  sortMode: CollectionSortMode
}

function isPreset(value: unknown): value is CollectionFilterPreset {
  if (typeof value !== 'object' || value === null) return false
  const preset = value as Partial<CollectionFilterPreset>
  return typeof preset.id === 'string'
    && typeof preset.name === 'string'
    && typeof preset.query === 'string'
    && typeof preset.condition === 'string'
    && (preset.condition === 'all' || conditions.includes(preset.condition as CardCondition))
    && typeof preset.language === 'string'
    && typeof preset.rarity === 'string'
    && typeof preset.type === 'string'
    && typeof preset.setName === 'string'
    && typeof preset.category === 'string'
    && typeof preset.finish === 'string'
    && typeof preset.duplicatesOnly === 'boolean'
    && (preset.purchasePriceMissing === undefined || typeof preset.purchasePriceMissing === 'boolean')
    && ['none', 'set', 'language', 'category'].includes(String(preset.groupMode))
    && ['recent', 'name', 'rarity', 'quantity'].includes(String(preset.sortMode))
}

export function validateCollectionFilterPresets(value: unknown): CollectionFilterPreset[] {
  if (!Array.isArray(value) || value.length > maxPresets || !value.every(isPreset)) {
    throw new Error('Os filtros salvos estão inválidos; nenhum dado foi alterado.')
  }
  const names = value.map((preset) => preset.name.trim().toLocaleLowerCase())
  if (names.some((name) => !name) || new Set(names).size !== names.length) {
    throw new Error('Os filtros salvos contêm nomes vazios ou repetidos.')
  }
  return value.map((preset) => ({
    ...preset,
    purchasePriceMissing: preset.purchasePriceMissing ?? false,
  }))
}

export function listCollectionFilterPresets(storage: Storage = localStorage): CollectionFilterPreset[] {
  const raw = storage.getItem(storageKey)
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error('Os filtros salvos estão inválidos; nenhum dado foi alterado.')
  }
  return validateCollectionFilterPresets(parsed)
}

export function saveCollectionFilterPreset(
  preset: CollectionFilterPreset,
  storage: Storage = localStorage,
): CollectionFilterPreset[] {
  const name = preset.name.trim()
  if (!name) throw new Error('Dê um nome para o filtro salvo.')
  const current = listCollectionFilterPresets(storage)
  if (current.length >= maxPresets) throw new Error(`Você pode salvar até ${maxPresets} filtros.`)
  if (current.some((entry) => entry.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new Error('Já existe um filtro salvo com esse nome.')
  }
  const updated = [...current, { ...preset, name }]
  storage.setItem(storageKey, JSON.stringify(updated))
  return updated
}

export function removeCollectionFilterPreset(id: string, storage: Storage = localStorage): CollectionFilterPreset[] {
  const updated = listCollectionFilterPresets(storage).filter((entry) => entry.id !== id)
  storage.setItem(storageKey, JSON.stringify(updated))
  return updated
}

export function restoreCollectionFilterPresets(value: unknown, storage: Storage = localStorage) {
  const validated = validateCollectionFilterPresets(value)
  storage.setItem(storageKey, JSON.stringify(validated))
}
