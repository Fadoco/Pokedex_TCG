import type { CollectionSetProgress } from './collectionProgressService'

const STORAGE_KEY = 'carddex:expansion-plans:v1'

export interface CollectionExpansionPlan {
  key: string
  source: CollectionSetProgress['source']
  language: string
  setName: string
  targetDate: string
  updatedAt: string
}

function getPlanKey(source: string, language: string, setName: string) {
  return `${source}:${language}:${setName}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlan(value: unknown): value is CollectionExpansionPlan {
  return isRecord(value)
    && typeof value.key === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && typeof value.setName === 'string'
    && isValidDate(value.targetDate)
    && typeof value.updatedAt === 'string'
    && Number.isFinite(Date.parse(value.updatedAt))
}

function readPlans(): CollectionExpansionPlan[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error('As metas locais de expansão estão inválidas')
  }
  if (!Array.isArray(parsed) || !parsed.every(isPlan)) {
    throw new Error('As metas locais de expansão estão inválidas')
  }
  return parsed
}

function validatePlans(value: unknown): CollectionExpansionPlan[] {
  if (!Array.isArray(value) || !value.every(isPlan)) {
    throw new Error('O backup contém metas de expansão inválidas')
  }
  if (new Set(value.map((plan) => plan.key)).size !== value.length) {
    throw new Error('O backup contém metas de expansão duplicadas')
  }
  return value
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export const collectionPlanService = {
  list() {
    return readPlans()
  },

  validateBackup(value: unknown) {
    return validatePlans(value)
  },

  replace(value: unknown) {
    const plans = validatePlans(value)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plans))
  },

  save(progress: CollectionSetProgress, targetDate: string) {
    if (!isValidDate(targetDate)) throw new Error('Escolha uma data válida para a meta')
    const key = getPlanKey(progress.source, progress.language, progress.setName)
    const plans = readPlans().filter((plan) => plan.key !== key)
    const plan: CollectionExpansionPlan = {
      key,
      source: progress.source,
      language: progress.language,
      setName: progress.setName,
      targetDate,
      updatedAt: new Date().toISOString(),
    }
    plans.push(plan)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plans))
    return plan
  },

  remove(key: string) {
    const plans = readPlans()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plans.filter((plan) => plan.key !== key)))
  },

  keyFor(progress: CollectionSetProgress) {
    return getPlanKey(progress.source, progress.language, progress.setName)
  },
}
