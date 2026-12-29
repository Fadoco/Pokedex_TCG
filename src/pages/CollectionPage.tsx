import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { collectionService } from '../services/collectionService'
import type { UserCollectionItem } from '../interfaces/collection'

function CollectionCard({ item, onRemove }: { item: UserCollectionItem; onRemove: (key: string) => void }) {
  const navigate = useNavigate()
  return (
    <article className="collection-card">
      <button
        className="collection-card-main"
        type="button"
        onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language ?? 'en'}`)}
      >
        <CardArtwork
          source={item.source}
          cardId={item.cardId}
          fallbackUrl={item.imageSmall}
          alt={item.name}
          placeholderClassName="collection-card-placeholder"
        />
        <span className="collection-card-copy">
          <strong>{item.name}</strong>
          <span>{item.setName ?? 'Colecao nao informada'} · {item.cardNumber}</span>
          <span>Qtd. {item.quantity} · {item.condition} · {item.finish}</span>
          {item.purchasePrice !== undefined && item.purchaseCurrency && (
            <span>Pago: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: item.purchaseCurrency }).format(item.purchasePrice)}</span>
          )}
          {item.storageLocation && <span>Local: {item.storageLocation}</span>}
        </span>
      </button>
      <IonButton size="small" fill="clear" color="danger" onClick={() => onRemove(item.key)} aria-label={`Remover ${item.name}`}>
        Remover
      </IonButton>
    </article>
  )
}

export function CollectionPage() {
  const backupInput = useRef<HTMLInputElement>(null)
  const [backupMessage, setBackupMessage] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => collectionService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
  })
  const items = collectionQuery.data ?? []
  const totalQuantity = items.reduce((total, item) => total + item.quantity, 0)
  const duplicateQuantity = items.reduce((total, item) => total + Math.max(item.quantity - 1, 0), 0)
  const invested = items.reduce((total, item) => {
    if (item.purchaseCurrency === 'BRL') return total + (item.purchasePrice ?? 0) * item.quantity
    return total
  }, 0)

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

  const exportCsv = () => {
    try {
      downloadFile('pokedex-tcg-colecao.csv', `\uFEFF${collectionService.exportCsv()}`, 'text/csv;charset=utf-8')
      setBackupMessage('CSV exportado.')
      setBackupError(null)
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Falha ao exportar CSV')
    }
  }

  const exportBackup = () => {
    try {
      const backup = collectionService.createBackup()
      downloadFile(
        'pokedex-tcg-backup.json',
        JSON.stringify(backup, null, 2),
        'application/json;charset=utf-8',
      )
      setBackupMessage('Backup da colecao exportado.')
      setBackupError(null)
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Falha ao criar backup')
    }
  }

  const restoreBackup = async (file?: File) => {
    if (!file) return
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo de backup deve ter no maximo 10 MB')
      const importedCount = collectionService.restoreBackup(JSON.parse(await file.text()) as unknown)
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

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Minha colecao</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        {collectionQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Carregando colecao...</span></div>
        ) : collectionQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Falha ao carregar colecao</h2>
            <p>{collectionQuery.error.message}</p>
          </div>
        ) : (
          <>
            <section className="collection-tools">
              <IonButton size="small" fill="outline" disabled={items.length === 0} onClick={exportCsv}>Exportar CSV</IonButton>
              <IonButton size="small" fill="outline" onClick={exportBackup}>Criar backup</IonButton>
              <IonButton size="small" fill="outline" onClick={() => backupInput.current?.click()}>Restaurar backup</IonButton>
              <input
                ref={backupInput}
                className="hidden-input"
                type="file"
                accept="application/json,.json"
                onChange={(event) => void restoreBackup(event.currentTarget.files?.[0])}
              />
            </section>
            <p className="source-note">Restaurar mescla cartas e atualiza IDs repetidos. Imagens locais personalizadas ficam armazenadas separadamente.</p>
            {backupMessage && <p className="success-note">{backupMessage}</p>}
            {backupError && <p className="form-error">{backupError}</p>}
            <section className="collection-stats">
              <article><strong>{totalQuantity}</strong><span>Cartas no total</span></article>
              <article><strong>{items.length}</strong><span>Cartas diferentes</span></article>
              <article><strong>{duplicateQuantity}</strong><span>Duplicadas</span></article>
              <article><strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(invested)}</strong><span>Investido registrado em BRL</span></article>
            </section>
            {removeMutation.isError && <p className="form-error">{removeMutation.error.message}</p>}
            {items.length === 0 ? (
              <div className="empty-state">
                <h2>Sua colecao pessoal</h2>
                <p>Abra uma carta no catalogo e escolha “Adicionar a minha colecao”.</p>
              </div>
            ) : (
              <div className="collection-list">
                {items.map((item) => (
                  <CollectionCard key={item.key} item={item} onRemove={(key) => removeMutation.mutate(key)} />
                ))}
              </div>
            )}
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
