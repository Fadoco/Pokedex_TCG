import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { comparisonService } from '../services/comparisonService'
import type { ComparisonCard } from '../interfaces/comparison'

function ComparisonValue({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="comparison-value">
      <span>{label}</span>
      <strong>{value === undefined || value === '' ? 'Nao informado' : value}</strong>
    </div>
  )
}

function CompareColumn({ card, onRemove }: { card: ComparisonCard; onRemove: (card: ComparisonCard) => void }) {
  return (
    <article className="compare-column">
      <CardArtwork
        source={card.source}
        cardId={card.id}
        language={card.language ?? 'en'}
        fallbackUrl={card.imageSmall}
        alt={card.name}
        placeholderClassName="compare-image-placeholder"
      />
      <h2>{card.name}</h2>
      <span className="compare-set">{card.setName ?? 'Colecao nao informada'} · {card.localNumber} · {(card.language ?? 'en').toUpperCase()}</span>
      <ComparisonValue label="HP" value={card.hp} />
      <ComparisonValue label="Raridade" value={card.rarity} />
      <ComparisonValue
        label="Ataques"
        value={card.attacks.length ? card.attacks.map((attack) => `${attack.name}${attack.damage ? ` (${attack.damage})` : ''}`).join(', ') : undefined}
      />
      <ComparisonValue label="Habilidades" value={card.abilities.join(', ')} />
      <ComparisonValue label="Fraquezas" value={card.weaknesses.join(', ')} />
      <ComparisonValue label="Resistencias" value={card.resistances.join(', ')} />
      <ComparisonValue label="Custo de recuo" value={card.retreatCost} />
      <IonButton size="small" fill="clear" color="danger" onClick={() => onRemove(card)}>Remover</IonButton>
    </article>
  )
}

export function ComparePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const cardsQuery = useQuery({
    queryKey: ['card-comparison'],
    queryFn: () => comparisonService.list(),
  })
  const removeMutation = useMutation({
    mutationFn: async (card: ComparisonCard) => comparisonService.remove(card.source, card.id, card.language ?? 'en'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['card-comparison'] }),
  })
  const cards = cardsQuery.data ?? []

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Comparador</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <div className="compare-intro">
          <div>
            <h1>Comparar cartas</h1>
            <p>Adicione ate tres cartas pelos detalhes do catalogo.</p>
          </div>
          <IonButton fill="outline" onClick={() => navigate('/catalog')}>Abrir catalogo</IonButton>
        </div>
        {cardsQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Falha ao carregar comparador</h2>
            <p>{cardsQuery.error.message}</p>
          </div>
        ) : cards.length === 0 ? (
          <div className="empty-state">
            <h2>Nenhuma carta selecionada</h2>
            <p>Abra uma carta e toque em “Adicionar ao comparador”.</p>
          </div>
        ) : (
          <div className="compare-scroll">
            <div className="compare-grid">
              {cards.map((card) => (
                <CompareColumn
                  key={`${card.source}:${card.language ?? 'en'}:${card.id}`}
                  card={card}
                  onRemove={(item) => removeMutation.mutate(item)}
                />
              ))}
            </div>
          </div>
        )}
        {removeMutation.isError && <p className="form-error">{removeMutation.error.message}</p>}
      </IonContent>
    </IonPage>
  )
}
