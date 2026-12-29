import { useEffect, useRef, useState } from 'react'

export function useIonContentScrollParent() {
  const contentRef = useRef<HTMLIonContentElement>(null)
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null)
  const [scrollError, setScrollError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const content = contentRef.current
    if (!content) return

    content.getScrollElement()
      .then((element) => {
        if (active) setScrollElement(element)
      })
      .catch((error: unknown) => {
        if (active) {
          setScrollError(error instanceof Error ? error.message : 'Não foi possível preparar a lista virtualizada')
        }
      })

    return () => {
      active = false
    }
  }, [])

  return { contentRef, scrollElement, scrollError }
}
