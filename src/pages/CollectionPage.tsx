import { useEffect, useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAlert,
  IonButton,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonInput,
  IonModal,
  IonPage,
  IonSearchbar,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { Virtuoso } from 'react-virtuoso'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { collectionService } from '../services/collectionService'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { buildCollectionSetProgress, calculateExpansionPace } from '../services/collectionProgressService'
import { collectionPlanService } from '../services/collectionPlanService'
import { tradeListService } from '../services/tradeListService'
import { accountService } from '../services/firebase/firebaseClient'
import { cloudShareService } from '../services/firebase/cloudShareService'
import type { CloudSyncStatus } from '../services/firebase/collectionSyncService'
import { shareService } from '../services/shareService'
import { priceHistoryService } from '../services/priceHistoryService'
import { extractMarketPrices, formatMoney } from '../services/api/prices'
import type {
  CardCondition,
  CollectionHistoryEntry,
  CollectionSearchCursor,
  CollectionSortMode,
  UserCollectionItem,
} from '../interfaces/collection'
import { cardViewOptions, type CardViewMode } from '../interfaces/cardViewMode'
import type { CardReference } from '../interfaces/card'
import type { PriceHistoryEntry } from '../interfaces/price'
import { isCatalogLanguage } from '../interfaces/catalogLanguage'
import { useIonContentScrollParent } from '../hooks/useIonContentScrollParent'
import { useResponsiveGridColumns } from '../hooks/useResponsiveGridColumns'
import {
  formatMarketPriceDate,
  isMarketPriceStale,
  latestMarketPrice,
} from '../utils/marketPrice'
import {
  listCollectionFilterPresets,
  removeCollectionFilterPreset,
  saveCollectionFilterPreset,
  type CollectionFilterPreset,
} from '../services/collectionFilterPresets'

type ViewMode = CardViewMode
type GroupMode = 'none' | 'set' | 'language' | 'category'
type CollectionVirtualRow =
  | { key: string; type: 'heading'; label: string; languageHeading: boolean }
  | { key: string; type: 'cards'; items: UserCollectionItem[] }

const conditions: CardCondition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged']
const emptyCollection: UserCollectionItem[] = []
const collectionPageSize = 100

function storedChoice<T extends string>(key: string, values: readonly T[], fallback: T): T {
  const stored = localStorage.getItem(key)
  return values.find((value) => value === stored) ?? fallback
}

function updateStoredChoice<T extends string>(
  key: string,
  value: T,
  update: (value: T) => void,
  reportError: (message: string | null) => void,
) {
  update(value)
  try {
    localStorage.setItem(key, value)
    reportError(null)
  } catch (error) {
    reportError(error instanceof Error ? error.message : 'Não foi possível guardar os filtros')
  }
}

function updateStoredBoolean(
  key: string,
  value: boolean,
  update: (value: boolean) => void,
  reportError: (message: string | null) => void,
) {
  update(value)
  try {
    localStorage.setItem(key, String(value))
    reportError(null)
  } catch (error) {
    reportError(error instanceof Error ? error.message : 'Não foi possível guardar os filtros')
  }
}

function formatCollectionSyncTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Ainda não sincronizada' : date.toLocaleString('pt-BR')
}

function CollectionCard({
  item,
  mode,
  tradeQuantity,
  onEdit,
  onRemove,
  onTradeChange,
  selectionMode,
  selected,
  onToggleSelection,
  onHistory,
}: {
  item: UserCollectionItem
  mode: ViewMode
  tradeQuantity: number
  onEdit: (item: UserCollectionItem) => void
  onRemove: (item: UserCollectionItem) => void
  onTradeChange: (key: string, quantity: number, maxAvailable: number) => void
  selectionMode: boolean
  selected: boolean
  onToggleSelection: (key: string, selected: boolean) => void
  onHistory: (item: UserCollectionItem) => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const reference: CardReference = {
    source: item.source,
    id: item.cardId,
    language: item.language ?? 'en',
  }
  const marketQueryKey = ['collection-market-estimate', reference.source, reference.language, reference.id]
  const marketHistoryQuery = useQuery({
    queryKey: marketQueryKey,
    queryFn: async () => {
      if (!isCatalogLanguage(reference.language)) {
        throw new Error(`O idioma "${reference.language}" não é compatível com a consulta de preços.`)
      }
      let history: PriceHistoryEntry[] = await priceHistoryService.getForCard(reference)
      if (!latestMarketPrice(history)) {
        const card = await cardCatalogService.getCard(reference.source, reference.id, reference.language)
        if (card) {
          await priceHistoryService.recordCard(card)
          history = await priceHistoryService.getForCard(reference)
        }
      }
      return history
    },
    enabled: item.purchasePrice === undefined,
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  })
  const refreshMarketPriceMutation = useMutation({
    mutationFn: async () => {
      if (!isCatalogLanguage(reference.language)) {
        throw new Error(`O idioma "${reference.language}" não é compatível com a consulta de preços.`)
      }
      const card = await cardCatalogService.getCard(
        reference.source,
        reference.id,
        reference.language,
        { forceRefresh: true },
      )
      if (!card) throw new Error('A fonte não encontrou dados atuais para esta carta.')
      if (!extractMarketPrices(card).some((price) => price.label === 'Mercado')) {
        throw new Error('A fonte não forneceu uma cotação de mercado atual para esta carta.')
      }
      await priceHistoryService.recordCard(card)
      return priceHistoryService.getForCard(reference)
    },
    onSuccess: (history) => {
      queryClient.setQueryData(marketQueryKey, history)
    },
  })
  const marketPrice = latestMarketPrice(marketHistoryQuery.data ?? [])
  const marketPriceIsStale = marketPrice ? isMarketPriceStale(marketPrice) : false

  return (
    <article className={`album-card album-card--${mode}`}>
      <button className="album-card-art" type="button" onClick={() => onEdit(item)} aria-label={`Editar ${item.name}`}>
        <CardArtwork
          source={item.source}
          cardId={item.cardId}
          language={item.language}
          fallbackUrl={item.imageSmall}
          alt={item.name}
          placeholderClassName="album-card-placeholder"
        />
        <span className="album-quantity">×{item.quantity}</span>
      </button>
      <div className="album-card-info">
        <strong>{item.name}</strong>
        <span>{item.setName ?? 'Coleção não informada'} · {item.cardNumber}</span>
        {selectionMode && (
          <IonCheckbox
            checked={selected}
            aria-label={`Selecionar ${item.name}`}
            onIonChange={(event) => onToggleSelection(item.key, event.detail.checked)}
          >
            Selecionar
          </IonCheckbox>
        )}
        <span className="album-card-tags">
          {item.rarity && <span>{item.rarity}</span>}
          <span>{item.language ?? 'en'}</span>
        </span>
        {mode !== 'compact' && mode !== 'album' && (
          <span>{item.condition} · {item.finish}</span>
        )}
        {item.purchasePrice !== undefined ? (
          <div className="album-card-price">
            <span>Valor pago</span>
            <strong>
              {item.purchaseCurrency
                ? formatMoney(item.purchasePrice, item.purchaseCurrency)
                : `${item.purchasePrice.toLocaleString('pt-BR')} (moeda não informada)`}
            </strong>
          </div>
        ) : (
          <div className="album-card-market-estimate" aria-live="polite">
            {marketHistoryQuery.isLoading ? (
              <span>Consultando valor de mercado...</span>
            ) : marketHistoryQuery.isError ? (
              <p className="form-error" role="alert">Não foi possível consultar o valor de mercado: {marketHistoryQuery.error.message}</p>
            ) : marketPrice ? (
              <>
                <span>Valor de mercado estimado</span>
                <strong>{formatMoney(marketPrice.amount, marketPrice.currency)}</strong>
                <small>Fonte: {marketPrice.marketSource}</small>
                <small>
                  {marketPrice.observedAt
                    ? `Atualizada na fonte em ${formatMarketPriceDate(marketPrice.observedAt) ?? 'data indisponível'}`
                    : `Consultada no catálogo em ${formatMarketPriceDate(marketPrice.fetchedAt) ?? 'data indisponível'}`}
                </small>
                {marketPrice.observedAt && (
                  <small>
                    Consultada neste aparelho em {formatMarketPriceDate(marketPrice.fetchedAt) ?? 'data indisponível'}
                  </small>
                )}
                {marketPriceIsStale && (
                  <span className="market-price-stale" role="status">Cotação antiga (mais de 30 dias)</span>
                )}
              </>
            ) : (
              <span>Sem cotação de mercado disponível</span>
            )}
            {refreshMarketPriceMutation.isError && (
              <p className="form-error" role="alert">{refreshMarketPriceMutation.error.message}</p>
            )}
            <button
              type="button"
              className="market-price-refresh-button"
              aria-label={`Atualizar cotação de mercado de ${item.name}`}
              disabled={refreshMarketPriceMutation.isPending}
              onClick={() => refreshMarketPriceMutation.mutate()}
            >
              {refreshMarketPriceMutation.isPending ? 'Atualizando cotação…' : 'Atualizar cotação'}
            </button>
          </div>
        )}
        <details className="album-card-actions-panel">
          <summary aria-label={`Ações para ${item.name}`}>Ações</summary>
          <div className="album-card-actions">
            <button type="button" onClick={() => onEdit(item)}>Editar posse</button>
            <button type="button" onClick={() => onHistory(item)}>Histórico</button>
            <button
              type="button"
              onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language ?? 'en'}`)}
            >
              Detalhes
            </button>
            <button type="button" className="album-remove" onClick={() => onRemove(item)}>Remover</button>
          </div>
          {item.quantity > 1 && (
            <div className="trade-quantity-control" aria-label={`Cópias extras disponíveis para troca de ${item.name}`}>
              <span>{tradeQuantity} de {item.quantity - 1} extra(s) para troca</span>
              <IonButton
                size="small"
                fill="clear"
                aria-label={`Remover uma cópia de ${item.name} da lista de trocas`}
                disabled={tradeQuantity === 0}
                onClick={() => onTradeChange(item.key, tradeQuantity - 1, item.quantity - 1)}
              >
                −
              </IonButton>
              <IonButton
                size="small"
                fill="outline"
                aria-label={`Adicionar uma cópia de ${item.name} à lista de trocas`}
                disabled={tradeQuantity >= item.quantity - 1}
                onClick={() => onTradeChange(item.key, tradeQuantity + 1, item.quantity - 1)}
              >
                +
              </IonButton>
            </div>
          )}
        </details>
      </div>
    </article>
  )
}

export function CollectionPage() {
  const historyUser = accountService.currentUser()
  const historyUid = historyUser?.uid
  const collectionSyncEnabled = Boolean(
    historyUser?.emailVerified
    && localStorage.getItem(`pokedex:cloud-sync:enabled:${historyUser.uid}`) === 'true',
  )
  const [initialFilterPresets] = useState(() => {
    try {
      return { presets: listCollectionFilterPresets(), error: null as string | null }
    } catch (error) {
      return {
        presets: [] as CollectionFilterPreset[],
        error: error instanceof Error ? error.message : 'Não foi possível carregar os filtros salvos',
      }
    }
  })
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('carddex:collection-view')
    return cardViewOptions.some((option) => option.value === saved) ? saved as ViewMode : 'album'
  })
  const [conditionFilter, setConditionFilter] = useState<string>(() => storedChoice(
    'carddex:collection-condition',
    ['all', ...conditions] as const,
    'all',
  ))
  const [languageFilter, setLanguageFilter] = useState<string>(() => localStorage.getItem('carddex:collection-language') ?? 'all')
  const [rarityFilter, setRarityFilter] = useState<string>(() => localStorage.getItem('carddex:collection-rarity') ?? 'all')
  const [typeFilter, setTypeFilter] = useState<string>(() => localStorage.getItem('carddex:collection-type') ?? 'all')
  const [setFilter, setSetFilter] = useState<string>(() => localStorage.getItem('carddex:collection-set') ?? 'all')
  const [categoryFilter, setCategoryFilter] = useState<string>(() => localStorage.getItem('carddex:collection-category') ?? 'all')
  const [finishFilter, setFinishFilter] = useState<string>(() => localStorage.getItem('carddex:collection-finish') ?? 'all')
  const [duplicatesOnly, setDuplicatesOnly] = useState(() => localStorage.getItem('carddex:collection-duplicates') === 'true')
  const [purchasePriceMissing, setPurchasePriceMissing] = useState(
    () => localStorage.getItem('carddex:collection-purchase-price-missing') === 'true',
  )
  const [groupMode, setGroupMode] = useState<GroupMode>(() => storedChoice(
    'carddex:collection-group',
    ['none', 'set', 'language', 'category'] as const,
    'set',
  ))
  const [sortMode, setSortMode] = useState<CollectionSortMode>(() => storedChoice(
    'carddex:collection-sort',
    ['recent', 'name', 'rarity', 'quantity'] as const,
    'recent',
  ))
  const [editingItem, setEditingItem] = useState<UserCollectionItem | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<UserCollectionItem | null>(null)
  const [filterStorageError, setFilterStorageError] = useState<string | null>(null)
  const [progressOpen, setProgressOpen] = useState(false)
  const [progressLanguage, setProgressLanguage] = useState('all')
  const [planDates, setPlanDates] = useState<Record<string, string>>({})
  const [tradeShareConfirmation, setTradeShareConfirmation] = useState(false)
  const [tradeShareError, setTradeShareError] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [batchEditOpen, setBatchEditOpen] = useState(false)
  const [batchCondition, setBatchCondition] = useState('unchanged')
  const [batchFinish, setBatchFinish] = useState('unchanged')
  const [applyBatchCategory, setApplyBatchCategory] = useState(false)
  const [batchCategory, setBatchCategory] = useState('')
  const [applyBatchLocation, setApplyBatchLocation] = useState(false)
  const [batchLocation, setBatchLocation] = useState('')
  const [batchEditMessage, setBatchEditMessage] = useState<string | null>(null)
  const [filterPresets, setFilterPresets] = useState(initialFilterPresets.presets)
  const [presetName, setPresetName] = useState('')
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const [presetError, setPresetError] = useState<string | null>(initialFilterPresets.error)
  const [historyItem, setHistoryItem] = useState<UserCollectionItem | null>(null)
  const [duplicatesOpen, setDuplicatesOpen] = useState(false)
  const [collectionSyncStatus, setCollectionSyncStatus] = useState<CloudSyncStatus>('idle')
  const [collectionSyncMessage, setCollectionSyncMessage] = useState('')
  const [lastCollectionSync, setLastCollectionSync] = useState(() => historyUid
    ? localStorage.getItem(`carddex:cloud-sync:last-success:${historyUid}:collection`) ?? ''
    : '')
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { contentRef, scrollElement, scrollError } = useIonContentScrollParent()
  const columns = useResponsiveGridColumns(viewMode)
  const collectionQuery = useInfiniteQuery({
    queryKey: [
      'user-collection-page',
      query,
      conditionFilter,
      languageFilter,
      rarityFilter,
      typeFilter,
      setFilter,
      categoryFilter,
      finishFilter,
      duplicatesOnly,
      purchasePriceMissing,
      sortMode,
    ],
    queryFn: ({ pageParam }) => collectionService.search({
      query,
      condition: conditionFilter,
      language: languageFilter,
      rarity: rarityFilter,
      type: typeFilter,
      setName: setFilter,
      category: categoryFilter,
      finish: finishFilter,
      duplicatesOnly,
      purchasePriceMissing,
      sort: sortMode,
      cursor: pageParam ?? undefined,
      pageSize: collectionPageSize,
    }),
    initialPageParam: null as CollectionSearchCursor | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  })
  const summaryQuery = useQuery({
    queryKey: ['user-collection-summary'],
    queryFn: () => collectionService.getSummary(),
  })
  const historyQuery = useQuery({
    queryKey: ['collection-history', historyItem?.key],
    queryFn: () => {
      if (!historyItem) throw new Error('Selecione uma carta para consultar o histórico.')
      return collectionService.listHistory(historyItem.key)
    },
    enabled: historyItem !== null,
  })
  const syncQueueQuery = useQuery({
    queryKey: ['collection-sync-outbox'],
    queryFn: () => collectionService.listSyncChanges(),
    enabled: historyItem !== null || collectionSyncEnabled,
  })
  const syncCollectionMutation = useMutation({
    mutationFn: async () => {
      if (!collectionSyncEnabled) {
        throw new Error('Ative a sincronização da coleção nas configurações antes de tentar novamente.')
      }
      const { collectionSyncService } = await import('../services/firebase/collectionSyncService')
      await collectionSyncService.syncNow()
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['collection-sync-outbox'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
      ])
    },
  })
  const duplicatesQuery = useQuery({
    queryKey: ['collection-potential-duplicates'],
    queryFn: () => collectionService.findPotentialDuplicates(),
    enabled: duplicatesOpen,
  })
  useEffect(() => {
    const historyItemKey = historyItem?.key
    const refreshCollectionData = () => {
      void queryClient.invalidateQueries({ queryKey: ['collection-sync-outbox'] })
      if (historyItemKey) {
        void queryClient.invalidateQueries({ queryKey: ['collection-history', historyItemKey] })
      }
    }
    const handleSyncStatus = (event: Event) => {
      const detail = (event as CustomEvent<{
        scope?: string
        status: CloudSyncStatus
        message?: string
        uid?: string
      }>).detail
      if (detail?.scope !== 'collection' || detail.uid !== historyUid) return
      setCollectionSyncStatus(detail.status)
      setCollectionSyncMessage(detail.message ?? '')
      if (detail.status === 'synced' && historyUid) {
        try {
          setLastCollectionSync(
            localStorage.getItem(`carddex:cloud-sync:last-success:${historyUid}:collection`) ?? '',
          )
        } catch (error) {
          setCollectionSyncMessage(error instanceof Error ? error.message : 'Não foi possível consultar a última sincronização.')
        }
      }
      refreshCollectionData()
    }
    window.addEventListener('pokedex:collection-changed', refreshCollectionData)
    window.addEventListener('pokedex:cloud-sync-status', handleSyncStatus)
    return () => {
      window.removeEventListener('pokedex:collection-changed', refreshCollectionData)
      window.removeEventListener('pokedex:cloud-sync-status', handleSyncStatus)
    }
  }, [historyItem?.key, historyUid, queryClient])
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])
  const tradeQuery = useQuery({
    queryKey: ['trade-quantities'],
    queryFn: () => tradeListService.list(),
  })
  const progressQuery = useQuery({
    queryKey: ['collection-set-progress'],
    queryFn: async () => {
      const [sets, collection] = await Promise.all([
        cardCatalogService.listCatalogSets('all'),
        collectionService.list(),
      ])
      return buildCollectionSetProgress(sets, collection)
    },
    enabled: progressOpen,
    staleTime: 0,
  })
  const expansionPlansQuery = useQuery({
    queryKey: ['collection-expansion-plans'],
    queryFn: () => collectionPlanService.list(),
    enabled: progressOpen,
  })
  const saveExpansionPlanMutation = useMutation({
    mutationFn: async ({ progress, targetDate }: { progress: NonNullable<typeof progressQuery.data>[number]; targetDate: string }) => (
      collectionPlanService.save(progress, targetDate)
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['collection-expansion-plans'] }),
  })
  const removeExpansionPlanMutation = useMutation({
    mutationFn: async (key: string) => collectionPlanService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['collection-expansion-plans'] }),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => {
      await collectionService.remove(key)
      tradeListService.remove(key)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
      ])
    },
  })
  const saveMutation = useMutation({
    mutationFn: async (item: UserCollectionItem) => collectionService.upsert({
      cardId: item.cardId,
      source: item.source,
      language: item.language,
      name: item.name,
      imageSmall: item.imageSmall,
      setName: item.setName,
      cardNumber: item.cardNumber,
      rarity: item.rarity,
      quantity: item.quantity,
      condition: item.condition,
      finish: item.finish,
      acquiredAt: item.acquiredAt,
      purchasePrice: item.purchasePrice,
      purchaseCurrency: item.purchaseCurrency,
      storageLocation: item.storageLocation,
      notes: item.notes,
      category: item.category,
      types: item.types,
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
      ])
      setEditingItem(null)
    },
  })
  const tradeMutation = useMutation({
    mutationFn: async ({ key, quantity, maxAvailable }: { key: string; quantity: number; maxAvailable: number }) => (
      tradeListService.setQuantity(key, quantity, maxAvailable)
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['trade-quantities'] }),
  })
  const batchEditMutation = useMutation({
    mutationFn: () => {
      const changes: Partial<Pick<UserCollectionItem, 'condition' | 'finish' | 'category' | 'storageLocation'>> = {}
      const selectedCondition = conditions.find((condition) => condition === batchCondition)
      if (selectedCondition) changes.condition = selectedCondition
      if (batchFinish !== 'unchanged') changes.finish = batchFinish
      if (applyBatchCategory) changes.category = batchCategory.trim() || undefined
      if (applyBatchLocation) changes.storageLocation = batchLocation.trim() || undefined
      return collectionService.updateMany(selectedKeys, changes)
    },
    onSuccess: async (updatedItems) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
      ])
      setBatchEditOpen(false)
      setSelectedKeys([])
      setSelectionMode(false)
      setBatchCondition('unchanged')
      setBatchFinish('unchanged')
      setApplyBatchCategory(false)
      setBatchCategory('')
      setApplyBatchLocation(false)
      setBatchLocation('')
      setBatchEditMessage(`${updatedItems.length} carta(s) atualizada(s).`)
    },
  })
  const tradeShareMutation = useMutation({
    mutationFn: async () => {
      const currentItems = await collectionService.list()
      const snapshot = shareService.createTradeSnapshot(currentItems, tradeQuery.data ?? {})
      const user = accountService.currentUser()
      if (user?.emailVerified) {
        const link = await cloudShareService.create(snapshot, 'Lista de trocas')
        await shareService.shareLink(link, 'Lista de trocas')
        return
      }
      if (!shareService.canCreatePublicLink()) {
        throw new Error('No app Android, entre e confirme uma conta CardDex para criar um link revogável de trocas.')
      }
      const link = shareService.createLink(snapshot)
      await shareService.shareLink(link, 'Lista de trocas')
    },
    onSuccess: () => {
      setTradeShareConfirmation(false)
      setTradeShareError(null)
    },
    onError: (error: Error) => setTradeShareError(error.message),
  })
  const items = collectionQuery.data?.pages.flatMap((page) => page.items) ?? emptyCollection
  const summary = summaryQuery.data
  const totalQuantity = summary?.totalQuantity ?? 0
  const duplicateQuantity = summary?.duplicateQuantity ?? 0
  const investedByCurrency = summary?.investedByCurrency ?? {}
  const uniqueCount = summary?.uniqueCount
  const filteredItems = items
  const tradeQuantities = tradeQuery.data ?? {}
  const tradeCardCount = Object.entries(tradeQuantities).filter(([, quantity]) => quantity > 0).length
  const availableProgressLanguages = [...new Set((progressQuery.data ?? []).map((entry) => entry.language))].sort()
  const visibleProgress = (progressQuery.data ?? []).filter((entry) => (
    progressLanguage === 'all' || entry.language === progressLanguage
  ))
  const expansionPlans = new Map((expansionPlansQuery.data ?? []).map((plan) => [plan.key, plan]))
  const pendingCollectionChanges = syncQueueQuery.data?.length
  const collectionSyncStatusMessage = !isOnline
    ? 'Sem conexão; as alterações permanecem salvas neste aparelho.'
    : collectionSyncStatus === 'error'
      ? collectionSyncMessage || 'Falha ao sincronizar a coleção.'
      : collectionSyncStatus === 'offline'
        ? collectionSyncMessage || 'Aguardando conexão para sincronizar.'
        : collectionSyncStatus === 'syncing'
          ? collectionSyncMessage || 'Sincronizando a coleção...'
          : collectionSyncStatus === 'synced'
            ? collectionSyncMessage || 'Coleção sincronizada.'
            : (pendingCollectionChanges ?? 0) > 0
              ? `${pendingCollectionChanges} alteração(ões) aguardando sincronização.`
              : 'Sincronização ativada para esta conta.'

  const groupedItems = useMemo(() => {
    if (groupMode === 'none') return [['', filteredItems] as const]
    const groups = new Map<string, UserCollectionItem[]>()
    for (const item of filteredItems) {
      const label = groupMode === 'set'
        ? item.setName ?? 'Coleção não informada'
        : groupMode === 'language'
          ? item.language ?? 'en'
          : item.category ?? 'Sem categoria'
      const groupItems = groups.get(label)
      if (groupItems) groupItems.push(item)
      else groups.set(label, [item])
    }
    return [...groups.entries()]
  }, [filteredItems, groupMode])
  const virtualRows = useMemo(() => {
    const rows: CollectionVirtualRow[] = []
    for (const [group, groupItems] of groupedItems) {
      if (group) {
        rows.push({
          key: `heading:${group}`,
          type: 'heading',
          label: group,
          languageHeading: groupMode === 'language',
        })
      }
      for (let index = 0; index < groupItems.length; index += columns) {
        const rowItems = groupItems.slice(index, index + columns)
        rows.push({
          key: `cards:${group}:${rowItems[0].key}`,
          type: 'cards',
          items: rowItems,
        })
      }
    }
    return rows
  }, [columns, groupMode, groupedItems])

  const saveCurrentPreset = () => {
    try {
      const preset: CollectionFilterPreset = {
        id: crypto.randomUUID(),
        name: presetName,
        query,
        condition: conditionFilter,
        language: languageFilter,
        rarity: rarityFilter,
        type: typeFilter,
        setName: setFilter,
        category: categoryFilter,
        finish: finishFilter,
        duplicatesOnly,
        purchasePriceMissing,
        groupMode,
        sortMode,
      }
      setFilterPresets(saveCollectionFilterPreset(preset))
      setSelectedPresetId(preset.id)
      setPresetName('')
      setPresetError(null)
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : 'Não foi possível salvar o filtro')
    }
  }

  const applyPreset = (presetId: string) => {
    setSelectedPresetId(presetId)
    const preset = filterPresets.find((entry) => entry.id === presetId)
    if (!preset) return
    scrollElement?.scrollTo({ top: 0 })
    setQuery(preset.query)
    setConditionFilter(preset.condition)
    setLanguageFilter(preset.language)
    setRarityFilter(preset.rarity)
    setTypeFilter(preset.type)
    setSetFilter(preset.setName)
    setCategoryFilter(preset.category)
    setFinishFilter(preset.finish)
    setDuplicatesOnly(preset.duplicatesOnly)
    setPurchasePriceMissing(preset.purchasePriceMissing)
    setGroupMode(preset.groupMode)
    setSortMode(preset.sortMode)
    try {
      localStorage.setItem('carddex:collection-condition', preset.condition)
      localStorage.setItem('carddex:collection-language', preset.language)
      localStorage.setItem('carddex:collection-rarity', preset.rarity)
      localStorage.setItem('carddex:collection-type', preset.type)
      localStorage.setItem('carddex:collection-set', preset.setName)
      localStorage.setItem('carddex:collection-category', preset.category)
      localStorage.setItem('carddex:collection-finish', preset.finish)
      localStorage.setItem('carddex:collection-duplicates', String(preset.duplicatesOnly))
      localStorage.setItem('carddex:collection-purchase-price-missing', String(preset.purchasePriceMissing))
      localStorage.setItem('carddex:collection-group', preset.groupMode)
      localStorage.setItem('carddex:collection-sort', preset.sortMode)
      setPresetError(null)
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : 'Não foi possível guardar a preferência do filtro')
    }
  }

  const deleteSelectedPreset = () => {
    try {
      setFilterPresets(removeCollectionFilterPreset(selectedPresetId))
      setSelectedPresetId('')
      setPresetError(null)
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : 'Não foi possível remover o filtro salvo')
    }
  }

  const historyIsPending = Boolean(
    historyItem && syncQueueQuery.data?.some((change) => change.key === historyItem.key),
  )
  const latestHistoryEntry = historyQuery.data?.[0]
  const currentHistorySyncLabel = historyIsPending && collectionSyncEnabled
    ? 'Aguardando sincronização com a nuvem'
    : latestHistoryEntry?.syncState === 'synced'
      ? 'Última alteração sincronizada'
      : latestHistoryEntry?.syncState === 'received'
        ? 'Alteração recebida de outro aparelho'
        : 'Somente neste dispositivo'

  const updateEditingItem = (patch: Partial<UserCollectionItem>) => {
    setEditingItem((current) => current ? { ...current, ...patch } : current)
  }

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Minha coleção</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding" ref={contentRef}>
        {collectionQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Abrindo seu álbum...</span></div>
        ) : collectionQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Falha ao carregar coleção</h2>
            <p>{collectionQuery.error.message}</p>
          </div>
        ) : (
          <>
            <section className="album-heading">
              <div>
                <span className="eyebrow">SEU ÁLBUM DIGITAL</span>
                <h1>Minha coleção</h1>
                <p>{totalQuantity.toLocaleString('pt-BR')} exemplares · {(uniqueCount ?? 0).toLocaleString('pt-BR')} cartas únicas</p>
              </div>
              <button type="button" className="album-add-button" onClick={() => navigate('/catalog')}>
                + Adicionar cartas
              </button>
            </section>

            {collectionSyncEnabled && (
              <section className="collection-sync-banner" aria-label="Estado da sincronização da coleção">
                <div>
                  <strong>Sincronização da coleção</strong>
                  <p
                    className={collectionSyncStatus === 'error' ? 'form-error' : 'source-note'}
                    role={collectionSyncStatus === 'error' ? 'alert' : 'status'}
                    aria-live="polite"
                  >
                    {collectionSyncStatus === 'syncing' && <IonSpinner name="dots" />}
                    {collectionSyncStatusMessage}
                  </p>
                  <div className="collection-sync-details">
                    <span>
                      Alterações aguardando: {syncQueueQuery.isLoading
                        ? 'consultando…'
                        : pendingCollectionChanges ?? 'indisponível'}
                    </span>
                    <span>Última sincronização: {formatCollectionSyncTime(lastCollectionSync)}</span>
                  </div>
                  {syncQueueQuery.isError && (
                    <p className="form-error" role="alert">{syncQueueQuery.error.message}</p>
                  )}
                  {syncCollectionMutation.isError && (
                    <p className="form-error" role="alert">{syncCollectionMutation.error.message}</p>
                  )}
                </div>
                <IonButton
                  size="small"
                  fill="outline"
                  disabled={!isOnline || collectionSyncStatus === 'syncing' || syncCollectionMutation.isPending}
                  onClick={() => syncCollectionMutation.mutate()}
                >
                  {syncCollectionMutation.isPending ? 'Sincronizando…' : 'Tentar novamente'}
                </IonButton>
              </section>
            )}

            <details className="collection-tools-panel">
              <summary>
                <span>Ferramentas e resumo</span>
                <small>{duplicateQuantity} duplicadas{Object.keys(investedByCurrency).length > 0 ? ' · valores registrados' : ''}</small>
              </summary>
              <section className="collection-stats" aria-label="Estatísticas adicionais da coleção">
                <article><strong>{duplicateQuantity.toLocaleString('pt-BR')}</strong><span>Duplicadas</span></article>
                {Object.entries(investedByCurrency).map(([currency, amount]) => (
                  <article key={currency}>
                    <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(amount)}</strong>
                    <span>Investido registrado · {currency}</span>
                  </article>
                ))}
              </section>
              <div className="collection-feature-actions">
                <div className="collection-feature-group">
                  <strong>Planejar</strong>
                  <IonButton fill="outline" onClick={() => setProgressOpen(true)}>Progresso por expansão</IonButton>
                  <IonButton fill="outline" disabled={totalQuantity === 0} onClick={() => navigate('/collection/print')}>Imprimir álbum</IonButton>
                  <IonButton fill="outline" onClick={() => navigate('/decks')}>Construtor de decks</IonButton>
                </div>
                <div className="collection-feature-group">
                  <strong>Organizar e compartilhar</strong>
                  <IonButton fill="outline" onClick={() => setDuplicatesOpen(true)}>Possíveis duplicatas</IonButton>
                  <IonButton
                    fill="outline"
                    disabled={tradeCardCount === 0 || tradeQuery.isError}
                    onClick={() => {
                      setTradeShareError(null)
                      setTradeShareConfirmation(true)
                    }}
                  >
                    Compartilhar trocas ({tradeCardCount})
                  </IonButton>
                  <IonButton fill="clear" onClick={() => navigate('/wishlist')}>Checklist de faltantes e lista de desejos</IonButton>
                </div>
              </div>
            </details>
            {tradeQuery.isError && <p className="form-error" role="alert">{tradeQuery.error.message}</p>}
            {tradeShareError && <p className="form-error" role="alert">{tradeShareError}</p>}
            {tradeMutation.isError && <p className="form-error" role="alert">{tradeMutation.error.message}</p>}

            <div className="collection-toolbar">
              <IonSearchbar
                value={query}
                debounce={250}
                placeholder="Buscar por nome, coleção, número ou pasta"
                onIonInput={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  setQuery(String(event.detail.value ?? ''))
                }}
              />
              <div className="collection-quick-actions">
                <div className="collection-quick-filters" role="group" aria-label="Filtros rápidos da coleção">
                  <button
                    type="button"
                    aria-pressed={duplicatesOnly}
                    onClick={() => {
                      scrollElement?.scrollTo({ top: 0 })
                      updateStoredBoolean(
                        'carddex:collection-duplicates',
                        !duplicatesOnly,
                        setDuplicatesOnly,
                        setFilterStorageError,
                      )
                    }}
                  >
                    Duplicadas
                  </button>
                  <button
                    type="button"
                    aria-pressed={purchasePriceMissing}
                    onClick={() => {
                      scrollElement?.scrollTo({ top: 0 })
                      updateStoredBoolean(
                        'carddex:collection-purchase-price-missing',
                        !purchasePriceMissing,
                        setPurchasePriceMissing,
                        setFilterStorageError,
                      )
                    }}
                  >
                    Sem valor pago
                  </button>
                  {(duplicatesOnly || purchasePriceMissing) && (
                    <button
                      type="button"
                      className="collection-quick-clear"
                      onClick={() => {
                        scrollElement?.scrollTo({ top: 0 })
                        updateStoredBoolean('carddex:collection-duplicates', false, setDuplicatesOnly, setFilterStorageError)
                        updateStoredBoolean(
                          'carddex:collection-purchase-price-missing',
                          false,
                          setPurchasePriceMissing,
                          setFilterStorageError,
                        )
                      }}
                    >
                      Limpar atalhos
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="collection-quick-progress"
                  onClick={() => setProgressOpen(true)}
                >
                  Ver faltantes por expansão
                </button>
              </div>
              <div className="collection-controls-row">
                <div className="collection-view-switcher" role="group" aria-label="Modo de visualização">
                  {cardViewOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={viewMode === option.value}
                      onClick={() => {
                        updateStoredChoice('carddex:collection-view', option.value, setViewMode, setFilterStorageError)
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="collection-batch-toolbar">
                  <IonButton
                    fill={selectionMode ? 'solid' : 'outline'}
                    onClick={() => {
                      setSelectionMode((current) => !current)
                      setSelectedKeys([])
                    }}
                  >
                    {selectionMode ? 'Cancelar seleção' : 'Editar em lote'}
                  </IonButton>
                  {selectionMode && (
                    <>
                      <span>{selectedKeys.length} selecionada(s)</span>
                      <IonButton
                        fill="clear"
                        onClick={() => setSelectedKeys((current) => {
                          const loaded = items.map((item) => item.key)
                          return loaded.every((key) => current.includes(key))
                            ? current.filter((key) => !loaded.includes(key))
                            : [...new Set([...current, ...loaded])]
                        })}
                      >
                        Selecionar cartas carregadas
                      </IonButton>
                      <IonButton disabled={selectedKeys.length === 0} onClick={() => setBatchEditOpen(true)}>
                        Editar selecionadas
                      </IonButton>
                    </>
                  )}
                </div>
              </div>
              <details className="collection-filter-panel">
                <summary>Filtros, agrupamento e opções salvas</summary>
              <div className="collection-filter-row">
                <IonSelect label="Conservação" value={conditionFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-condition', event.detail.value, setConditionFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todas</IonSelectOption>
                  {conditions.map((condition) => <IonSelectOption key={condition} value={condition}>{condition}</IonSelectOption>)}
                </IonSelect>
                <IonSelect label="Idioma" value={languageFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-language', event.detail.value, setLanguageFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todos</IonSelectOption>
                  {(summary?.languages ?? []).map((language) => (
                    <IonSelectOption key={language} value={language}>{language.toUpperCase()}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonSelect label="Raridade" value={rarityFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-rarity', event.detail.value, setRarityFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todas</IonSelectOption>
                  {(summary?.rarities ?? []).map((rarity) => (
                    <IonSelectOption key={rarity} value={rarity}>{rarity}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonSelect label="Tipo" value={typeFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-type', event.detail.value, setTypeFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todos</IonSelectOption>
                  {(summary?.types ?? []).map((type) => (
                    <IonSelectOption key={type} value={type}>{type}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonSelect label="Expansão" value={setFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-set', event.detail.value, setSetFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todas</IonSelectOption>
                  {(summary?.setNames ?? []).map((setName) => (
                    <IonSelectOption key={setName} value={setName}>{setName}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonSelect label="Pasta/etiqueta" value={categoryFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-category', event.detail.value, setCategoryFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todas</IonSelectOption>
                  {(summary?.categories ?? []).map((category) => (
                    <IonSelectOption key={category} value={category}>{category}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonSelect label="Acabamento" value={finishFilter} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-finish', event.detail.value, setFinishFilter, setFilterStorageError)
                }}>
                  <IonSelectOption value="all">Todos</IonSelectOption>
                  {(summary?.finishes ?? []).map((finish) => (
                    <IonSelectOption key={finish} value={finish}>{finish}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonCheckbox
                  checked={duplicatesOnly}
                  onIonChange={(event) => {
                    scrollElement?.scrollTo({ top: 0 })
                    updateStoredBoolean(
                      'carddex:collection-duplicates',
                      event.detail.checked,
                      setDuplicatesOnly,
                      setFilterStorageError,
                    )
                  }}
                >
                  Somente duplicadas
                </IonCheckbox>
                <IonCheckbox
                  checked={purchasePriceMissing}
                  onIonChange={(event) => {
                    scrollElement?.scrollTo({ top: 0 })
                    updateStoredBoolean(
                      'carddex:collection-purchase-price-missing',
                      event.detail.checked,
                      setPurchasePriceMissing,
                      setFilterStorageError,
                    )
                  }}
                >
                  Sem valor pago registrado
                </IonCheckbox>
                <IonSelect label="Ordenar" value={sortMode} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-sort', event.detail.value, setSortMode, setFilterStorageError)
                }}>
                  <IonSelectOption value="recent">Adicionadas recentemente</IonSelectOption>
                  <IonSelectOption value="name">Nome</IonSelectOption>
                  <IonSelectOption value="rarity">Raridade</IonSelectOption>
                  <IonSelectOption value="quantity">Quantidade</IonSelectOption>
                </IonSelect>
                <IonSelect label="Agrupar" value={groupMode} interface="popover" onIonChange={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  updateStoredChoice('carddex:collection-group', event.detail.value, setGroupMode, setFilterStorageError)
                }}>
                  <IonSelectOption value="set">Coleção</IonSelectOption>
                  <IonSelectOption value="language">Idioma</IonSelectOption>
                  <IonSelectOption value="category">Pasta/etiqueta</IonSelectOption>
                  <IonSelectOption value="none">Sem agrupamento</IonSelectOption>
                </IonSelect>
              </div>
              <div className="collection-preset-toolbar">
                <IonSelect
                  label="Filtros salvos"
                  interface="popover"
                  value={selectedPresetId}
                  onIonChange={(event) => applyPreset(String(event.detail.value ?? ''))}
                >
                  <IonSelectOption value="">Escolher filtro salvo</IonSelectOption>
                  {filterPresets.map((preset) => (
                    <IonSelectOption key={preset.id} value={preset.id}>{preset.name}</IonSelectOption>
                  ))}
                </IonSelect>
                <IonInput
                  aria-label="Nome do filtro salvo"
                  placeholder="Nome para salvar filtros atuais"
                  value={presetName}
                  onIonInput={(event) => setPresetName(String(event.detail.value ?? ''))}
                />
                <IonButton fill="outline" disabled={!presetName.trim()} onClick={saveCurrentPreset}>Salvar filtros</IonButton>
                <IonButton
                  fill="clear"
                  color="danger"
                  disabled={!selectedPresetId}
                  onClick={deleteSelectedPreset}
                >
                  Excluir filtro
                </IonButton>
              </div>
              <p className="source-note">O filtro por tipo usa os dados registrados ao adicionar a carta pelo catálogo; cartas antigas sem tipo não são classificadas até serem atualizadas.</p>
              </details>
            </div>

            {filterStorageError && <p className="form-error">{filterStorageError}</p>}
            {presetError && <p className="form-error" role="alert">{presetError}</p>}
            {batchEditMessage && <p className="success-note" role="status">{batchEditMessage}</p>}
            {removeMutation.isError && <p className="form-error">{removeMutation.error.message}</p>}
            {saveMutation.isError && <p className="form-error">{saveMutation.error.message}</p>}

            {summary && uniqueCount === 0 ? (
              <div className="album-empty-state">
                <div className="empty-card-stack" aria-hidden="true">✦</div>
                <h2>Seu álbum começa com uma carta</h2>
                <p>Encontre uma carta no catálogo e registre quantidade, conservação e valor pago.</p>
                <IonButton onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="empty-state"><h2>Nenhuma carta corresponde aos filtros</h2><p>Limpe a busca ou ajuste os filtros para ver seu álbum.</p></div>
            ) : (
              scrollError ? (
                <div className="empty-state error-state"><p>{scrollError}</p></div>
              ) : !scrollElement ? (
                <div className="loading-state" role="status"><IonSpinner name="crescent" /><span>Preparando seu álbum...</span></div>
              ) : (
                <Virtuoso
                  data={virtualRows}
                  customScrollParent={scrollElement}
                  computeItemKey={(_, row) => row.key}
                  increaseViewportBy={400}
                  endReached={() => {
                    if (collectionQuery.hasNextPage && !collectionQuery.isFetchingNextPage) {
                      void collectionQuery.fetchNextPage()
                    }
                  }}
                  itemContent={(_, row) => row.type === 'heading'
                    ? (
                      <section className="album-group album-virtual-heading">
                        <h2>{row.languageHeading ? `Idioma ${row.label.toUpperCase()}` : row.label}</h2>
                      </section>
                    )
                    : (
                      <div className={`album-grid album-grid--${viewMode} album-virtual-row`}>
                        {row.items.map((item) => (
                          <CollectionCard
                            key={item.key}
                            item={item}
                            mode={viewMode}
                            tradeQuantity={Math.min(tradeQuantities[item.key] ?? 0, Math.max(0, item.quantity - 1))}
                            onEdit={setEditingItem}
                            onRemove={setPendingRemoval}
                            selectionMode={selectionMode}
                            selected={selectedKeys.includes(item.key)}
                            onHistory={setHistoryItem}
                            onToggleSelection={(key, selected) => setSelectedKeys((current) => (
                              selected ? [...new Set([...current, key])] : current.filter((entry) => entry !== key)
                            ))}
                            onTradeChange={(key, quantity, maxAvailable) => tradeMutation.mutate({
                              key,
                              quantity,
                              maxAvailable,
                            })}
                          />
                        ))}
                      </div>
                    )}
                />
              )
            )}
          </>
        )}
      </IonContent>

      <IonModal isOpen={historyItem !== null} onDidDismiss={() => setHistoryItem(null)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Histórico da carta</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setHistoryItem(null)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          {historyItem && (
            <>
              <h2>{historyItem.name}</h2>
              <p>{historyItem.setName ?? 'Coleção não informada'} · {historyItem.cardNumber} · {(historyItem.language ?? 'en').toUpperCase()}</p>
              <p className="source-note" role="status">
                Estado atual: {syncQueueQuery.isError ? 'Não foi possível consultar a fila de sincronização' : currentHistorySyncLabel}
              </p>
              {historyQuery.isLoading || syncQueueQuery.isLoading ? (
                <div className="loading-state"><IonSpinner name="crescent" /><span>Consultando histórico...</span></div>
              ) : historyQuery.isError ? (
                <p className="form-error" role="alert">{historyQuery.error.message}</p>
              ) : historyQuery.data?.length ? (
                <div className="collection-history-list">
                  {historyQuery.data.map((entry: CollectionHistoryEntry, index) => (
                    <article className="scanner-batch-entry" key={entry.id}>
                      <strong>
                        {entry.action === 'added' ? 'Adicionada' : entry.action === 'updated' ? 'Alterada' : 'Removida'}
                        {' · '}
                        {entry.origin === 'other-device' ? 'outro aparelho' : 'neste aparelho'}
                      </strong>
                      <span>{new Date(entry.changedAt).toLocaleString('pt-BR')}</span>
                      <span>
                        {entry.snapshot.quantity} cópia(s) · {entry.snapshot.condition} · {entry.snapshot.finish}
                        {' · '}{(entry.snapshot.language ?? 'en').toUpperCase()}
                      </span>
                      {(entry.snapshot.category || entry.snapshot.storageLocation) && (
                        <span>{entry.snapshot.category ?? 'Sem pasta'} · {entry.snapshot.storageLocation ?? 'Local não informado'}</span>
                      )}
                      <span>
                        {index === 0 && historyIsPending && collectionSyncEnabled
                          ? 'Aguardando sincronização'
                          : entry.syncState === 'synced'
                          ? 'Sincronizada'
                          : entry.syncState === 'received'
                            ? 'Recebida pela nuvem'
                            : entry.syncState === 'pending'
                              ? 'Pendente'
                              : 'Local'}
                      </span>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="source-note">O histórico começa a ser registrado a partir desta versão; alterações anteriores não foram armazenadas.</p>
              )}
              {syncQueueQuery.isError && <p className="form-error" role="alert">{syncQueueQuery.error.message}</p>}
            </>
          )}
        </IonContent>
      </IonModal>

      <IonModal isOpen={duplicatesOpen} onDidDismiss={() => setDuplicatesOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Possíveis duplicatas</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setDuplicatesOpen(false)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <p className="source-note">Grupos sugeridos pela identidade do catálogo ou por nome, expansão e número. Compare idioma, acabamento e impressão; nada será mesclado ou alterado automaticamente.</p>
          {duplicatesQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /><span>Comparando cartas...</span></div>
          ) : duplicatesQuery.isError ? (
            <p className="form-error" role="alert">{duplicatesQuery.error.message}</p>
          ) : duplicatesQuery.data?.length ? (
            duplicatesQuery.data.map((group) => (
              <section className="scanner-batch-entry" key={group.map((item) => item.key).join('|')}>
                <h3>{group.length} impressões possivelmente relacionadas</h3>
                {group.map((item) => (
                  <article className="scanner-batch-heading" key={item.key}>
                    <CardArtwork
                      source={item.source}
                      cardId={item.cardId}
                      language={item.language}
                      fallbackUrl={item.imageSmall}
                      alt={item.name}
                      placeholderClassName="scanner-result-placeholder"
                    />
                    <span>
                      {item.name} · {item.setName ?? 'Coleção não informada'} · {item.cardNumber}
                      {' · '}{(item.language ?? 'en').toUpperCase()} · {item.finish} · {item.quantity} cópia(s)
                    </span>
                    <IonButton size="small" fill="clear" onClick={() => {
                      setDuplicatesOpen(false)
                      setEditingItem(item)
                    }}>
                      Conferir
                    </IonButton>
                  </article>
                ))}
              </section>
            ))
          ) : (
            <p className="source-note">Nenhum grupo provável foi encontrado com os dados disponíveis.</p>
          )}
        </IonContent>
      </IonModal>

      <IonModal isOpen={editingItem !== null} onDidDismiss={() => setEditingItem(null)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Editar posse</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setEditingItem(null)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          {editingItem && (
            <div className="collection-editor">
              <h2>{editingItem.name}</h2>
              <p>{editingItem.setName ?? 'Coleção não informada'} · {editingItem.cardNumber} · {editingItem.language ?? 'en'}</p>
              <IonInput label="Quantidade" type="number" min="1" value={editingItem.quantity} onIonInput={(event) => updateEditingItem({ quantity: Number(event.detail.value ?? 1) })} />
              <IonSelect label="Conservação" value={editingItem.condition} onIonChange={(event) => updateEditingItem({ condition: event.detail.value })}>
                {conditions.map((condition) => <IonSelectOption key={condition} value={condition}>{condition}</IonSelectOption>)}
              </IonSelect>
              <IonSelect label="Acabamento" value={editingItem.finish} onIonChange={(event) => updateEditingItem({ finish: event.detail.value })}>
                {['Normal', 'Holo', 'Reverse Holo', 'First Edition', 'Other'].map((finish) => <IonSelectOption key={finish} value={finish}>{finish}</IonSelectOption>)}
              </IonSelect>
              <IonInput label="Pasta/etiqueta" value={editingItem.category ?? ''} onIonInput={(event) => updateEditingItem({ category: String(event.detail.value ?? '') || undefined })} />
              <IonInput label="Data de aquisição" type="date" value={editingItem.acquiredAt ?? ''} onIonInput={(event) => updateEditingItem({ acquiredAt: String(event.detail.value ?? '') || undefined })} />
              <div className="purchase-input-row">
                <IonInput label="Valor pago por carta" type="number" min="0" step="0.01" value={editingItem.purchasePrice ?? ''} onIonInput={(event) => updateEditingItem({ purchasePrice: event.detail.value ? Number(event.detail.value) : undefined })} />
                <IonSelect label="Moeda" value={editingItem.purchaseCurrency ?? 'BRL'} onIonChange={(event) => updateEditingItem({ purchaseCurrency: event.detail.value })}>
                  <IonSelectOption value="BRL">BRL</IonSelectOption>
                  <IonSelectOption value="USD">USD</IonSelectOption>
                </IonSelect>
              </div>
              <IonInput label="Local de armazenamento" value={editingItem.storageLocation ?? ''} onIonInput={(event) => updateEditingItem({ storageLocation: String(event.detail.value ?? '') || undefined })} />
              <IonTextarea label="Observações" autoGrow value={editingItem.notes ?? ''} onIonInput={(event) => updateEditingItem({ notes: String(event.detail.value ?? '') || undefined })} />
              <IonButton
                expand="block"
                className="ion-margin-top"
                disabled={saveMutation.isPending || !Number.isInteger(editingItem.quantity) || editingItem.quantity < 1}
                onClick={() => saveMutation.mutate(editingItem)}
              >
                {saveMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
              </IonButton>
            </div>
          )}
        </IonContent>
      </IonModal>

      <IonModal isOpen={batchEditOpen} onDidDismiss={() => setBatchEditOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Editar {selectedKeys.length} carta(s)</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setBatchEditOpen(false)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <div className="collection-editor">
            <p>Os campos não selecionados permanecem como estão. Valores vazios apagam categoria ou local de armazenamento.</p>
            <IonSelect label="Conservação" value={batchCondition} onIonChange={(event) => setBatchCondition(String(event.detail.value))}>
              <IonSelectOption value="unchanged">Manter atual</IonSelectOption>
              {conditions.map((condition) => <IonSelectOption key={condition} value={condition}>{condition}</IonSelectOption>)}
            </IonSelect>
            <IonSelect label="Acabamento" value={batchFinish} onIonChange={(event) => setBatchFinish(String(event.detail.value))}>
              <IonSelectOption value="unchanged">Manter atual</IonSelectOption>
              {['Normal', 'Holo', 'Reverse Holo', 'First Edition', 'Other'].map((finish) => (
                <IonSelectOption key={finish} value={finish}>{finish}</IonSelectOption>
              ))}
            </IonSelect>
            <IonCheckbox checked={applyBatchCategory} onIonChange={(event) => setApplyBatchCategory(event.detail.checked)}>
              Aplicar categoria personalizada
            </IonCheckbox>
            {applyBatchCategory && (
              <IonInput label="Pasta/etiqueta" value={batchCategory} onIonInput={(event) => setBatchCategory(String(event.detail.value ?? ''))} />
            )}
            <IonCheckbox checked={applyBatchLocation} onIonChange={(event) => setApplyBatchLocation(event.detail.checked)}>
              Aplicar local de armazenamento
            </IonCheckbox>
            {applyBatchLocation && (
              <IonInput label="Local" value={batchLocation} onIonInput={(event) => setBatchLocation(String(event.detail.value ?? ''))} />
            )}
            {batchEditMutation.isError && <p className="form-error" role="alert">{batchEditMutation.error.message}</p>}
            <IonButton
              expand="block"
              disabled={batchEditMutation.isPending
                || (batchCondition === 'unchanged' && batchFinish === 'unchanged' && !applyBatchCategory && !applyBatchLocation)}
              onClick={() => batchEditMutation.mutate()}
            >
              {batchEditMutation.isPending ? 'Atualizando...' : 'Aplicar alterações'}
            </IonButton>
          </div>
        </IonContent>
      </IonModal>

      <IonModal isOpen={progressOpen} onDidDismiss={() => setProgressOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Progresso por expansão</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setProgressOpen(false)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <p className="source-note">O cálculo compara cartas únicas da sua coleção com os idiomas e expansões baixados neste dispositivo.</p>
          <p className="source-note">As metas ficam somente neste aparelho e não são incluídas na sincronização da coleção.</p>
          {progressQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /><span>Calculando progresso local...</span></div>
          ) : progressQuery.isError ? (
            <p className="form-error" role="alert">{progressQuery.error.message}</p>
          ) : progressQuery.data?.length ? (
            <>
              <IonSelect label="Idioma" value={progressLanguage} interface="popover" onIonChange={(event) => setProgressLanguage(String(event.detail.value))}>
                <IonSelectOption value="all">Todos</IonSelectOption>
                {availableProgressLanguages.map((language) => (
                  <IonSelectOption key={language} value={language}>{language.toUpperCase()}</IonSelectOption>
                ))}
              </IonSelect>
              <div className="set-progress-list">
                {visibleProgress.map((entry) => {
                  const planKey = collectionPlanService.keyFor(entry)
                  const plan = expansionPlans.get(planKey)
                  const targetDate = planDates[planKey] ?? plan?.targetDate ?? ''
                  const pace = plan ? calculateExpansionPace(entry.missingCards, plan.targetDate) : null
                  return (
                    <article className="set-progress-card" key={planKey}>
                      <div>
                        <strong>{entry.setName}</strong>
                        <span>{entry.language.toUpperCase()} · {entry.ownedCards}/{entry.totalCards} cartas · {entry.missingCards} faltantes</span>
                      </div>
                      <strong>{entry.percentage}%</strong>
                      <progress value={entry.percentage} max="100" aria-label={`${entry.percentage}% de ${entry.setName} em ${entry.language}`} />
                      <div className="set-progress-plan">
                        <IonInput
                          type="date"
                          label="Meta até"
                          value={targetDate}
                          onIonInput={(event) => setPlanDates((current) => ({
                            ...current,
                            [planKey]: String(event.detail.value ?? ''),
                          }))}
                        />
                        {plan && (
                          <span>
                            {entry.missingCards === 0
                              ? 'Meta concluída'
                              : pace?.cardsPerWeek === null
                                ? 'Prazo atingido; ajuste a data'
                                : `${pace?.cardsPerWeek} carta(s) por semana · ${pace?.daysRemaining} dia(s) restantes`}
                          </span>
                        )}
                        <div>
                          <IonButton
                            size="small"
                            disabled={!targetDate || saveExpansionPlanMutation.isPending}
                            onClick={() => saveExpansionPlanMutation.mutate({ progress: entry, targetDate })}
                          >
                            Salvar meta
                          </IonButton>
                          {plan && (
                            <IonButton
                              size="small"
                              fill="clear"
                              disabled={removeExpansionPlanMutation.isPending}
                              onClick={() => removeExpansionPlanMutation.mutate(planKey)}
                            >
                              Remover meta
                            </IonButton>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
              {expansionPlansQuery.isError && <p className="form-error" role="alert">{expansionPlansQuery.error.message}</p>}
              {saveExpansionPlanMutation.isError && <p className="form-error" role="alert">{saveExpansionPlanMutation.error.message}</p>}
              {removeExpansionPlanMutation.isError && <p className="form-error" role="alert">{removeExpansionPlanMutation.error.message}</p>}
            </>
          ) : (
            <div className="empty-state">
              <h2>Catálogo ainda não baixado</h2>
              <p>Baixe idiomas no catálogo para calcular a conclusão das expansões.</p>
              <IonButton onClick={() => navigate('/settings')}>Abrir configurações</IonButton>
            </div>
          )}
        </IonContent>
      </IonModal>

      <IonAlert
        isOpen={tradeShareConfirmation}
        header="Compartilhar lista de trocas?"
        message="O link será público para quem o receber e incluirá somente as cartas e a quantidade extra oferecida. Preços pagos, notas, localização e dados do perfil não serão enviados. Com conta confirmada, o link expira em 30 dias e pode ser revogado; no site público sem conta, o link direto não tem revogação."
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setTradeShareConfirmation(false) },
          {
            text: 'Criar e compartilhar',
            handler: () => tradeShareMutation.mutate(),
          },
        ]}
        onDidDismiss={() => setTradeShareConfirmation(false)}
      />

      <IonAlert
        isOpen={pendingRemoval !== null}
        header="Remover carta da coleção?"
        message={pendingRemoval ? `${pendingRemoval.name} será removida deste dispositivo. Esta ação não pode ser desfeita.` : ''}
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setPendingRemoval(null) },
          {
            text: 'Remover',
            role: 'destructive',
            handler: () => {
              if (pendingRemoval) removeMutation.mutate(pendingRemoval.key)
              setPendingRemoval(null)
            },
          },
        ]}
        onDidDismiss={() => setPendingRemoval(null)}
      />
    </IonPage>
  )
}
