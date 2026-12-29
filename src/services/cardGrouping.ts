import type { CatalogCard, CatalogCardGroup } from '../interfaces/card'

export function groupLocalizedPrintings(cards: CatalogCard[]): CatalogCardGroup[] {
  const grouped = new Map<string, CatalogCard[]>()
  for (const card of cards) {
    const key = `${card.source}:${card.id}`
    const printings = grouped.get(key) ?? []
    if (!printings.some((printing) => printing.language === card.language)) printings.push(card)
    grouped.set(key, printings)
  }

  return [...grouped.entries()]
    .map(([key, printings]) => {
      printings.sort((left, right) => left.language.localeCompare(right.language))
      const primary = printings.find((printing) => printing.language === 'en') ?? printings[0]
      return { key, source: primary.source, primary, printings }
    })
    .sort((left, right) => left.primary.name.localeCompare(right.primary.name))
}
