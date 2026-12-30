import { handleTcgDexCatalogProxy } from '../../_shared/tcgdexProxy'

interface PagesFunctionContext {
  request: Request
  params: { path?: string | string[] }
}

export function onRequestGet({ request, params }: PagesFunctionContext) {
  return handleTcgDexCatalogProxy(request, params.path)
}

export function onRequestHead({ request, params }: PagesFunctionContext) {
  return handleTcgDexCatalogProxy(request, params.path)
}
