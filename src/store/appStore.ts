import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'

type Theme = 'dark' | 'light'

interface AppState {
  theme: Theme
  setTheme: (theme: Theme) => void
  catalogLanguage: CatalogLanguage
  setCatalogLanguage: (language: CatalogLanguage) => void
  onboardingComplete: boolean
  setOnboardingComplete: (complete: boolean) => void
  databaseReady: boolean
  setDatabaseReady: (ready: boolean) => void
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'dark',
      setTheme: (theme) => set({ theme }),
      catalogLanguage: 'en',
      setCatalogLanguage: (catalogLanguage) => set({ catalogLanguage }),
      onboardingComplete: false,
      setOnboardingComplete: (onboardingComplete) => set({ onboardingComplete }),
      databaseReady: false,
      setDatabaseReady: (databaseReady) => set({ databaseReady }),
    }),
    {
      name: 'pokedex-app-settings',
      partialize: (state) => ({
        theme: state.theme,
        catalogLanguage: state.catalogLanguage,
        onboardingComplete: state.onboardingComplete,
      }),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...(persistedState as Partial<Pick<AppState, 'theme' | 'catalogLanguage' | 'onboardingComplete'>>),
        databaseReady: false,
      }),
    },
  ),
)
