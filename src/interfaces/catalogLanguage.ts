export const catalogLanguages = [
  { code: 'en', name: 'English' },
  { code: 'pt', name: 'Português' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'it', name: 'Italiano' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh-tw', name: '繁體中文' },
  { code: 'zh-cn', name: '简体中文' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'th', name: 'ไทย' },
] as const

export type CatalogLanguage = (typeof catalogLanguages)[number]['code']

export function catalogLanguagesInPreferenceOrder(preferredLanguage: CatalogLanguage) {
  return [
    ...catalogLanguages.filter(({ code }) => code === preferredLanguage),
    ...catalogLanguages.filter(({ code }) => code !== preferredLanguage),
  ]
}

export function isCatalogLanguage(value: string): value is CatalogLanguage {
  return catalogLanguages.some((language) => language.code === value)
}
