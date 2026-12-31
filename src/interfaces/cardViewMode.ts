export type CardViewMode = 'album' | 'large' | 'compact' | 'list'

export const cardViewOptions: Array<{ value: CardViewMode; label: string }> = [
  { value: 'album', label: 'Álbum' },
  { value: 'large', label: 'Grade grande' },
  { value: 'compact', label: 'Compacta' },
  { value: 'list', label: 'Lista' },
]
