import { afterEach, describe, expect, it, vi } from 'vitest'

describe('appStore onboarding preference', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('persists a dismissed guide locally across app reloads', async () => {
    let savedValue: string | null = null
    const localStorageMock = {
      getItem: vi.fn(() => savedValue),
      setItem: vi.fn((_key: string, value: string) => {
        savedValue = value
      }),
      removeItem: vi.fn(() => {
        savedValue = null
      }),
      clear: vi.fn(),
      key: vi.fn(() => null),
      get length() {
        return savedValue === null ? 0 : 1
      },
    }
    vi.stubGlobal('localStorage', localStorageMock)
    vi.stubGlobal('window', { localStorage: localStorageMock })
    vi.resetModules()

    const { useAppStore } = await import('./appStore')
    useAppStore.getState().setOnboardingComplete(true)

    expect(savedValue).not.toBeNull()
    expect(JSON.parse(savedValue ?? '{}').state.onboardingComplete).toBe(true)

    vi.resetModules()
    const { useAppStore: reloadedStore } = await import('./appStore')
    expect(reloadedStore.getState().onboardingComplete).toBe(true)
  })
})
