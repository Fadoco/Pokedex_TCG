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

  it('corrects common OCR digit confusions in collector numbers', () => {
    expect(extractCardSearchTerms('Pikachu ex\nO25/165')).toEqual({
      query: 'Pikachu ex',
      collectorNumber: '025',
    })
  })

  it('keeps the name when OCR puts it on the collector-number line', () => {
    expect(extractCardSearchTerms('Pikachu ex O25/165')).toEqual({
      query: 'Pikachu ex',
      collectorNumber: '025',
    })
  })

  it('does not treat a collector number as the card name', () => {
    expect(extractCardSearchTerms('O25/165')).toEqual({
      query: '025',
      collectorNumber: '025',
    })
  })
})
