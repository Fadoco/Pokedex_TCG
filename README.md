# CardDex

Album digital de colecionismo Pokémon TCG feito com React, TypeScript, Ionic e Capacitor. O aplicativo funciona sem conta e mantém a coleção no dispositivo.

## Recursos implementados

- Catálogo TCGdex multilíngue; impressões são agrupadas somente quando a fonte e o identificador original coincidem exatamente.
- Pesquisa no catálogo local sincronizado e busca online; os idiomas são baixados sob demanda.
- Dashboard de colecionador e navegação inferior: Início, Catálogo, Coleção, Descobrir e Perfil.
- Álbum com visualizações em grade grande, grade compacta, lista e álbum; pesquisa, filtros, ordenação e agrupamento por coleção, idioma ou categoria.
- Dados de posse, categorias, favoritos, comparação de cartas, edição e remoção confirmada.
- Perfil local com imagem, capa e controles de visibilidade.
- Conta opcional Firebase com email verificado, convites aleatórios para amigos e gerenciamento de links revogáveis.
- Sincronização da coleção com consentimento explícito; sem conta, a coleção continua local e offline.
- Exportação CSV e backup/restauração JSON compatível com backups da versão anterior.
- Preços e histórico observados de fontes identificadas; valores e moedas permanecem separados. O total investido é calculado com base nos valores informados pelo colecionador.
- Compartilhamento por snapshot hospedado, com informações pessoais controladas pelas opções de visibilidade e validade de 30 dias.
- Tema claro/escuro, imagens sob demanda e carregamento progressivo.

## Dados, privacidade e limitações

- A coleção e o catálogo usam IndexedDB na web e SQLite em Android/iOS. Perfil pessoal e mídias continuam locais; a conta usa o email apenas para autenticação.
- A sincronização da coleção começa desligada. Ativá-la envia nomes, idioma, quantidade, conservação, acabamento, datas, valor/moeda pagos, local e observações para o Firebase; somente a conta autenticada pode ler esses dados. Desativar interrompe novas sincronizações, mas não apaga a cópia já enviada.
- A sincronização inicial mescla por carta usando a atualização mais recente; depois envia alterações em uma fila local e propaga exclusões por tombstones. O catálogo TCG nunca é enviado à conta.
- Amigos são adicionados por código aleatório de convite e precisam aceitar o pedido; emails não são pesquisáveis.
- Links de perfil usam snapshots no Firestore, expiram em 30 dias e podem ser revogados pelo dono. A revogação bloqueia novos acessos pelo link, mas não remove cópias que alguém já salvou.
- O agrupamento multilíngue é conservador para evitar unir cartas diferentes. A pesquisa considera os idiomas disponíveis localmente; sincronizar outros idiomas pode consumir rede e armazenamento.
- Links antigos com snapshots no próprio URL continuam compatíveis. Links novos de perfil são revogáveis; links de carta continuam snapshots incorporados no URL.
- Não há tarefa semanal de preços em segundo plano. A API TCGdex documenta os dados de cartas, sem endpoint de preços; o exemplo da Pokémon TCG API inclui preços TCGplayer, mas a amostra documentada é antiga e não garante atualização semanal. A documentação da TCGplayer informa que não está concedendo novas chaves de API. Não automatize preços sem provedor acessível, licença/termos aprovados e data de atualização confiável.
- Catálogo e coleção virtualizam os itens montados no DOM; a coleção ainda carrega e filtra seus registros locais em memória.
- A sincronização local evita gravações idênticas. Em Cloudflare Pages, um proxy same-origin encaminha o ETag da TCGdex e permite respostas `304` quando o catálogo não mudou; se mudou, a fonte ainda retorna a lista completa, não um delta por carta. No desenvolvimento local, o app acessa a TCGdex diretamente.
- Imagens ausentes na fonte podem ser substituídas pelo usuário no dispositivo.

## Persistência e compatibilidade

A coleção migra os registros legados do `localStorage` para o banco local antes de remover a cópia antiga. Backups JSON versão 1 continuam aceitos. A migração SQLite adiciona a tabela de coleção sem remover a tabela legada.

## Desenvolvimento

Requisitos: Node.js compatível com as versões declaradas pelo Vite e npm.

O build de produção mantém as páginas sob demanda e distribui dependências compartilhadas em chunks com alvo de 400 KB. Isso reduz o tamanho dos arquivos individuais, mas não elimina o JavaScript necessário às telas que usam essas dependências; a divisão atual não demonstrou redução do payload inicial comprimido.

```bash
npm install
npm run dev
npm run test
npm run lint
npm run build
```

Para compilar para dispositivos, configure os toolchains nativos e use `npm run android:sync` ou `npm run ios:sync`.

### Firebase e Cloudflare Pages

1. Crie um projeto Firebase, ative Authentication com email/senha e crie o banco Cloud Firestore.
2. Copie `.env.example` para `.env.local` e preencha as quatro variáveis `VITE_FIREBASE_*` com a configuração pública do app web Firebase. Elas não são chaves de administrador; restrinja a API key aos domínios usados. Nunca coloque uma service-account key no app.
3. Publique regras e índices com `firebase deploy --only firestore --project <project-id>` e inclua o domínio público do CardDex nos domínios autorizados do Firebase Authentication.
4. No Cloudflare Pages, use `npm run build` como comando e `dist` como diretório de saída. Configure as mesmas variáveis `VITE_FIREBASE_*` no ambiente de build do projeto. `public/_redirects` atende rotas do React e `functions/api/tcgdex/[[path]].ts` fornece o proxy condicional do catálogo.

O workspace está preparado para esse fluxo, mas nenhum projeto Firebase foi criado, nenhuma credencial foi configurada e nenhum deploy foi publicado.

### Pesquisa de preços

- [TCGdex — resposta da lista de cartas](https://tcgdex.dev/rest/cards): o formato resumido documentado contém identificador, nome, número e imagem, sem preços de mercado.
- [Pokémon TCG API — obter uma carta](https://docs.pokemontcg.io/api-reference/cards/get-card/): a amostra inclui preços TCGplayer e `updatedAt`; [a API permite uso sem chave com limites menores](https://docs.pokemontcg.io/), mas a documentação consultada não garante atualização semanal nem uma licença de redistribuição de preços.
- [TCGplayer API — início](https://docs.tcgplayer.com/docs/getting-started): informa que não concede novas chaves de acesso; exige chave pública/privada e protege esses segredos fora do cliente.
- [Firebase — preços e cotas](https://firebase.google.com/pricing) e [Cloudflare Pages — limites](https://developers.cloudflare.com/pages/platform/limits/): cotas e tarifas podem mudar e dependem de uso/região.
