import { describe, expect, it } from 'vitest'
import { cardImageService } from './cardImageService'

describe('cardImageService', () => {
  it('rejects unsupported image formats', async () => {
    const file = new File(['text'], 'image.gif', { type: 'image/gif' })

    await expect(cardImageService.save('tcgdex', 'card-1', file)).rejects.toThrow('JPG, PNG ou WebP')
  })

  it('rejects images larger than the local upload limit', async () => {
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })

    await expect(cardImageService.save('tcgdex', 'card-1', file)).rejects.toThrow('10 MB')
  })
})
