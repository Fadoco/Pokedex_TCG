import { useState } from 'react'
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
  const cardKey = `${source}:${language}:${cardId}`
  const [imageFailures, setImageFailures] = useState<{ cardKey: string; urls: string[] }>(() => ({
    cardKey,
    urls: [],
  }))
  const failedImageUrls = imageFailures.cardKey === cardKey ? imageFailures.urls : []
  const hasFailed = (url: string | undefined) => Boolean(url && failedImageUrls.includes(url))
  const overrideQuery = useQuery({
    queryKey: ['card-image', source, language, cardId],
    queryFn: () => cardImageService.getUrl(source, cardId, language),
    staleTime: Infinity,
  })
  const availableOverrideUrl = overrideQuery.data && !hasFailed(overrideQuery.data) ? overrideQuery.data : undefined
  const availableFallbackUrl = fallbackUrl && !hasFailed(fallbackUrl) ? fallbackUrl : undefined
  const illustrativeQuery = useQuery({
    queryKey: ['card-illustrative-image', source, language, cardId, imageSize, failedImageUrls],
    queryFn: () => {
      if (!isCatalogLanguage(language)) throw new Error('O idioma original da carta não é suportado.')
      return cardCatalogService.findIllustrativeImage(source, cardId, language, imageSize, failedImageUrls)
    },
    enabled: source === 'tcgdex'
      && overrideQuery.isFetched
      && !availableOverrideUrl
      && !availableFallbackUrl
      && isCatalogLanguage(language),
    staleTime: Infinity,
    retry: false,
  })
  const illustrativeImage = illustrativeQuery.data && !hasFailed(illustrativeQuery.data.imageUrl)
    ? illustrativeQuery.data
    : undefined
  const imageUrl = availableOverrideUrl ?? availableFallbackUrl ?? illustrativeImage?.imageUrl
  const illustrativeLanguage = illustrativeImage?.language
  const languageName = catalogLanguages.find((entry) => entry.code === illustrativeLanguage)?.name
  const illustrativeNotice = illustrativeLanguage && languageName
    ? `Imagem ilustrativa em ${languageName}; o idioma original da carta não está disponível.`
    : null

  const markImageFailed = (url: string) => {
    setImageFailures((current) => {
      const urls = current.cardKey === cardKey ? current.urls : []
      if (urls.includes(url)) return current
      return { cardKey, urls: [...urls, url] }
    })
  }

  if (!imageUrl) {
    const message = illustrativeQuery.isFetching
      ? 'Buscando imagem em outros idiomas...'
      : overrideQuery.isError || illustrativeQuery.isError
        ? 'Falha ao carregar imagem'
        : failedImageUrls.length > 0
          ? 'Imagem indisponível'
          : 'Sem imagem'
    return (
      <div
        className={['card-artwork-placeholder', placeholderClassName].filter(Boolean).join(' ')}
        role="img"
        aria-label={`${alt}: ${message}`}
      >
        {message}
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
          onError={() => markImageFailed(imageUrl)}
        />
        <span className="card-artwork-notice" role="note" title={illustrativeNotice}>
          Imagem ilustrativa — idioma original indisponível
        </span>
      </div>
    )
  }

  return (
    <img
      className={imageClassName}
      src={imageUrl}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      onError={() => markImageFailed(imageUrl)}
    />
  )
}
