import { useMutation, useQuery } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { Capacitor } from '@capacitor/core'
import { Printer } from '@capgo/capacitor-printer'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { collectionService } from '../services/collectionService'

export function PrintAlbumPage() {
  const navigate = useNavigate()
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const printMutation = useMutation({
    mutationFn: async () => {
      if (Capacitor.isNativePlatform()) {
        await Printer.printWebView({ name: 'CardDex - Minha coleção' })
        return
      }
      window.print()
    },
  })

  return (
    <IonPage className="print-album-page">
      <IonHeader className="print-album-screen-only">
        <IonToolbar>
          <IonTitle>Imprimir álbum</IonTitle>
          <IonButton slot="end" fill="clear" onClick={() => navigate('/collection')}>Voltar</IonButton>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        {collectionQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Preparando as páginas do álbum...</span></div>
        ) : collectionQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Não foi possível preparar o álbum</h2>
            <p>{collectionQuery.error.message}</p>
          </div>
        ) : !collectionQuery.data?.length ? (
          <div className="empty-state">
            <h2>Sua coleção está vazia</h2>
            <IonButton onClick={() => navigate('/collection')}>Voltar à coleção</IonButton>
          </div>
        ) : (
          <>
            <header className="print-album-heading">
              <div>
                <span className="eyebrow">CARDDEX · ÁLBUM PARA IMPRESSÃO</span>
                <h1>Minha coleção</h1>
                <p>{collectionQuery.data.length.toLocaleString('pt-BR')} cartas únicas</p>
              </div>
              <div className="print-album-screen-only">
                <IonButton disabled={printMutation.isPending} onClick={() => printMutation.mutate()}>
                  {printMutation.isPending ? 'Preparando impressão...' : 'Imprimir / salvar PDF'}
                </IonButton>
              </div>
            </header>
            {printMutation.isError && <p className="form-error" role="alert">{printMutation.error.message}</p>}
            <div className="print-album-grid">
              {collectionQuery.data.map((item) => (
                <article className="print-album-card" key={item.key}>
                  <CardArtwork
                    source={item.source}
                    cardId={item.cardId}
                    language={item.language}
                    fallbackUrl={item.imageSmall}
                    alt={item.name}
                    imageClassName="print-album-art"
                    placeholderClassName="print-album-art-placeholder"
                    eager
                  />
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.setName ?? 'Expansão não informada'} · {item.cardNumber}</span>
                    <span>{item.language?.toUpperCase() ?? 'EN'} · {item.quantity} cópia(s)</span>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
