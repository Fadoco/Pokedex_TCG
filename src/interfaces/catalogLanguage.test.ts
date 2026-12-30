import { describe, expect, it } from 'vitest'
import { catalogLanguages, catalogLanguagesInPreferenceOrder } from './catalogLanguage'

describe('catalogLanguagesInPreferenceOrder', () => {
  it('moves the preferred language first and preserves the order of the others', () => {
    const ordered = catalogLanguagesInPreferenceOrder('pt')

    expect(ordered.map(({ code }) => code)).toEqual([
      'pt',
      ...catalogLanguages.filter(({ code }) => code !== 'pt').map(({ code }) => code),
    ])
  })
})
