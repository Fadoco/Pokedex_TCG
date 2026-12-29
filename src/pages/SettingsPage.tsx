import { IonButton, IonContent, IonHeader, IonItem, IonList, IonPage, IonSelect, IonSelectOption, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../store/appStore'
import { catalogLanguages } from '../interfaces/catalogLanguage'

export function SettingsPage() {
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const setCatalogLanguage = useAppStore((state) => state.setCatalogLanguage)
  const navigate = useNavigate()

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Ajustes</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <IonList inset>
          <IonItem>
            <IonSelect
              label="Idioma inicial do scanner"
              interface="popover"
              value={catalogLanguage}
              onIonChange={(event) => {
                const language = event.detail.value
                if (catalogLanguages.some((entry) => entry.code === language)) setCatalogLanguage(language)
              }}
            >
              {catalogLanguages.map((language) => (
                <IonSelectOption key={language.code} value={language.code}>{language.name}</IonSelectOption>
              ))}
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonSelect
              label="Tema"
              value={theme}
              onIonChange={(event) => setTheme(event.detail.value)}
            >
              <IonSelectOption value="dark">Escuro</IonSelectOption>
              <IonSelectOption value="light">Claro</IonSelectOption>
            </IonSelect>
          </IonItem>
        </IonList>
        <IonButton expand="block" fill="outline" onClick={() => navigate('/compare')}>Abrir comparador de cartas</IonButton>
      </IonContent>
    </IonPage>
  )
}
