import { cardCatalogService } from './api/cardCatalogService'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'
import type { CatalogCard } from '../interfaces/card'

export interface ScanTerms {
  query: string
  collectorNumber?: string
}

export interface CardImageRecognition {
  text?: string
  error?: string
}

type OcrProgress = (status: string, progress: number) => void
type BatchOcrProgress = (index: number, total: number, status: string, progress: number) => void

export const maxCardImageBatchSize = 20

function normalizeOcrDigits(value: string) {
  return value
    .replace(/[OQD]/gi, '0')
    .replace(/[Il|]/g, '1')
    .replace(/S/gi, '5')
}

export function extractCardSearchTerms(text: string): ScanTerms {
  const lines = text.split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const numberMatch = text.match(/\b([0-9OQDIl|S]{1,4})\s*[/\\|]\s*([0-9OQDIl|S]{1,4})\b/i)
  const collectorNumber = numberMatch ? normalizeOcrDigits(numberMatch[1]) : undefined
  const ignoredTerms = /\b(?:pokemon|basic|stage|trainer|energy|weakness|resistance|retreat|hp)\b/i
  const name = lines
    .map((line) => line
      .replace(/[0-9OQDIl|S]{1,4}\s*[/\\|]\s*[0-9OQDIl|S]{1,4}/gi, '')
      .replace(/\b(?:HP|BASIC|STAGE|TRAINER)\b/gi, '')
      .replace(/\b\d+\b/g, '')
      .trim())
    .find((line) => /[a-z]/i.test(line) && line.length >= 3 && !ignoredTerms.test(line))

  return {
    query: name ?? collectorNumber ?? '',
    collectorNumber,
  }
}

export async function searchScannedCard(
  query: string,
  collectorNumber: string | undefined,
  language: CatalogLanguage,
): Promise<CatalogCard[]> {
  const hasLocalCatalog = await cardCatalogService.countLocalCards('all') > 0
  const result = await cardCatalogService.search(query, 1, 24, hasLocalCatalog ? 'all' : language)
  if (!collectorNumber) return result.cards

  const normalizedNumber = collectorNumber.replace(/^0+(?=\d)/, '')
  const exactMatches = result.cards.filter((card) => (
    card.localNumber.split('/')[0].replace(/^0+(?=\d)/, '') === normalizedNumber
  ))
  return exactMatches.length > 0 ? exactMatches : result.cards
}

export async function recognizeCardImage(
  file: File,
  onProgress?: OcrProgress,
): Promise<string> {
  validateImageFile(file)
  const { worker, psm } = await createOcrWorker(onProgress)
  try {
    return await recognizeWithWorker(file, worker, psm)
  } finally {
    await worker.terminate()
  }
}

function validateImageFile(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('Selecione uma foto ou imagem de carta')
  if (file.size > 10 * 1024 * 1024) throw new Error('A imagem deve ter no maximo 10 MB')
}

async function createOcrWorker(onProgress?: OcrProgress) {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    logger: ({ status, progress }) => onProgress?.(status, progress),
  })
  return { worker, psm: PSM }
}

async function recognizeWithWorker(
  file: File,
  worker: Awaited<ReturnType<typeof createOcrWorker>>['worker'],
  psm: Awaited<ReturnType<typeof createOcrWorker>>['psm'],
) {
  const image = typeof createImageBitmap === 'function' ? await createImageBitmap(file) : undefined
  let ocrImage: File | HTMLCanvasElement = file
  if (image) {
    const longestSide = Math.max(image.width, image.height)
    const scale = longestSide < 1400 ? Math.min(2, 1400 / longestSide) : Math.min(1, 2600 / longestSide)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      image.close()
      throw new Error('Nao foi possivel preparar a imagem para leitura')
    }
    context.filter = 'grayscale(1) contrast(1.2)'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    ocrImage = canvas
  }

  await worker.setParameters({
    preserve_interword_spaces: '1',
    user_defined_dpi: '300',
    tessedit_pageseg_mode: psm.AUTO,
  })
  const firstPass = (await worker.recognize(ocrImage)).data.text.trim()
  const firstTerms = extractCardSearchTerms(firstPass)
  if (firstTerms.query && firstTerms.collectorNumber) return firstPass

  await worker.setParameters({ tessedit_pageseg_mode: psm.SPARSE_TEXT })
  const secondPass = (await worker.recognize(file)).data.text.trim()
  return [firstPass, secondPass].filter(Boolean).join('\n')
}

export async function recognizeCardImages(
  files: File[],
  onProgress?: BatchOcrProgress,
): Promise<CardImageRecognition[]> {
  if (files.length > maxCardImageBatchSize) {
    throw new Error(`Selecione no máximo ${maxCardImageBatchSize} imagens por lote`)
  }
  if (files.length === 0) return []

  const results: CardImageRecognition[] = new Array(files.length)
  const validFiles: Array<{ file: File; index: number }> = []
  for (const [index, file] of files.entries()) {
    try {
      validateImageFile(file)
      validFiles.push({ file, index })
    } catch (error) {
      results[index] = {
        error: error instanceof Error ? error.message : 'Falha ao validar esta imagem',
      }
    }
  }
  if (validFiles.length === 0) return results

  let activeIndex = validFiles[0].index
  const { worker, psm } = await createOcrWorker((status, progress) => {
    onProgress?.(activeIndex, files.length, status, progress)
  })
  try {
    for (const { file, index } of validFiles) {
      activeIndex = index
      try {
        results[index] = { text: await recognizeWithWorker(file, worker, psm) }
      } catch (error) {
        results[index] = {
          error: error instanceof Error ? error.message : 'Falha ao processar esta imagem',
        }
      }
    }
    return results
  } finally {
    await worker.terminate()
  }
}
