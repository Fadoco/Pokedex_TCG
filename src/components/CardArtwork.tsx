import { useQuery } from '@tanstack/react-query'
import type { CatalogCard } from '../interfaces/card'
import { catalogLanguages, isCatalogLanguage } from '../interfaces/catalogLanguage'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { cardImageService } from '../services/cardImageService'

interface CardArtworkProps {
  source: CatalogCard['source']
  cardId: string
  language?: string
  fallbackUrl?: string
  imageSize?: 'small' | 'large'
  alt: string
  imageClassName?: string
  placeholderClassName?: string
  eager?: boolean
}

export function CardArtwork({
  source,
  cardId,
  language = 'en',
  fallbackUrl,
  imageSize = 'small',
  alt,
  imageClassName,
  placeholderClassName,
  eager = false,
}: CardArtworkProps) {
  const overrideQuery = useQuery({
    queryKey: ['card-image', source, language, cardId],
    queryFn: () => cardImageService.getUrl(source, cardId, language),
    staleTime: Infinity,
  })
  const illustrativeQuery = useQuery({
    queryKey: ['card-illustrative-image', source, language, cardId, imageSize],
    queryFn: () => {
      if (!isCatalogLanguage(language)) throw new Error('O idioma original da carta não é suportado.')
      return cardCatalogService.findIllustrativeImage(source, cardId, language, imageSize)
    },
    enabled: source === 'tcgdex'
      && !fallbackUrl
      && overrideQuery.isFetched
      && !overrideQuery.data
      && isCatalogLanguage(language),
    staleTime: Infinity,
    retry: false,
  })
  const imageUrl = overrideQuery.data ?? fallbackUrl ?? illustrativeQuery.data?.imageUrl
  const illustrativeLanguage = illustrativeQuery.data?.language
  const languageName = catalogLanguages.find((entry) => entry.code === illustrativeLanguage)?.name
  const illustrativeNotice = illustrativeLanguage && languageName
    ? `Imagem ilustrativa em ${languageName}; o idioma original da carta não está disponível.`
    : null

  if (!imageUrl) {
    return (
      <div className={placeholderClassName}>
        {overrideQuery.isError || illustrativeQuery.isError
          ? 'Falha ao carregar imagem'
          : illustrativeQuery.isFetching
            ? 'Buscando imagem em outros idiomas...'
            : 'Sem imagem'}
      </div>
    )
  }

  if (illustrativeNotice) {
    return (
      <div className="card-artwork--illustrative">
        <img
          className={imageClassName}
          src={imageUrl}
          alt={`${alt}. Imagem ilustrativa em ${languageName}; idioma original indisponível.`}
          loading={eager ? 'eager' : 'lazy'}
        />
        <span className="card-artwork-notice" role="note" title={illustrativeNotice}>
          Imagem ilustrativa — idioma original indisponível
        </span>
      </div>
    )
  }

  return <img className={imageClassName} src={imageUrl} alt={alt} loading={eager ? 'eager' : 'lazy'} />
}
