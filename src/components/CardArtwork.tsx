import { useQuery } from '@tanstack/react-query'
import type { CatalogCard } from '../interfaces/card'
import { cardImageService } from '../services/cardImageService'

interface CardArtworkProps {
  source: CatalogCard['source']
  cardId: string
  language?: string
  fallbackUrl?: string
  alt: string
  imageClassName?: string
  placeholderClassName?: string
}

export function CardArtwork({
  source,
  cardId,
  language = 'en',
  fallbackUrl,
  alt,
  imageClassName,
  placeholderClassName,
}: CardArtworkProps) {
  const overrideQuery = useQuery({
    queryKey: ['card-image', source, language, cardId],
    queryFn: () => cardImageService.getUrl(source, cardId, language),
    staleTime: Infinity,
  })
  const imageUrl = overrideQuery.data ?? fallbackUrl

  if (!imageUrl) {
    return (
      <div className={placeholderClassName}>
        {overrideQuery.isError ? 'Falha ao carregar imagem' : 'Sem imagem'}
      </div>
    )
  }

  return <img className={imageClassName} src={imageUrl} alt={alt} loading="lazy" />
}
