import { useEffect, useRef, useState } from 'react'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { useAppStore } from '../store/appStore'
import type { CatalogCard } from '../interfaces/card'
import { extractCardSearchTerms, recognizeCardImage, searchScannedCard } from '../services/cardScanService'

function formatProgress(status: string, progress: number) {
  const percent = Math.round(progress * 100)
  if (status === 'recognizing text') return `Lendo a carta... ${percent}%`
  if (status === 'loading language traineddata') return `Preparando OCR em ingles... ${percent}%`
  if (status === 'loading tesseract core') return 'Preparando o mecanismo local de OCR...'
  return 'Preparando leitura da imagem...'
}

export function ScannerPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [recognizedText, setRecognizedText] = useState('')
  const [searchText, setSearchText] = useState('')
  const [collectorNumber, setCollectorNumber] = useState<string>()
  const [cards, setCards] = useState<CatalogCard[]>([])
  const [isScanning, setIsScanning] = useState(false)
  const [progressText, setProgressText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const navigate = useNavigate()

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const search = async (query: string, number = collectorNumber) => {
    if (!query.trim()) {
      setCards([])
      setHasSearched(false)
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
        <IonButton expand="block" onClick={() => inputRef.current?.click()} disabled={isScanning}>
          {isScanning ? 'Lendo imagem...' : 'Abrir camera ou escolher foto'}
        </IonButton>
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
                <button
                  type="button"
                  className="scanner-result-card"
                  key={`${card.source}-${card.language}-${card.id}`}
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
                  <span><strong>{card.name}</strong><small>{card.setName ?? 'Colecao nao informada'} · {card.localNumber}</small></span>
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="source-note">Na primeira leitura, o mecanismo OCR e os dados em ingles podem precisar de internet. A foto nao e enviada a um servidor.</p>
      </IonContent>
    </IonPage>
  )
}
