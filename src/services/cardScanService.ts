import { cardCatalogService } from './api/cardCatalogService'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'
import type { CatalogCard } from '../interfaces/card'

export interface ScanTerms {
  query: string
  collectorNumber?: string
}

export function extractCardSearchTerms(text: string): ScanTerms {
  const lines = text.split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const numberMatch = text.match(/\b(\d{1,4})\s*[/\\]\s*\d{1,4}\b/)
  const ignoredTerms = /\b(?:pokemon|basic|stage|trainer|energy|weakness|resistance|retreat|hp)\b/i
  const name = lines
    .map((line) => line.replace(/\b(?:HP|BASIC|STAGE|TRAINER)\b/gi, '').replace(/\b\d+\b/g, '').trim())
    .find((line) => /[a-z]/i.test(line) && line.length >= 3 && !ignoredTerms.test(line))

  return {
    query: name ?? numberMatch?.[1] ?? '',
    collectorNumber: numberMatch?.[1],
  }
}

export async function searchScannedCard(
  query: string,
  collectorNumber: string | undefined,
  language: CatalogLanguage,
): Promise<CatalogCard[]> {
  const result = await cardCatalogService.search(query, 1, 24, language)
  if (!collectorNumber) return result.cards

  const normalizedNumber = collectorNumber.replace(/^0+(?=\d)/, '')
  const exactMatches = result.cards.filter((card) => (
    card.localNumber.split('/')[0].replace(/^0+(?=\d)/, '') === normalizedNumber
  ))
  return exactMatches.length > 0 ? exactMatches : result.cards
}

export async function recognizeCardImage(
  file: File,
  onProgress?: (status: string, progress: number) => void,
): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Selecione uma foto ou imagem de carta')
  if (file.size > 10 * 1024 * 1024) throw new Error('A imagem deve ter no maximo 10 MB')

  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    logger: ({ status, progress }) => onProgress?.(status, progress),
  })

  try {
    const result = await worker.recognize(file)
    return result.data.text.trim()
  } finally {
    await worker.terminate()
  }
}
