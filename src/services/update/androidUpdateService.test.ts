import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkForAndroidUpdate,
  downloadAndInstallAndroidUpdate,
  getCurrentAndroidVersion,
} from './androidUpdateService'

const testState = vi.hoisted(() => ({
  isNativePlatform: false,
  platform: 'web',
  updater: { downloadAndInstall: vi.fn() },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => testState.isNativePlatform,
    getPlatform: () => testState.platform,
  },
  registerPlugin: () => testState.updater,
}))

afterEach(() => {
  testState.isNativePlatform = false
  testState.platform = 'web'
  testState.updater.downloadAndInstall.mockReset()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function releaseResponse(
  versionCode: number,
  downloadUrl?: string,
  digest = `sha256:${'a'.repeat(64)}`,
): Partial<Response> {
  const tagName = `carddex-build-${versionCode}`
  return {
    ok: true,
    status: 200,
    json: async () => ({
      tag_name: tagName,
      name: `CardDex ${versionCode}`,
      assets: [{
        name: 'carddex.apk',
        digest,
        browser_download_url: downloadUrl
          ?? `https://github.com/Fadoco/Pokedex_TCG/releases/download/${tagName}/carddex.apk`,
      }],
    }),
  }
}

describe('androidUpdateService', () => {
  it('exposes the installed version for the Settings screen', () => {
    expect(getCurrentAndroidVersion()).toEqual({ versionCode: 1, versionName: 'CardDex 1.0' })
  })

  it('returns the official APK when a newer release is published', async () => {
    const fetchMock = vi.fn().mockResolvedValue(releaseResponse(1001))
    vi.stubGlobal('fetch', fetchMock)

    await expect(checkForAndroidUpdate(1000)).resolves.toEqual({
      status: 'migration-required',
      update: {
        versionCode: 1001,
        versionName: 'CardDex 1001',
        downloadUrl: 'https://github.com/Fadoco/Pokedex_TCG/releases/download/carddex-build-1001/carddex.apk',
        sha256: 'a'.repeat(64),
      },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/repos/Fadoco/Pokedex_TCG/releases/latest',
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('offers later releases to an installed official build', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(releaseResponse(1002)))

    await expect(checkForAndroidUpdate(1001)).resolves.toEqual({
      status: 'available',
      update: {
        versionCode: 1002,
        versionName: 'CardDex 1002',
        downloadUrl: 'https://github.com/Fadoco/Pokedex_TCG/releases/download/carddex-build-1002/carddex.apk',
        sha256: 'a'.repeat(64),
      },
    })
  })

  it('reports the app as current when the release is not newer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(releaseResponse(1)))

    await expect(checkForAndroidUpdate()).resolves.toEqual({ status: 'current' })
  })

  it('handles the repository before its first release', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 } satisfies Partial<Response>))

    await expect(checkForAndroidUpdate()).resolves.toEqual({ status: 'no-release' })
  })

  it('rejects APK download URLs outside the official GitHub release', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      releaseResponse(1001, 'https://example.com/carddex.apk'),
    ))

    await expect(checkForAndroidUpdate()).rejects.toThrow('não corresponde à publicação oficial')
  })

  it('rejects releases without a valid GitHub APK digest', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(releaseResponse(1002, undefined, 'sha256:invalid')))

    await expect(checkForAndroidUpdate()).rejects.toThrow('não informa um SHA-256 válido')
  })

  it('downloads a verified update through the Android installer bridge', async () => {
    testState.isNativePlatform = true
    testState.platform = 'android'
    const update = {
      versionCode: 1008,
      versionName: 'CardDex 1.0.8',
      downloadUrl: 'https://github.com/Fadoco/Pokedex_TCG/releases/download/carddex-build-1008/carddex.apk',
      sha256: 'a'.repeat(64),
    }

    await downloadAndInstallAndroidUpdate(update)

    expect(testState.updater.downloadAndInstall).toHaveBeenCalledWith({
      url: update.downloadUrl,
      versionCode: update.versionCode,
      sha256: update.sha256,
    })
  })

  it('rejects an unverified download URL before calling the Android bridge', async () => {
    testState.isNativePlatform = true
    testState.platform = 'android'

    await expect(downloadAndInstallAndroidUpdate({
      versionCode: 1008,
      versionName: 'CardDex 1.0.8',
      downloadUrl: 'https://example.com/carddex.apk',
      sha256: 'a'.repeat(64),
    })).rejects.toThrow('não corresponde à publicação oficial')
    expect(testState.updater.downloadAndInstall).not.toHaveBeenCalled()
  })

  it('rejects an invalid checksum before starting the Android download', async () => {
    testState.isNativePlatform = true
    testState.platform = 'android'

    await expect(downloadAndInstallAndroidUpdate({
      versionCode: 1008,
      versionName: 'CardDex 1.0.8',
      downloadUrl: 'https://github.com/Fadoco/Pokedex_TCG/releases/download/carddex-build-1008/carddex.apk',
      sha256: 'not-a-sha256',
    })).rejects.toThrow('SHA-256')
    expect(testState.updater.downloadAndInstall).not.toHaveBeenCalled()
  })
})
