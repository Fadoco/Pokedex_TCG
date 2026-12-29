import { useEffect, useState } from 'react'

export type CollectionGridMode = 'album' | 'large' | 'compact' | 'list'

function getGridColumns(mode: 'catalog' | CollectionGridMode, width: number) {
  if (mode === 'catalog') return width >= 700 ? 4 : 2
  if (mode === 'list') return 1
  if (width < 700) return 2
  if (mode === 'large') return width >= 1050 ? 6 : 4
  if (mode === 'compact') return width >= 1050 ? 8 : 6
  return 4
}

export function useResponsiveGridColumns(mode: 'catalog' | CollectionGridMode) {
  const [width, setWidth] = useState(() => window.innerWidth)

  useEffect(() => {
    const updateWidth = () => setWidth(window.innerWidth)
    window.addEventListener('resize', updateWidth)
    return () => window.removeEventListener('resize', updateWidth)
  }, [])

  return getGridColumns(mode, width)
}
