import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAlert,
  IonButton,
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
import type { CardCondition, UserCollectionItem } from '../interfaces/collection'
import { useIonContentScrollParent } from '../hooks/useIonContentScrollParent'
import { useResponsiveGridColumns } from '../hooks/useResponsiveGridColumns'

type ViewMode = 'album' | 'large' | 'compact' | 'list'
type GroupMode = 'none' | 'set' | 'language' | 'category'
type SortMode = 'recent' | 'name' | 'rarity' | 'quantity'
type CollectionVirtualRow =
  | { key: string; type: 'heading'; label: string; languageHeading: boolean }
  | { key: string; type: 'cards'; items: UserCollectionItem[] }

const viewOptions: Array<{ value: ViewMode; label: string }> = [
  { value: 'album', label: 'Álbum' },
  { value: 'large', label: 'Grade grande' },
  { value: 'compact', label: 'Compacta' },
  { value: 'list', label: 'Lista' },
]

const conditions: CardCondition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged']
const emptyCollection: UserCollectionItem[] = []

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

function CollectionCard({
  item,
  mode,
  onEdit,
  onRemove,
}: {
  item: UserCollectionItem
  mode: ViewMode
  onEdit: (item: UserCollectionItem) => void
  onRemove: (item: UserCollectionItem) => void
}) {
  const navigate = useNavigate()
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
        <span className="album-card-tags">
          {item.rarity && <span>{item.rarity}</span>}
          <span>{item.language ?? 'en'}</span>
        </span>
        {mode !== 'compact' && mode !== 'album' && (
          <span>{item.condition} · {item.finish}</span>
        )}
        <div className="album-card-actions">
          <button type="button" onClick={() => onEdit(item)}>Editar posse</button>
          <button
            type="button"
            onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language ?? 'en'}`)}
          >
            Detalhes
          </button>
          <button type="button" className="album-remove" onClick={() => onRemove(item)}>Remover</button>
        </div>
      </div>
    </article>
  )
}

export function CollectionPage() {
  const backupInput = useRef<HTMLInputElement>(null)
  const [backupMessage, setBackupMessage] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('carddex:collection-view')
    return viewOptions.some((option) => option.value === saved) ? saved as ViewMode : 'album'
  })
  const [conditionFilter, setConditionFilter] = useState<string>(() => storedChoice(
    'carddex:collection-condition',
    ['all', ...conditions] as const,
    'all',
  ))
  const [languageFilter, setLanguageFilter] = useState<string>(() => localStorage.getItem('carddex:collection-language') ?? 'all')
  const [groupMode, setGroupMode] = useState<GroupMode>(() => storedChoice(
    'carddex:collection-group',
    ['none', 'set', 'language', 'category'] as const,
    'set',
  ))
  const [sortMode, setSortMode] = useState<SortMode>(() => storedChoice(
    'carddex:collection-sort',
    ['recent', 'name', 'rarity', 'quantity'] as const,
    'recent',
  ))
  const [editingItem, setEditingItem] = useState<UserCollectionItem | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<UserCollectionItem | null>(null)
  const [filterStorageError, setFilterStorageError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { contentRef, scrollElement, scrollError } = useIonContentScrollParent()
  const columns = useResponsiveGridColumns(viewMode)
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => collectionService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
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
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['user-collection'] })
      setEditingItem(null)
    },
  })
  const items = collectionQuery.data ?? emptyCollection
  const totalQuantity = items.reduce((total, item) => total + item.quantity, 0)
  const duplicateQuantity = items.reduce((total, item) => total + Math.max(item.quantity - 1, 0), 0)
  const investedByCurrency = items.reduce<Record<string, number>>((totals, item) => {
    if (item.purchasePrice !== undefined && item.purchaseCurrency) {
      totals[item.purchaseCurrency] = (totals[item.purchaseCurrency] ?? 0) + item.purchasePrice * item.quantity
    }
    return totals
  }, {})

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return [...items]
      .filter((item) => conditionFilter === 'all' || item.condition === conditionFilter)
      .filter((item) => languageFilter === 'all' || (item.language ?? 'en') === languageFilter)
      .filter((item) => !normalizedQuery || [
        item.name, item.setName, item.cardNumber, item.rarity, item.category, item.notes,
      ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery)))
      .sort((left, right) => {
        if (sortMode === 'name') return left.name.localeCompare(right.name)
        if (sortMode === 'rarity') return (left.rarity ?? '').localeCompare(right.rarity ?? '')
        if (sortMode === 'quantity') return right.quantity - left.quantity
        return right.updatedAt.localeCompare(left.updatedAt)
      })
  }, [conditionFilter, items, languageFilter, query, sortMode])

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

  const downloadFile = (name: string, content: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const exportCsv = async () => {
    try {
      downloadFile('carddex-colecao.csv', `\uFEFF${await collectionService.exportCsv()}`, 'text/csv;charset=utf-8')
      setBackupMessage('CSV exportado.')
      setBackupError(null)
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Falha ao exportar CSV')
    }
  }

  const exportBackup = async () => {
    try {
      const backup = await collectionService.createBackup()
      downloadFile('carddex-backup.json', JSON.stringify(backup, null, 2), 'application/json;charset=utf-8')
      setBackupMessage('Backup da coleção exportado.')
      setBackupError(null)
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Falha ao criar backup')
    }
  }

  const restoreBackup = async (file?: File) => {
    if (!file) return
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo de backup deve ter no máximo 10 MB')
      const importedCount = await collectionService.restoreBackup(JSON.parse(await file.text()) as unknown)
      await queryClient.invalidateQueries({ queryKey: ['user-collection'] })
      setBackupMessage(`${importedCount} carta(s) restaurada(s). Os registros existentes foram preservados.`)
      setBackupError(null)
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Falha ao restaurar backup')
      setBackupMessage(null)
    } finally {
      if (backupInput.current) backupInput.current.value = ''
    }
  }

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
                <p>{totalQuantity.toLocaleString('pt-BR')} exemplares · {items.length.toLocaleString('pt-BR')} cartas únicas</p>
              </div>
              <button type="button" className="album-add-button" onClick={() => navigate('/catalog')}>
                + Adicionar cartas
              </button>
            </section>

            <section className="collection-stats">
              <article><strong>{totalQuantity.toLocaleString('pt-BR')}</strong><span>Exemplares</span></article>
              <article><strong>{items.length.toLocaleString('pt-BR')}</strong><span>Cartas únicas</span></article>
              <article><strong>{duplicateQuantity.toLocaleString('pt-BR')}</strong><span>Duplicadas</span></article>
              {Object.entries(investedByCurrency).map(([currency, amount]) => (
                <article key={currency}>
                  <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(amount)}</strong>
                  <span>Investido registrado · {currency}</span>
                </article>
              ))}
            </section>

            <div className="collection-toolbar">
              <IonSearchbar
                value={query}
                debounce={250}
                placeholder="Buscar por nome, coleção, número ou categoria"
                onIonInput={(event) => {
                  scrollElement?.scrollTo({ top: 0 })
                  setQuery(String(event.detail.value ?? ''))
                }}
              />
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
                  {[...new Set(items.map((item) => item.language ?? 'en'))].sort().map((language) => (
                    <IonSelectOption key={language} value={language}>{language.toUpperCase()}</IonSelectOption>
                  ))}
                </IonSelect>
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
                  <IonSelectOption value="category">Categoria personalizada</IonSelectOption>
                  <IonSelectOption value="none">Sem agrupamento</IonSelectOption>
                </IonSelect>
              </div>
              <div className="collection-view-switcher" role="group" aria-label="Modo de visualização">
                {viewOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={viewMode === option.value}
                    onClick={() => {
                      scrollElement?.scrollTo({ top: 0 })
                      updateStoredChoice('carddex:collection-view', option.value, setViewMode, setFilterStorageError)
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <section className="collection-tools">
              <IonButton size="small" fill="outline" disabled={items.length === 0} onClick={() => void exportCsv()}>Exportar CSV</IonButton>
              <IonButton size="small" fill="outline" onClick={() => void exportBackup()}>Criar backup</IonButton>
              <IonButton size="small" fill="outline" onClick={() => backupInput.current?.click()}>Restaurar backup</IonButton>
              <input ref={backupInput} className="hidden-input" type="file" accept="application/json,.json" onChange={(event) => void restoreBackup(event.currentTarget.files?.[0])} />
            </section>
            <p className="source-note">Os backups JSON versão 1 continuam compatíveis. Imagens personalizadas permanecem neste dispositivo.</p>
            {backupMessage && <p className="success-note">{backupMessage}</p>}
            {backupError && <p className="form-error">{backupError}</p>}
            {filterStorageError && <p className="form-error">{filterStorageError}</p>}
            {removeMutation.isError && <p className="form-error">{removeMutation.error.message}</p>}
            {saveMutation.isError && <p className="form-error">{saveMutation.error.message}</p>}

            {items.length === 0 ? (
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
                            onEdit={setEditingItem}
                            onRemove={setPendingRemoval}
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
              <IonInput label="Categoria personalizada" value={editingItem.category ?? ''} onIonInput={(event) => updateEditingItem({ category: String(event.detail.value ?? '') || undefined })} />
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
