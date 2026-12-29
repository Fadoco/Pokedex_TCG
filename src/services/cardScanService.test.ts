import { describe, expect, it } from 'vitest'
import { extractCardSearchTerms } from './cardScanService'

describe('extractCardSearchTerms', () => {
  it('extracts a card name and collector number from OCR lines', () => {
    expect(extractCardSearchTerms('Pikachu\n60 HP\n12/102')).toEqual({
      query: 'Pikachu',
      collectorNumber: '12',
    })
  })

  it('uses the collector number when OCR cannot identify a card name', () => {
    expect(extractCardSearchTerms('Pokemon\nStage 1\n023/198')).toEqual({
      query: '023',
      collectorNumber: '023',
    })
  })
})
