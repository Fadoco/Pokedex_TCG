# Pokedex TCG

Base executavel do aplicativo Pokedex TCG, construida com React, TypeScript, Ionic, Vite, Capacitor e Zustand.

## Arquitetura

- `src/app`: provedores globais e navegacao.
- `src/pages`: telas principais.
- `src/features`: modulos funcionais por dominio nas fases seguintes.
- `src/components`: componentes reutilizaveis.
- `src/database`: migracoes e adaptadores locais.
- `src/services`: integracoes HTTP e adaptadores de APIs.
- `src/store`: estado persistente da interface.
- `src/interfaces`: modelos e contratos de dados.
- `src/styles`: temas e estilos compartilhados.
- `src/utils`: utilitarios puros.

Novas fontes de dados devem implementar um adaptador de API e nao alterar diretamente a interface.

## Persistencia

Android e iOS usam SQLite por meio de `@capacitor-community/sqlite`. Na web, o catalogo, imagens locais e historico de precos usam IndexedDB; preferencias, favoritos e colecao pessoal usam armazenamento local. Catalogos TCGdex sao sincronizados sob demanda e separados por idioma.

Entidades ja criadas no esquema:

- cards, sets, favorites, user_collection
- sync_history, search_history, app_settings
- price_history para futuras coletas periodicas

Entidades previstas para ampliar a modelagem:

- cards, card_variants, card_images
- pokemon, types, attacks, abilities
- sets, series, artists, languages, rarities
- card_prices, price_history
- user_collection, collection_lists
- favorites, search_history
- sync_history, app_settings

## Fontes

- Pokemon TCG API v2: fonte principal de catalogo e dados comerciais, quando disponiveis. A API aceita uso sem chave com limites menores.
- TCGdex: fonte complementar e multilinguagem, com completude variavel.
- TCGplayer/Cardmarket: cotacoes futuras somente com acesso e licenciamento adequados.

Precos publicados em USD sao mostrados nessa moeda; quando a fonte publica EUR, os valores em USD e BRL sao conversoes de referencia. A taxa e sua data de observacao sao mostradas separadamente da data de atualizacao da cotacao. A conversao nao representa cotacao de mercado brasileira. Taxas de referencia usam Frankfurter. Ao abrir os detalhes, o cache da carta e renovado se tiver mais de sete dias; as cotacoes observadas ficam no aparelho, com ate 52 registros por tipo.

Essa verificacao ocorre quando o app esta em uso e abre os detalhes. Uma tarefa que execute semanalmente com o app fechado ainda depende de backend agendado e de uma fonte de precos/licenca escolhida; nenhuma credencial ou hospedagem foi fornecida.

## Funcionalidades implementadas

- Busca online e local sobre catalogo sincronizado.
- Catalogos TCGdex em 12 idiomas disponiveis na API, sincronizados separadamente sob demanda.
- Paginacao progressiva para limitar a quantidade de cartas renderizadas.
- Detalhes de carta, com dados obtidos sob demanda.
- Substituicao opcional de imagem por arquivo local JPG, PNG ou WebP (ate 10 MB); os dados oficiais nao sao alterados.
- Precos em USD/BRL, datas de cotacao/cambio e historico local de observacoes.
- Colecao pessoal local com quantidade, condicao, acabamento, aquisicao, valor pago, local e observacoes.
- Favoritos locais, com acesso direto aos detalhes da carta.
- Comparador de ate tres cartas.
- Exportacao CSV e backup/restauracao JSON da colecao.
- Scanner de foto com OCR local em ingles e confirmacao/correcao da pesquisa no catalogo.

Imagens que a fonte nao fornece permanecem sem imagem ate o usuario selecionar uma imagem local. A sincronizacao do catalogo nao baixa imagens em massa; elas sao carregadas sob demanda.

O scanner le texto e numeros da imagem e sugere cartas; ele nao compara visualmente a arte nem garante identificacao. O worker e os dados de OCR podem precisar de internet na primeira execucao. A foto processada nao e enviada ao servidor.

## Riscos

- Limites e disponibilidade das APIs.
- Mudancas de schema e duplicidade entre fontes.
- Imagens e nomes sujeitos a direitos de uso.
- Dados comerciais podem exigir licenciamento separado.
- Chaves secretas nao devem ser incorporadas ao app; producao deve usar backend intermediario.
- Dados ausentes devem ser indicados como indisponiveis, nunca inventados.

## Comandos

```bash
npm install
npm run dev
npm run test
npm run build
npm run android:add
npm run ios:add
```

## Planejamento

1. Fundacao - base executavel.
2. APIs, cache e sincronizacao do catalogo resumido em ingles.
3. Pesquisa paginada e detalhes sob demanda.
4. Colecao pessoal local com dados de posse.
5. Precos USD/BRL, renovacao local a cada sete dias ao abrir detalhes e historico local; agendamento em nuvem ainda pendente.
6. Comparador, exportacao/backup, imagem local, favoritos e identificacao assistida por OCR implementados.
7. Rotas carregadas sob demanda; testes/build/lint web. Compilacao e teste em Android/iOS dependem dos toolchains nativos e dispositivos.
