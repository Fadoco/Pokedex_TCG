import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { useAppStore } from '../store/appStore'
import type { CatalogCard } from '../interfaces/card'
import {
  extractCardSearchTerms,
  maxCardImageBatchSize,
  recognizeCardImage,
  recognizeCardImages,
  searchScannedCard,
} from '../services/cardScanService'
import { collectionService } from '../services/collectionService'

interface BatchScanEntry {
  id: string
  fileName: string
  recognizedText: string
  candidates: CatalogCard[]
  selectedKey?: string
  error?: string
}

function cardKey(card: CatalogCard) {
  return `${card.source}:${card.language}:${card.id}`
}

function formatProgress(status: string, progress: number) {
  const percent = Math.round(progress * 100)
  if (status === 'recognizing text') return `Lendo a carta... ${percent}%`
  if (status === 'loading language traineddata') return `Preparando OCR em ingles... ${percent}%`
  if (status === 'loading tesseract core') return 'Preparando o mecanismo local de OCR...'
  return 'Preparando leitura da imagem...'
}

export function ScannerPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const batchInputRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [recognizedText, setRecognizedText] = useState('')
  const [searchText, setSearchText] = useState('')
  const [collectorNumber, setCollectorNumber] = useState<string>()
  const [cards, setCards] = useState<CatalogCard[]>([])
  const [isScanning, setIsScanning] = useState(false)
  const [progressText, setProgressText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const [batchResults, setBatchResults] = useState<BatchScanEntry[]>([])
  const [batchSuccess, setBatchSuccess] = useState<string | null>(null)
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const addBatchMutation = useMutation({
    mutationFn: async (selectedCards: CatalogCard[]) => {
      await collectionService.addCopies(selectedCards)
      return selectedCards.length
    },
    onSuccess: async (count) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
      ])
      setBatchResults([])
      setBatchSuccess(`${count} leitura(s) adicionada(s) à coleção. Cópias existentes foram somadas.`)
    },
  })
  const addScannedMutation = useMutation({
    mutationFn: async (card: CatalogCard) => {
      await collectionService.addCopies([card])
      return card
    },
    onSuccess: async (card) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-collection'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-page'] }),
        queryClient.invalidateQueries({ queryKey: ['user-collection-summary'] }),
      ])
      setBatchSuccess(`${card.name} adicionada à coleção. Revise os detalhes de posse na tela da coleção.`)
    },
  })

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const search = async (query: string, number = collectorNumber) => {
    if (!query.trim()) {
      setCards([])
      setHasSearched(false)
      setBatchSuccess(null)
      return
    }

    setError(null)
    setHasSearched(true)
    try {
      const results = await searchScannedCard(query.trim(), number, catalogLanguage)
      setCards(results)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Nao foi possivel pesquisar no catalogo')
      setCards([])
    }
  }

  const readImage = async (file?: File) => {
    if (!file) return
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl(URL.createObjectURL(file))
    setRecognizedText('')
    setCards([])
    setHasSearched(false)
    setError(null)
    setIsScanning(true)
    try {
      const text = await recognizeCardImage(file, (status, progress) => {
        setProgressText(formatProgress(status, progress))
      })
      setRecognizedText(text)
      const terms = extractCardSearchTerms(text)
      setSearchText(terms.query)
      setCollectorNumber(terms.collectorNumber)
      setProgressText('')
      if (terms.query) await search(terms.query, terms.collectorNumber)
      else setError('Nao consegui ler o nome ou numero. Digite o que aparece na carta.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao ler a imagem')
    } finally {
      setIsScanning(false)
      setProgressText('')
    }
  }

  const scanBatch = async (files: FileList | null) => {
    const selectedFiles = Array.from(files ?? [])
    if (selectedFiles.length === 0) return
    if (selectedFiles.length > maxCardImageBatchSize) {
      setError(`Selecione no máximo ${maxCardImageBatchSize} imagens por lote.`)
      return
    }

    setError(null)
    setBatchSuccess(null)
    setBatchResults([])
    setIsScanning(true)
    const processed: BatchScanEntry[] = []
    try {
      const recognitions = await recognizeCardImages(selectedFiles, (index, total, status, progress) => {
        const fileName = selectedFiles[index]?.name ?? 'imagem'
        setProgressText(`${fileName} · ${index + 1}/${total} · ${formatProgress(status, progress)}`)
      })
      for (const [index, file] of selectedFiles.entries()) {
        const id = `${file.name}:${file.lastModified}:${index}`
        const recognition = recognitions[index]
        if (recognition.error) {
          processed.push({
            id,
            fileName: file.name,
            recognizedText: '',
            candidates: [],
            error: recognition.error,
          })
          setBatchResults([...processed])
          continue
        }
        const text = recognition.text ?? ''
        try {
          const terms = extractCardSearchTerms(text)
          if (!terms.query) {
            processed.push({
              id,
              fileName: file.name,
              recognizedText: text,
              candidates: [],
              error: 'Não foi possível reconhecer um nome ou número para pesquisar.',
            })
          } else {
            const candidates = await searchScannedCard(terms.query, terms.collectorNumber, catalogLanguage)
            processed.push({
              id,
              fileName: file.name,
              recognizedText: text,
              candidates,
              selectedKey: candidates.length === 1 ? cardKey(candidates[0]) : undefined,
              error: candidates.length === 0 ? 'Nenhum resultado. Confira o catálogo baixado e pesquise esta carta individualmente.' : undefined,
            })
          }
        } catch (caught) {
          processed.push({
            id,
            fileName: file.name,
            recognizedText: '',
            candidates: [],
            error: caught instanceof Error ? caught.message : 'Falha ao processar esta imagem',
          })
        }
        setBatchResults([...processed])
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Falha ao preparar o OCR em lote'
      for (const [index, file] of selectedFiles.entries()) {
        processed.push({
          id: `${file.name}:${file.lastModified}:${index}`,
          fileName: file.name,
          recognizedText: '',
          candidates: [],
          error: message,
        })
      }
      setBatchResults([...processed])
    } finally {
      setIsScanning(false)
      setProgressText('')
    }
  }

  const selectBatchCard = (entryId: string, selectedKey: string) => {
    setBatchResults((current) => current.map((entry) => (
      entry.id === entryId
        ? { ...entry, selectedKey: entry.selectedKey === selectedKey ? undefined : selectedKey }
        : entry
    )))
  }

  const selectedBatchCards = batchResults.flatMap((entry) => (
    entry.candidates.filter((card) => cardKey(card) === entry.selectedKey).slice(0, 1)
  ))

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Identificar carta</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <section className="scanner-intro">
          <span className="eyebrow">LEITURA NO DISPOSITIVO</span>
          <h1>Encontre uma carta pela foto</h1>
          <p>Fotografe a carta ou escolha uma imagem. O OCR le o texto localmente; confira os resultados antes de abrir.</p>
        </section>

        <input
          ref={inputRef}
          className="hidden-input"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => {
            void readImage(event.currentTarget.files?.[0])
            event.currentTarget.value = ''
          }}
        />
        <input
          ref={batchInputRef}
          className="hidden-input"
          type="file"
          accept="image/*"
          multiple
          onChange={(event) => {
            void scanBatch(event.currentTarget.files)
            event.currentTarget.value = ''
          }}
        />
        <IonButton expand="block" onClick={() => inputRef.current?.click()} disabled={isScanning}>
          {isScanning ? 'Lendo imagem...' : 'Abrir camera ou escolher foto'}
        </IonButton>
        <details className="scanner-batch-panel">
          <summary>Processar várias cartas</summary>
          <IonButton
            expand="block"
            fill="outline"
            onClick={() => batchInputRef.current?.click()}
            disabled={isScanning}
          >
            Escolher várias fotos
          </IonButton>
          <p className="source-note">O lote aceita até {maxCardImageBatchSize} imagens. Revise os resultados e selecione uma correspondência por foto antes de adicionar.</p>
        </details>
        {previewUrl && <img className="scanner-preview" src={previewUrl} alt="Imagem selecionada para leitura" />}
        {isScanning && (
          <div className="scanner-progress" role="status" aria-live="polite">
            <IonSpinner name="crescent" />
            <span>{progressText || 'Iniciando OCR...'}</span>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}

        {recognizedText && (
          <details className="scanner-recognition">
            <summary>Texto lido da foto</summary>
            <pre>{recognizedText}</pre>
          </details>
        )}

        <form
          className="scanner-search-form"
          onSubmit={(event) => {
            event.preventDefault()
            void search(searchText)
          }}
        >
          <label htmlFor="scanner-search">Nome ou numero da carta</label>
          <input
            id="scanner-search"
            value={searchText}
            onChange={(event) => {
              setSearchText(event.currentTarget.value)
              setCollectorNumber(undefined)
            }}
            placeholder="Ex.: Pikachu ou 025"
          />
          <IonButton expand="block" type="submit" disabled={!searchText.trim() || isScanning}>Pesquisar catalogo</IonButton>
        </form>

        {hasSearched && (
          <section className="scanner-results" aria-live="polite">
            <h2>{cards.length ? `${cards.length} resultado(s)` : 'Nenhuma carta encontrada'}</h2>
            {cards.length === 0 && <p>Edite o texto reconhecido ou sincronize o idioma escolhido no Catalogo.</p>}
            <div className="scanner-result-list">
              {cards.map((card) => (
                  <article className="scanner-result-entry" key={`${card.source}-${card.language}-${card.id}`}>
                    <button
                      type="button"
                      className="scanner-result-card"
                      onClick={() => navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${card.language}`)}
                    >
                      <CardArtwork
                        source={card.source}
                        cardId={card.id}
                        language={card.language}
                        fallbackUrl={card.imageSmall}
                        alt={card.name}
                        placeholderClassName="scanner-result-placeholder"
                      />
                      <span><strong>{card.name}</strong><small>{card.setName ?? 'Colecao nao informada'} · {card.localNumber} · {card.language.toUpperCase()}</small></span>
                    </button>
                    <IonButton
                      size="small"
                      aria-label={`Adicionar ${card.name} à coleção`}
                      disabled={addScannedMutation.isPending}
                      onClick={() => addScannedMutation.mutate(card)}
                    >
                      Adicionar esta correspondência
                    </IonButton>
                  </article>
              ))}
            </div>
          </section>
        )}
        {addScannedMutation.isError && <p className="form-error" role="alert">{addScannedMutation.error.message}</p>}
        {batchSuccess && <p className="success-note" role="status">{batchSuccess}</p>}
        {batchResults.length > 0 && (
          <section className="scanner-batch" aria-live="polite">
            <div className="profile-section-heading">
              <div><span className="eyebrow">REVISÃO ANTES DE SALVAR</span><h2>{batchResults.length} imagem(ns) analisada(s)</h2></div>
              <IonButton
                size="small"
                disabled={!selectedBatchCards.length || addBatchMutation.isPending}
                onClick={() => addBatchMutation.mutate(selectedBatchCards)}
              >
                {addBatchMutation.isPending ? 'Salvando...' : `Adicionar selecionadas (${selectedBatchCards.length})`}
              </IonButton>
            </div>
            {batchResults.map((entry) => (
              <article className="scanner-batch-entry" key={entry.id}>
                <div className="scanner-batch-heading">
                  <strong>{entry.fileName}</strong>
                  <span>{entry.selectedKey ? 'Correspondência selecionada' : 'Selecione uma correspondência'}</span>
                </div>
                {entry.error && <p className="form-error" role="alert">{entry.error}</p>}
                {entry.recognizedText && (
                  <details className="scanner-recognition">
                    <summary>Texto lido</summary>
                    <pre>{entry.recognizedText}</pre>
                  </details>
                )}
                {entry.candidates.length > 0 && (
                  <div className="scanner-result-list">
                    {entry.candidates.map((card) => (
                      <button
                        type="button"
                        className="scanner-result-card"
                        key={cardKey(card)}
                        aria-pressed={entry.selectedKey === cardKey(card)}
                        onClick={() => selectBatchCard(entry.id, cardKey(card))}
                      >
                        <CardArtwork
                          source={card.source}
                          cardId={card.id}
                          language={card.language}
                          fallbackUrl={card.imageSmall}
                          alt={card.name}
                          placeholderClassName="scanner-result-placeholder"
                        />
                        <span><strong>{card.name}</strong><small>{card.setName ?? 'Coleção não informada'} · {card.localNumber} · {card.language.toUpperCase()}</small></span>
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
            {addBatchMutation.isError && <p className="form-error" role="alert">{addBatchMutation.error.message}</p>}
          </section>
        )}
        <p className="source-note">Na primeira leitura, o mecanismo OCR e os dados em ingles podem precisar de internet. A foto nao e enviada a um servidor.</p>
      </IonContent>
    </IonPage>
  )
}
