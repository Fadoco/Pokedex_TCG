import { useRef, useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAlert,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonInput,
  IonHeader,
  IonIcon,
  IonModal,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { bookmark, bookmarkOutline, ellipsisHorizontal, heart, heartOutline } from 'ionicons/icons'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { CatalogCard } from '../interfaces/card'
import type { CardCondition } from '../interfaces/collection'
import type { PriceCurrency } from '../interfaces/price'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { extractMarketPrices, fetchExchangeRate, formatMoney } from '../services/api/prices'
import { collectionService } from '../services/collectionService'
import { comparisonService } from '../services/comparisonService'
import { cardImageService } from '../services/cardImageService'
import { priceHistoryService } from '../services/priceHistoryService'
import { favoritesService } from '../services/favoritesService'
import { wishlistService } from '../services/wishlistService'
import { tradeListService } from '../services/tradeListService'
import { CardArtwork } from '../components/CardArtwork'
import { catalogLanguages, isCatalogLanguage } from '../interfaces/catalogLanguage'
import { shareService } from '../services/shareService'
import { useAppStore } from '../store/appStore'

type DetailParams = {
  source: string
  id: string
}

function DataRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value === undefined || value === null || value === '') return null
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function formatDate(value?: string) {
  if (!value) return 'data nao informada pela fonte'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'data nao informada pela fonte' : date.toLocaleDateString('pt-BR')
}

function PriceSection({ card }: { card: CatalogCard }) {
  const prices = extractMarketPrices(card)
  const historyQuery = useQuery({
    queryKey: ['price-history', card.source, card.language, card.id],
    queryFn: async () => {
      await priceHistoryService.recordCard(card)
      return priceHistoryService.getForCard(card)
    },
    staleTime: 24 * 60 * 60 * 1000,
  })
  const ratePairs = [...new Set(
    prices.flatMap((price) => (['USD', 'BRL'] as const)
      .filter((currency) => currency !== price.currency)
      .map((currency) => `${price.currency}:${currency}`)),
  )]
  const rateQueries = useQueries({
    queries: ratePairs.map((pair) => {
      const [base, quote] = pair.split(':') as [PriceCurrency, PriceCurrency]
      return {
        queryKey: ['exchange-rate', base, quote],
        queryFn: () => fetchExchangeRate(base, quote),
        staleTime: 24 * 60 * 60 * 1000,
        retry: 1,
      }
    }),
  })
  const rateByPair = new Map(ratePairs.map((pair, index) => [pair, rateQueries[index]]))

  const renderCurrency = (price: (typeof prices)[number], currency: 'USD' | 'BRL') => {
    if (price.currency === currency) {
      return (
        <div className="price-currency-line">
          <strong>{formatMoney(price.amount, currency)}</strong>
          <span>Atualizado: {formatDate(price.updatedAt)}</span>
        </div>
      )
    }

    const rateQuery = rateByPair.get(`${price.currency}:${currency}`)
    if (!rateQuery?.data) {
      return (
        <div className="price-currency-line">
          <strong>{rateQuery?.isError ? 'Conversao indisponivel' : 'Buscando conversao...'}</strong>
          <span>Referencia cambial indisponivel</span>
        </div>
      )
    }
    return (
      <div className="price-currency-line">
        <strong>{formatMoney(price.amount * rateQuery.data.rate, currency)}</strong>
        <span>
          Mercado atualizado: {formatDate(price.updatedAt)} · Cambio de referencia: {formatDate(rateQuery.data.date)}
        </span>
      </div>
    )
  }

  return (
    <section className="detail-section">
      <h2>Precos em dolar e real</h2>
      {prices.length === 0 ? (
        <div className="price-unavailable">A fonte nao disponibilizou precos para esta carta.</div>
      ) : (
        <div className="price-list">
          {prices.map((price, index) => (
            <article className="price-card" key={`${price.source}-${price.label}-${index}`}>
              <div className="price-source-heading">
                <strong>{price.label}</strong>
                <span>{price.source}</span>
              </div>
              {price.currency !== 'USD' && price.currency !== 'BRL' && (
                <p className="source-note">
                  Cotacao original: {formatMoney(price.amount, price.currency)} · Atualizado: {formatDate(price.updatedAt)}
                </p>
              )}
              {renderCurrency(price, 'USD')}
              {renderCurrency(price, 'BRL')}
            </article>
          ))}
        </div>
      )}
      {historyQuery.data && historyQuery.data.length > 0 && (
        <div className="price-history">
          <h3>Historico local recente</h3>
          <div className="price-history-list">
            {historyQuery.data.slice(0, 8).map((entry) => (
              <div className="price-history-row" key={`${entry.marketSource}-${entry.label}-${entry.currency}-${entry.fetchedAt}`}>
                <span>{entry.marketSource} · {entry.label}</span>
                <strong>{formatMoney(entry.amount, entry.currency)}</strong>
                <time dateTime={entry.fetchedAt}>{formatDate(entry.fetchedAt)}</time>
              </div>
            ))}
          </div>
          <p className="source-note">Coletado neste dispositivo ao abrir a carta; cada tipo de cotacao guarda ate 52 registros.</p>
        </div>
      )}
      {historyQuery.isError && <p className="source-note">Historico local indisponivel: {historyQuery.error.message}</p>}
      <p className="source-note">USD/BRL sao conversoes de referencia quando a fonte publica outra moeda, nao cotacoes brasileiras. Fonte cambial: Frankfurter.</p>
    </section>
  )
}

export function CardDetailPage() {
  const params = useParams<DetailParams>()
  const [searchParams] = useSearchParams()
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const source = params.source === 'pokemon-tcg' ? 'pokemon-tcg' : 'tcgdex'
  const id = decodeURIComponent(params.id ?? '')
  const requestedLanguage = searchParams.get('lang')
  const language = requestedLanguage && isCatalogLanguage(requestedLanguage) ? requestedLanguage : catalogLanguage
  const [imageOpen, setImageOpen] = useState(false)
  const [imageError, setImageError] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)
  const [comparisonLanguage, setComparisonLanguage] = useState('')
  const imageInput = useRef<HTMLInputElement>(null)
  const [collectionOpen, setCollectionOpen] = useState(false)
  const [removeCollectionOpen, setRemoveCollectionOpen] = useState(false)
  const [quantity, setQuantity] = useState('1')
  const [condition, setCondition] = useState<CardCondition>('Near Mint')
  const [finish, setFinish] = useState('Normal')
  const [acquiredAt, setAcquiredAt] = useState('')
  const [purchasePrice, setPurchasePrice] = useState('')
  const [purchaseCurrency, setPurchaseCurrency] = useState<'USD' | 'BRL'>('BRL')
  const [storageLocation, setStorageLocation] = useState('')
  const [notes, setNotes] = useState('')
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const detailQuery = useQuery({
    queryKey: ['card-detail', source, language, id],
    queryFn: () => cardCatalogService.getCard(source, id, language),
  })

  const card = detailQuery.data
  const collectionKey = card ? collectionService.getKey(card.source, card.id, card.language) : ''
  const printingsQuery = useQuery({
    queryKey: ['card-printings', source, id],
    queryFn: () => cardCatalogService.getPrintings(source, id),
  })
  const printings = [
    ...(printingsQuery.data ?? []),
    ...(card ? [card] : []),
  ].filter((printing, index, all) => all.findIndex((entry) => entry.language === printing.language) === index)
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const imageQuery = useQuery({
    queryKey: ['card-image', source, language, id],
    queryFn: () => cardImageService.getUrl(source, id, language),
    staleTime: Infinity,
  })
  const comparisonQuery = useQuery({
    queryKey: ['card-comparison'],
    queryFn: () => comparisonService.list(),
  })
  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoritesService.list(),
  })
  const wishlistQuery = useQuery({
    queryKey: ['wishlist'],
    queryFn: () => wishlistService.list(),
  })
  const addCollectionMutation = useMutation({
    mutationFn: async () => {
      if (!card) throw new Error('Os dados da carta ainda nao estao disponiveis')
      return collectionService.upsert({
        cardId: card.id,
        source: card.source,
        language: card.language,
        name: card.name,
        imageSmall: card.imageSmall,
        setName: card.setName,
        cardNumber: card.localNumber,
        rarity: card.rarity,
        types: card.types,
        category: card.category,
        quantity: Number(quantity),
        condition,
        finish,
        acquiredAt: acquiredAt || undefined,
        purchasePrice: purchasePrice ? Number(purchasePrice) : undefined,
        purchaseCurrency: purchasePrice ? purchaseCurrency : undefined,
        storageLocation: storageLocation || undefined,
        notes: notes || undefined,
      })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['user-collection'] })
      await queryClient.invalidateQueries({ queryKey: ['user-collection-page'] })
      await queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] })
      setCollectionOpen(false)
    },
  })
  const removeCollectionMutation = useMutation({
    mutationFn: async () => {
      await collectionService.remove(collectionKey)
      tradeListService.remove(collectionKey)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['collection-set-progress'] }),
        queryClient.invalidateQueries({ queryKey: ['trade-quantities'] }),
      ])
      setRemoveCollectionOpen(false)
    },
  })
  const imageMutation = useMutation({
    mutationFn: async (file: File) => cardImageService.save(source, id, file, language),
    onSuccess: async () => {
      setImageError(null)
      await queryClient.invalidateQueries({ queryKey: ['card-image', source, language, id] })
    },
    onError: (error: Error) => setImageError(error.message),
  })
  const removeImageMutation = useMutation({
    mutationFn: async () => cardImageService.remove(source, id, language),
    onSuccess: async () => {
      setImageError(null)
      await queryClient.invalidateQueries({ queryKey: ['card-image', source, language, id] })
    },
    onError: (error: Error) => setImageError(error.message),
  })
  const compareMutation = useMutation({
    mutationFn: async () => {
      if (!card) throw new Error('Os dados da carta ainda nao estao disponiveis')
      return comparisonService.add(card)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['card-comparison'] }),
  })
  const comparePrintingMutation = useMutation({
    mutationFn: async () => {
      if (!card) throw new Error('Os dados da carta ainda nao estao disponiveis')
      const alternate = printings.find((printing) => (
        printing.language === comparisonLanguage && printing.language !== card.language
      )) ?? printings.find((printing) => printing.language !== card.language)
      if (!alternate) throw new Error('Não há outra impressão disponível para comparar')
      return comparisonService.addMany([card, alternate])
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['card-comparison'] })
      navigate('/compare')
    },
  })
  const favoriteMutation = useMutation({
    mutationFn: async () => {
      if (!card) throw new Error('Os dados da carta ainda nao estao disponiveis')
      return favoritesService.toggle(card)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites'] }),
  })
  const wishlistMutation = useMutation({
    mutationFn: async () => {
      if (!card) throw new Error('Os dados da carta ainda nao estao disponiveis')
      const current = wishlistQuery.data?.find((item) => item.key === collectionKey)
      return current ? wishlistService.remove(current.key) : wishlistService.add(card)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['wishlist'] }),
  })
  const isInCollection = collectionQuery.data?.some((item) => item.key === collectionKey) ?? false
  const isCompared = comparisonQuery.data?.some((item) => (
    item.source === card?.source && item.id === card?.id && (item.language ?? 'en') === card?.language
  )) ?? false
  const isFavorite = favoritesQuery.data?.some((item) => item.source === card?.source && item.language === card?.language && item.cardId === card?.id) ?? false
  const isWishlisted = wishlistQuery.data?.some((item) => item.source === card?.source && item.language === card?.language && item.cardId === card?.id) ?? false
  const customImageUrl = imageQuery.data
  const marketQuotes = card
    ? extractMarketPrices(card).filter((price) => price.label === 'Mercado')
    : []
  const openCollectionForm = () => {
    const existing = collectionQuery.data?.find((item) => item.key === collectionKey)
    setQuantity(String(existing?.quantity ?? 1))
    setCondition(existing?.condition ?? 'Near Mint')
    setFinish(existing?.finish ?? 'Normal')
    setAcquiredAt(existing?.acquiredAt ?? '')
    setPurchasePrice(existing?.purchasePrice === undefined ? '' : String(existing.purchasePrice))
    setPurchaseCurrency(existing?.purchaseCurrency ?? 'BRL')
    setStorageLocation(existing?.storageLocation ?? '')
    setNotes(existing?.notes ?? '')
    setCollectionOpen(true)
  }

  const shareCard = async () => {
    if (!card) return
    try {
      const link = shareService.createLink(shareService.createCardSnapshot(card))
      await shareService.shareLink(link, card.name)
      setShareError(null)
    } catch (caught) {
      if (!(caught instanceof Error && caught.name === 'AbortError')) {
        setShareError(caught instanceof Error ? caught.message : 'Falha ao compartilhar esta carta')
      }
    }
  }

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/catalog" text="Voltar" />
          </IonButtons>
          <IonTitle>{detailQuery.isLoading ? 'Detalhes' : card?.name ?? 'Carta nao encontrada'}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="ion-padding">
        {detailQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Consultando detalhes...</span></div>
        ) : detailQuery.isError || !card ? (
          <div className="empty-state error-state">
            <h2>Detalhes indisponiveis</h2>
            <p>A API nao retornou esta carta ou esta fora do alcance atual.</p>
          </div>
        ) : (
          <div className="detail-layout">
            <section className="detail-image-column">
              {customImageUrl || card.imageLarge ? (
                <button className="detail-image-button" type="button" onClick={() => setImageOpen(true)} aria-label="Ampliar imagem da carta">
                  <CardArtwork source={card.source} cardId={card.id} language={card.language} fallbackUrl={card.imageLarge} imageSize="large" alt={card.name} />
                </button>
              ) : (
                <CardArtwork
                  source={card.source}
                  cardId={card.id}
                  language={card.language}
                  fallbackUrl={card.imageLarge}
                  imageSize="large"
                  alt={card.name}
                  placeholderClassName="detail-image-placeholder"
                />
              )}
              <input
                ref={imageInput}
                className="hidden-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  if (file) imageMutation.mutate(file)
                  event.currentTarget.value = ''
                }}
              />
              <div className="detail-actions">
                <IonButton className="detail-collection-action" expand="block" onClick={openCollectionForm}>
                  {isInCollection ? 'Editar na minha colecao' : 'Adicionar a minha colecao'}
                </IonButton>
                {addCollectionMutation.isError && (
                  <p className="form-error" role="alert">{addCollectionMutation.error.message}</p>
                )}
                <div className="detail-quick-actions" role="group" aria-label="Salvar carta">
                  <IonButton
                    className="detail-toggle-action"
                    size="small"
                    fill={isFavorite ? 'solid' : 'outline'}
                    disabled={favoriteMutation.isPending}
                    aria-label={isFavorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
                    aria-pressed={isFavorite}
                    onClick={() => favoriteMutation.mutate()}
                  >
                    <IonIcon slot="start" icon={isFavorite ? heart : heartOutline} aria-hidden="true" />
                    {isFavorite ? 'Favorito' : 'Favoritar'}
                  </IonButton>
                  <IonButton
                    className="detail-toggle-action"
                    size="small"
                    fill={isWishlisted ? 'solid' : 'outline'}
                    disabled={wishlistMutation.isPending}
                    aria-label={isWishlisted ? 'Remover da lista de desejos' : 'Adicionar à lista de desejos'}
                    aria-pressed={isWishlisted}
                    onClick={() => wishlistMutation.mutate()}
                  >
                    <IonIcon slot="start" icon={isWishlisted ? bookmark : bookmarkOutline} aria-hidden="true" />
                    {isWishlisted ? 'Na lista' : 'Desejos'}
                  </IonButton>
                </div>
                {favoriteMutation.isError && <p className="form-error" role="alert">{favoriteMutation.error.message}</p>}
                {wishlistMutation.isError && <p className="form-error" role="alert">{wishlistMutation.error.message}</p>}
                <details className="detail-more-actions">
                  <summary>
                    <IonIcon icon={ellipsisHorizontal} aria-hidden="true" />
                    Mais ações
                  </summary>
                  <div className="detail-secondary-actions">
                    <IonButton
                      expand="block"
                      fill="outline"
                      disabled={imageMutation.isPending}
                      onClick={() => imageInput.current?.click()}
                    >
                      {imageMutation.isPending ? 'Salvando imagem...' : customImageUrl ? 'Trocar imagem local' : 'Adicionar imagem local'}
                    </IonButton>
                    {customImageUrl && (
                      <IonButton
                        expand="block"
                        fill="clear"
                        color="medium"
                        disabled={removeImageMutation.isPending}
                        onClick={() => removeImageMutation.mutate()}
                      >
                        Restaurar imagem da fonte
                      </IonButton>
                    )}
                    {imageError && <p className="form-error" role="alert">{imageError}</p>}
                    <IonButton expand="block" fill="outline" disabled={!shareService.canCreatePublicLink()} onClick={() => void shareCard()}>
                      Compartilhar carta
                    </IonButton>
                    {!shareService.canCreatePublicLink() && <p className="source-note">Publique o CardDex para gerar um link que seus amigos possam abrir.</p>}
                    {shareError && <p className="form-error" role="alert">{shareError}</p>}
                    {isInCollection && (
                      <IonButton
                        expand="block"
                        fill="outline"
                        color="danger"
                        disabled={removeCollectionMutation.isPending}
                        onClick={() => setRemoveCollectionOpen(true)}
                      >
                        Remover da minha coleção
                      </IonButton>
                    )}
                    <IonButton
                      expand="block"
                      fill="outline"
                      disabled={compareMutation.isPending || isCompared}
                      onClick={() => compareMutation.mutate()}
                    >
                      {isCompared ? 'Ja esta no comparador' : 'Adicionar ao comparador'}
                    </IonButton>
                    {isCompared && <IonButton expand="block" fill="clear" onClick={() => navigate('/compare')}>Abrir comparador</IonButton>}
                    {compareMutation.isError && <p className="form-error" role="alert">{compareMutation.error.message}</p>}
                  </div>
                </details>
              </div>
              {removeCollectionMutation.isError && (
                <p className="form-error" role="alert">{removeCollectionMutation.error.message}</p>
              )}
            </section>

            <div className="detail-content">
              <header className="detail-heading">
                <div>
                  <span className="eyebrow">{card.category ?? 'Categoria nao informada'}</span>
                  <h1>{card.name}</h1>
                </div>
                {card.hp !== undefined && <span className="hp-badge">{card.hp} HP</span>}
              </header>

              {printings.length > 1 && (
                <section className="printing-switcher" aria-label="Versões de idioma desta carta">
                  <IonSelect
                    label="Impressão / idioma"
                    interface="popover"
                    value={card.language}
                    onIonChange={(event) => {
                      const selectedLanguage = event.detail.value
                      if (printings.some((printing) => printing.language === selectedLanguage)) {
                        navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${selectedLanguage}`)
                      }
                    }}
                  >
                    {printings.map((printing) => (
                      <IonSelectOption key={printing.language} value={printing.language}>
                        {catalogLanguages.find((entry) => entry.code === printing.language)?.name ?? printing.language}
                        {printing.name !== card.name ? ` · ${printing.name}` : ''}
                      </IonSelectOption>
                    ))}
                  </IonSelect>
                  <IonSelect
                    label="Comparar com"
                    interface="popover"
                    value={comparisonLanguage || printings.find((printing) => printing.language !== card.language)?.language}
                    onIonChange={(event) => setComparisonLanguage(String(event.detail.value))}
                  >
                    {printings.filter((printing) => printing.language !== card.language).map((printing) => (
                      <IonSelectOption key={printing.language} value={printing.language}>
                        {catalogLanguages.find((entry) => entry.code === printing.language)?.name ?? printing.language}
                        {printing.name !== card.name ? ` · ${printing.name}` : ''}
                      </IonSelectOption>
                    ))}
                  </IonSelect>
                  <IonButton
                    fill="outline"
                    disabled={comparePrintingMutation.isPending || printings.length < 2}
                    onClick={() => comparePrintingMutation.mutate()}
                  >
                    Comparar impressões lado a lado
                  </IonButton>
                  {comparePrintingMutation.isError && <p className="form-error">{comparePrintingMutation.error.message}</p>}
                  <p className="source-note">Cada versão preserva nome, arte, coleção, número, raridade e ID publicados pela fonte.</p>
                </section>
              )}

              {card.description && <p className="detail-description">{card.description}</p>}

              <section className="detail-section">
                <h2>Informacoes da carta</h2>
                <div className="detail-grid">
                  <DataRow label="Numero" value={card.localNumber} />
                  <DataRow label="Colecao" value={card.setName} />
                  <DataRow label="Codigo" value={card.setId} />
                  <DataRow label="Raridade" value={card.rarity} />
                  <DataRow label="Estagio" value={card.stage} />
                  <DataRow label="Artista" value={card.artist} />
                  <DataRow label="Idioma" value={card.language === 'en' ? 'Ingles' : card.language} />
                  <DataRow label="Atualizado pela fonte" value={card.sourceUpdatedAt ? new Date(card.sourceUpdatedAt).toLocaleString('pt-BR') : undefined} />
                  <DataRow label="Pokedex nacional" value={card.nationalPokedexNumbers.length ? card.nationalPokedexNumbers.join(', ') : undefined} />
                  <DataRow label="Evolui de" value={card.evolvesFrom} />
                  <DataRow label="Proxima evolucao" value={card.evolvesTo.length ? card.evolvesTo.join(', ') : undefined} />
                </div>
              </section>

              {card.types.length > 0 && (
                <section className="detail-section">
                  <h2>Tipos</h2>
                  <div className="type-row">
                    {card.types.map((type) => <span className="type-chip detail-type" key={type}>{type}</span>)}
                  </div>
                </section>
              )}

              {card.subtypes.length > 0 && (
                <section className="detail-section">
                  <h2>Subtipos</h2>
                  <div className="type-row">
                    {card.subtypes.map((subtype) => <span className="tag-chip" key={subtype}>{subtype}</span>)}
                  </div>
                </section>
              )}

              {card.abilities.length > 0 && (
                <section className="detail-section">
                  <h2>Habilidades</h2>
                  {card.abilities.map((ability) => (
                    <article className="effect-card" key={ability.name}>
                      <strong>{ability.name}{ability.type ? ` · ${ability.type}` : ''}</strong>
                      {ability.effect && <p>{ability.effect}</p>}
                    </article>
                  ))}
                </section>
              )}

              {card.attacks.length > 0 && (
                <section className="detail-section">
                  <h2>Ataques</h2>
                  {card.attacks.map((attack) => (
                    <article className="attack-card" key={`${attack.name}-${attack.damage ?? ''}`}>
                      <div className="attack-heading">
                        <strong>{attack.name}</strong>
                        {attack.damage && <span>{attack.damage}</span>}
                      </div>
                      {attack.cost.length > 0 && <p className="attack-cost">Energia: {attack.cost.join(' · ')}</p>}
                      {attack.effect && <p>{attack.effect}</p>}
                    </article>
                  ))}
                </section>
              )}

              <section className="detail-section">
                <h2>Combate</h2>
                <div className="detail-grid">
                  <DataRow label="Fraquezas" value={card.weaknesses.length ? card.weaknesses.map((item) => `${item.type}${item.value ? ` ${item.value}` : ''}`).join(', ') : undefined} />
                  <DataRow label="Resistencias" value={card.resistances.length ? card.resistances.map((item) => `${item.type}${item.value ? ` ${item.value}` : ''}`).join(', ') : undefined} />
                  <DataRow label="Custo de recuo" value={card.retreatCost === undefined ? undefined : `${card.retreatCost} energia(s)`} />
                </div>
              </section>

              <PriceSection card={card} />

              <p className="source-note">Fonte principal dos dados: {card.source === 'tcgdex' ? 'TCGdex' : 'Pokemon TCG API'}.</p>
            </div>
          </div>
        )}
      </IonContent>

      <IonAlert
        isOpen={removeCollectionOpen}
        header="Remover carta da coleção?"
        message={card ? `Remover ${card.name} da sua coleção? O histórico da alteração será preservado.` : ''}
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setRemoveCollectionOpen(false) },
          {
            text: 'Remover',
            role: 'destructive',
            handler: () => removeCollectionMutation.mutate(),
          },
        ]}
        onDidDismiss={() => setRemoveCollectionOpen(false)}
      />

      <IonModal isOpen={imageOpen} onDidDismiss={() => setImageOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>{card?.name}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setImageOpen(false)}>Fechar</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="image-modal-content">
          {card && (customImageUrl || card.imageLarge) && <img src={customImageUrl ?? card.imageLarge} alt={card.name} />}
        </IonContent>
      </IonModal>

      <IonModal isOpen={collectionOpen} onDidDismiss={() => setCollectionOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Minha colecao</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setCollectionOpen(false)}>Fechar</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <h2 className="collection-modal-title">{card?.name}</h2>
          <IonInput
            label="Quantidade"
            type="number"
            min="1"
            value={quantity}
            onIonInput={(event) => setQuantity(String(event.detail.value ?? '1'))}
          />
          <IonSelect label="Conservacao" value={condition} onIonChange={(event) => setCondition(event.detail.value)}>
            <IonSelectOption value="Near Mint">Near Mint</IonSelectOption>
            <IonSelectOption value="Lightly Played">Lightly Played</IonSelectOption>
            <IonSelectOption value="Moderately Played">Moderately Played</IonSelectOption>
            <IonSelectOption value="Heavily Played">Heavily Played</IonSelectOption>
            <IonSelectOption value="Damaged">Damaged</IonSelectOption>
          </IonSelect>
          <IonSelect label="Acabamento" value={finish} onIonChange={(event) => setFinish(event.detail.value)}>
            <IonSelectOption value="Normal">Normal</IonSelectOption>
            <IonSelectOption value="Holo">Holo</IonSelectOption>
            <IonSelectOption value="Reverse Holo">Reverse Holo</IonSelectOption>
            <IonSelectOption value="First Edition">Primeira edicao</IonSelectOption>
            <IonSelectOption value="Other">Outro</IonSelectOption>
          </IonSelect>
          <IonInput
            label="Data de aquisicao"
            type="date"
            value={acquiredAt}
            onIonInput={(event) => setAcquiredAt(String(event.detail.value ?? ''))}
          />
          <div className="purchase-input-row">
            <IonInput
              label="Valor pago"
              type="number"
              min="0"
              step="0.01"
              value={purchasePrice}
              onIonInput={(event) => setPurchasePrice(String(event.detail.value ?? ''))}
            />
            <IonSelect label="Moeda" value={purchaseCurrency} onIonChange={(event) => setPurchaseCurrency(event.detail.value)}>
              <IonSelectOption value="BRL">BRL</IonSelectOption>
              <IonSelectOption value="USD">USD</IonSelectOption>
            </IonSelect>
          </div>
          <section className="market-estimate-note" aria-label="Valor de mercado estimado">
            <strong>Valor de mercado estimado</strong>
            <p>A cotação é separada do valor pago e não altera o campo acima.</p>
            {marketQuotes.length > 0 ? (
              <div className="market-estimate-list">
                {marketQuotes.map((quote, index) => (
                  <div className="market-estimate-row" key={`${quote.source}-${index}`}>
                    <span>{quote.source}</span>
                    <strong>{formatMoney(quote.amount, quote.currency)}</strong>
                    <small>Atualização da fonte: {formatDate(quote.updatedAt)}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p className="source-note">A fonte não disponibilizou uma cotação de mercado para esta carta.</p>
            )}
            <p className="source-note">Os preços observados ficam no histórico local e alimentam a Visão Financeira; não são uma cotação garantida de venda.</p>
          </section>
          <IonInput
            label="Local de armazenamento"
            value={storageLocation}
            onIonInput={(event) => setStorageLocation(String(event.detail.value ?? ''))}
          />
          <IonTextarea
            label="Observacoes"
            value={notes}
            onIonInput={(event) => setNotes(String(event.detail.value ?? ''))}
            autoGrow
          />
          <IonButton
            expand="block"
            className="ion-margin-top"
            disabled={addCollectionMutation.isPending || !Number.isInteger(Number(quantity)) || Number(quantity) < 1}
            onClick={() => addCollectionMutation.mutate()}
          >
            {addCollectionMutation.isPending ? 'Salvando...' : 'Salvar na colecao'}
          </IonButton>
          {addCollectionMutation.isError && <p className="form-error" role="alert">{addCollectionMutation.error.message}</p>}
        </IonContent>
      </IonModal>
    </IonPage>
  )
}
