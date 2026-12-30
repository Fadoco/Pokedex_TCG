# CardDex

Album digital de colecionismo Pokémon TCG feito com React, TypeScript, Ionic e Capacitor. O aplicativo funciona sem conta e mantém a coleção no dispositivo.

## Recursos implementados

- Catálogo TCGdex multilíngue; impressões são agrupadas somente quando a fonte e o identificador original coincidem exatamente.
- Pesquisa no catálogo local sincronizado e busca online; os idiomas são baixados sob demanda.
- Gerenciador de catálogos offline em Configurações, com cartas e expansões por idioma e remoção seletiva sem apagar sua coleção pessoal.
- Identificação pela foto com OCR local, melhoria de contraste e segunda tentativa para textos dispersos; revise o texto reconhecido antes de abrir o resultado.
- Dashboard de colecionador e navegação inferior: Início, Catálogo, Coleção, Descobrir e Perfil.
- Álbum com visualizações em grade grande, grade compacta, lista e álbum; pesquisa, filtros, ordenação e agrupamento por coleção, idioma ou pasta/etiqueta personalizada.
- Filtros combinados podem ser salvos com nome; sugestões de duplicatas comparam identidade do catálogo ou nome, expansão e número, exibindo detalhes de idioma e acabamento sem mesclar registros automaticamente.
- Histórico local das cartas registra adições, edições e remoções, incluindo alterações recebidas de outro aparelho e confirmação de sincronização; mudanças novas começam a ser registradas nesta versão.
- O catálogo organiza as cartas em seções expansíveis por idioma, priorizando o idioma padrão escolhido em Configurações.
- Dados de posse, categorias, favoritos, lista de desejos e checklist de faltantes por expansão/idioma, comparação de cartas, edição e remoção confirmada.
- Filtros locais por tipo, raridade, expansão, acabamento e idioma, além de edição em lote e visão de somente duplicadas.
- Estatísticas de conclusão por expansão e idioma, calculadas com as cartas do catálogo baixadas neste dispositivo.
- Metas locais por expansão com ritmo semanal sugerido, construtor de decks de até 60 cartas da coleção/lista de desejos e páginas de álbum para impressão/PDF.
- Marcação de cópias extras para troca e compartilhamento de uma lista sem preço pago, observações ou local de armazenamento.
- Leitura em lote de até 20 imagens no scanner; revise cada resultado antes de adicionar. Na leitura individual, corrija a busca e confirme a correspondência antes de incluir a carta.
- Perfil local com imagem, capa e controles de visibilidade.
- Conta opcional Firebase com email verificado, convites aleatórios para amigos e gerenciamento de links revogáveis.
- Sincronização da coleção com consentimento explícito; sem conta, a coleção continua local e offline.
- Importação CSV aditiva, que preserva cartas existentes, exportação CSV e backup completo local ZIP (coleção, alterações pendentes de sincronização, perfil, favoritos, lista de desejos, quantidades de troca, comparador, decks, metas de expansão, preferências e imagens), mantendo a importação dos backups JSON v1 da coleção.
- Inventário HTML para impressão/compartilhamento com quantidades, condição, acabamento, local e miniaturas do catálogo; não estima preço de mercado.
- Preços e histórico observados de fontes identificadas; valores e moedas permanecem separados. O total investido é calculado com base nos valores informados pelo colecionador.
- Compartilhamento por snapshot hospedado, com informações pessoais controladas pelas opções de visibilidade e validade de 30 dias.
- Tema claro/escuro, imagens sob demanda e carregamento progressivo.

## Dados, privacidade e limitações

- A coleção e o catálogo usam IndexedDB na web e SQLite em Android/iOS. Perfil, favoritos e preferências continuam locais por padrão; cada sincronização em nuvem exige ativação separada e consentimento explícito.
- A sincronização da coleção começa desligada. Ativá-la envia nomes, idioma, tipo, quantidade, conservação, acabamento, datas, valor/moeda pagos, local e observações para o Firebase; somente a conta autenticada pode ler esses dados. Desativar interrompe novas sincronizações, mas não apaga a cópia já enviada.
- A sincronização pessoal também começa desligada e pode enviar perfil, favoritos e tema/idioma para documentos privados do Firestore. Fotos de perfil/capa e arquivos de imagens personalizadas ainda permanecem locais até configurar um provedor de armazenamento de arquivos; favoritos têm limite atual de 1.000 itens por conta.
- Wishlist, quantidades marcadas para troca, decks, metas de expansão, filtros salvos e histórico detalhado permanecem locais e não são sincronizados como dados independentes entre dispositivos. O histórico e os demais dados locais entram no backup ZIP completo v7; importar backups v2/v3/v4/v5/v6 continua compatível.
- A sincronização da coleção e a sincronização pessoal exigem consentimentos separados. Publique as regras do Firestore deste workspace antes de ativar a sincronização pessoal; desativar a sincronização não apaga automaticamente cópias da nuvem.
- O backup ZIP guarda dados e imagens locais sem criptografia; mantenha o arquivo protegido. Restaurar o ZIP permite selecionar componentes, valida todo o arquivo antes de qualquer gravação e mescla coleção, favoritos, lista de desejos, quantidades de troca, decks e metas de expansão. Backups completos ZIP v2/v3/v4/v5/v6 e backups JSON v1 da coleção continuam aceitos.
- O histórico de preços fica como cache local e não entra no backup; ele pode precisar ser consultado novamente, conforme a disponibilidade da fonte.
- A sincronização inicial mescla por carta usando a atualização mais recente; depois envia alterações em uma fila local e propaga exclusões por tombstones. O catálogo TCG nunca é enviado à conta.
- A primeira sincronização completa cria revisões monotônicas por usuário e atualiza documentos antigos; nas próximas sessões, consulta só as revisões posteriores ao cursor local. Publique `firestore.rules` antes da nova versão: versões antigas do app não incluem a revisão e deixarão de gravar na nuvem até serem atualizadas.
- Amigos são adicionados por código aleatório de convite e precisam aceitar o pedido; emails não são pesquisáveis.
- Links de perfil usam snapshots no Firestore, expiram em 30 dias e podem ser revogados pelo dono. A revogação bloqueia novos acessos pelo link, mas não remove cópias que alguém já salvou.
- A lista de trocas compartilha apenas cópias extras selecionadas e pode criar link revogável de 30 dias com conta confirmada; no site público sem conta, usa link direto público sem revogação. A tela de conta exibe a última sincronização neste dispositivo e a quantidade de alterações pendentes da coleção; falhas de conexão, sessão, regras/índices e limites do Firebase recebem orientações específicas. Perfil e preferências não têm fila local contável.
- O histórico da coleção é mantido neste dispositivo (até 1.000 eventos) e incluído no backup ZIP; ele não é enviado ao Firebase. Uma alteração remota recebida é identificada como tal; a ausência de eventos anteriores a esta versão não indica que a carta nunca tenha sido alterada.
- A importação CSV usa o formato exportado pelo CardDex, valida todas as linhas antes de gravar e adiciona somente cartas ainda ausentes; registros existentes são mantidos sem sobrescrita. A câmera/OCR e os lembretes são locais, sem envio das fotos a um servidor.
- O agrupamento multilíngue é conservador para evitar unir cartas diferentes. A pesquisa considera os idiomas disponíveis localmente; sincronizar outros idiomas pode consumir rede e armazenamento.
- A tela inicial avisa quando há novidades para baixar no catálogo e verifica a revisão ao abrir o app; o catálogo também verifica ao ser aberto e, enquanto permanece aberto, a cada seis horas. O botão de sincronização só aparece quando falta algum idioma ou há uma revisão nova. Usa HEAD/ETag quando disponível; no acesso web direto à TCGdex, o navegador só consegue comparar o tamanho da lista, então uma alteração de mesmo tamanho pode não ser detectada até uma nova sincronização manual.
- Metas de expansão com prazo próximo ou vencido aparecem como lembretes locais na tela inicial. Não são notificações do sistema e não enviam dados para a nuvem.
- Links antigos com snapshots no próprio URL continuam compatíveis. Links novos de perfil são revogáveis; links de carta continuam snapshots incorporados no URL.
- Não há tarefa semanal de preços em segundo plano. A API TCGdex documenta os dados de cartas, sem endpoint de preços; o exemplo da Pokémon TCG API inclui preços TCGplayer, mas a amostra documentada é antiga e não garante atualização semanal. A documentação da TCGplayer informa que não está concedendo novas chaves de API. Não automatize preços sem provedor acessível, licença/termos aprovados e data de atualização confiável.
- Catálogo e coleção virtualizam os itens montados no DOM. A coleção busca páginas por cursor no armazenamento local, para no próximo bloco e agrega os totais sem montar todas as cartas na memória.
- A sincronização local evita gravações idênticas. Em Cloudflare Pages, um proxy same-origin encaminha ETags para verificações HEAD e sincronizações condicionais; se mudou, a fonte ainda retorna a lista completa, não um delta por carta. Nos apps nativos, HEAD usa a ponte HTTP do Capacitor. No desenvolvimento web direto, o CORS da TCGdex não expõe o ETag.
- O OCR usa o modelo inglês do Tesseract.js carregado na primeira leitura e precisa de rede para essa primeira carga. A foto é processada no dispositivo; nomes em alfabetos não latinos podem exigir digitação ou seleção manual.
- Quando a impressão não tem imagem TCGdex, o app procura outra impressão da mesma carta em outros idiomas e mostra um aviso de imagem ilustrativa. Uma imagem personalizada local continua tendo prioridade.

## Persistência e compatibilidade

A coleção migra os registros legados do `localStorage` para o banco local antes de remover a cópia antiga. Backups JSON versão 1 continuam aceitos. A migração SQLite adiciona a tabela de coleção sem remover a tabela legada; a versão 6 adiciona categoria, a versão 7 cria índices de consulta, a versão 8 registra tipos de carta e a versão 9 adiciona o histórico local, preservando os registros existentes. O IndexedDB versão 10 adiciona índices de ordenação para a paginação por cursor, a versão 11 adiciona um índice composto para consultas do catálogo por idioma e a versão 12 adiciona o histórico local; os campos novos são aditivos e não apagam os dados já armazenados.

## Desenvolvimento

Requisitos: Node.js compatível com as versões declaradas pelo Vite e npm.

O build de produção mantém as páginas sob demanda e usa a divisão padrão do Vite/Rolldown. A análise do source map atribuiu cerca de 1,11 MB minificados do chunk inicial aos módulos de componentes do `@ionic/core`, contra cerca de 206 KB do React DOM e 37 KB do código próprio do app; Firebase fica em outro chunk de cerca de 601 KB. O `@ionic/react` atual fornece os wrappers por um único entry point que importa muitos componentes. O agrupamento manual anterior de dependências causava erro de inicialização no Android e apenas mover esses bytes não reduz o carregamento inicial. Uma redução real exige validar uma forma suportada de carregar os componentes Ionic necessários sem quebrar React/Ionic/Capacitor; não aumente o limite de aviso para mascarar o tamanho.

```bash
npm install
npm run dev
npm run test
npm run test:firestore-rules
npm run lint
npm run build
```

Para compilar para dispositivos, configure os toolchains nativos e use `npm run android:sync` ou `npm run ios:sync`.

### Atualizações Android por APK

- Cada push para `main` pode gerar um APK assinado e publicar uma nova GitHub Release. O app Android verifica releases ao iniciar e ao voltar para primeiro plano, no máximo a cada seis horas; também oferece verificação manual em Configurações, mostrando as versões instalada e disponível. Não é uma notificação do sistema enquanto o app está fechado.
- Nas atualizações oficiais, a pessoa pode iniciar o download do APK dentro do app; o CardDex confere o SHA-256 publicado pelo GitHub, o pacote e a versão antes de abrir o instalador do Android, que exige confirmação. Na primeira vez, o Android também pode pedir autorização para instalar apps baixados pelo CardDex. O app não instala atualizações silenciosamente. Na migração única de uma build de teste, o APK abre no navegador para sobreviver à desinstalação; o instalador do Android confere a assinatura do pacote.
- Inclua a pasta-fonte `android/` no repositório antes de ativar o workflow; os arquivos gerados de build, configuração local e chaves são ignorados.
- Antes do primeiro push que execute o workflow, configure os segredos `CARDDEX_ANDROID_KEYSTORE_BASE64`, `CARDDEX_ANDROID_KEYSTORE_PASSWORD`, `CARDDEX_ANDROID_KEY_ALIAS` e `CARDDEX_ANDROID_KEY_PASSWORD` em **Settings → Secrets and variables → Actions**.
- Gere uma chave de assinatura própria fora do repositório, guarde uma cópia segura e não a perca:

  ```powershell
  keytool -genkeypair -v -keystore "$env:USERPROFILE\carddex-upload.jks" -alias carddex -keyalg RSA -keysize 2048 -validity 10000
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\carddex-upload.jks")) | Set-Clipboard
  ```

  Cole o conteúdo copiado no segredo `CARDDEX_ANDROID_KEYSTORE_BASE64` e guarde as senhas e o alias nos outros segredos. Todas as versões Android devem continuar assinadas por essa mesma chave.
- Configure também as variáveis de Actions `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` e `VITE_FIREBASE_APP_ID` com os valores públicos do app Firebase. Sem elas, o workflow falha sem publicar um APK incompleto.
- A primeira versão oficial começa com código `1001`. A instalação de desenvolvimento atual usa outra assinatura e não pode ser atualizada por cima: exporte o backup completo ZIP em Configurações, desinstale a build de teste e instale o primeiro APK oficial; depois restaure o ZIP. As versões oficiais seguintes serão atualizáveis pelo fluxo do app.
- Esse canal direto é para Android. No iOS, as atualizações devem ser distribuídas pela App Store.

### Firebase e Cloudflare Pages

Execute `npm run test:firestore-rules` para validar as regras e o isolamento entre contas no Firebase Emulator local; isso não publica regras nem altera dados do Firebase real.

1. Crie um projeto Firebase, ative Authentication com email/senha e crie o banco Cloud Firestore.
2. Copie `.env.example` para `.env.local` e preencha as quatro variáveis `VITE_FIREBASE_*` com a configuração pública do app web Firebase. Elas não são chaves de administrador; restrinja a API key aos domínios usados. Nunca coloque uma service-account key no app.
3. Publique regras e índices com `firebase deploy --only firestore --project <project-id>` e inclua o domínio público do CardDex nos domínios autorizados do Firebase Authentication.
4. No Cloudflare Pages, use `npm run build` como comando e `dist` como diretório de saída. Configure as mesmas variáveis `VITE_FIREBASE_*` no ambiente de build do projeto. `public/_redirects` atende rotas do React e `functions/api/tcgdex/[[path]].ts` fornece o proxy condicional do catálogo.

O projeto CardDex Firebase e o banco Firestore já foram criados; Authentication por email/senha está ativo e as regras iniciais foram publicadas. Depois de mudanças nas regras, publique-as novamente. O app ainda não foi publicado no Cloudflare Pages.

### GitHub Pages

- O workflow `.github/workflows/deploy-pages.yml` publica o site ao receber um push em `main` ou quando iniciado manualmente e tenta habilitar o GitHub Pages com **GitHub Actions** como fonte de publicação. Confirme essa fonte em **Settings → Pages** se a configuração do repositório impedir o workflow de habilitá-la.
- Configure as variáveis de Actions `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` e `VITE_FIREBASE_APP_ID` com a configuração pública do app Web Firebase. O workflow interrompe a publicação se alguma estiver ausente.
- A build usa `/Pokedex_TCG/` como caminho-base e gera `404.html` para manter as rotas do React funcionando ao abrir links diretamente.
- GitHub Pages não executa as Cloudflare Functions. Para essa hospedagem, o catálogo consulta a API pública do TCGdex diretamente; a hospedagem Cloudflare continua usando o proxy do mesmo domínio.
- Adicione `fadoco.github.io` aos domínios autorizados do Firebase Authentication para permitir login e cadastro no site.

### Administrador no plano Spark

- O papel de administrador não é concedido por email nem pode ser alterado pelo app. Depois de publicar as regras atuais, o proprietário do projeto pode criar no Firestore um documento `admins/{uid}` para a conta escolhida, com `active: true` e uma lista `capabilities` contendo somente `dashboard`, `moderate_public_links` e/ou `manage_catalog_prices`.
- As regras bloqueiam gravações em `admins` feitas pelo cliente. Uma coleção privada continua acessível somente ao próprio dono; o papel administrativo não concede leitura nem alteração das coleções de usuários.
- No Spark, gerenciamento de contas Firebase continua no Console do Firebase. Gerenciamento de usuários dentro do app precisaria de backend confiável com Admin SDK e configuração de faturamento.
- Preços no painel são registros manuais por carta, com fonte, moeda e data. Não há automação nem cotação garantida; não substituem dados licenciados de mercado.

### Pesquisa de preços

- [TCGdex — resposta da lista de cartas](https://tcgdex.dev/rest/cards): o formato resumido documentado contém identificador, nome, número e imagem, sem preços de mercado.
- [Pokémon TCG API — obter uma carta](https://docs.pokemontcg.io/api-reference/cards/get-card/): a amostra inclui preços TCGplayer e `updatedAt`; [a API permite uso sem chave com limites menores](https://docs.pokemontcg.io/), mas a documentação consultada não garante atualização semanal nem uma licença de redistribuição de preços.
- [TCGplayer API — início](https://docs.tcgplayer.com/docs/getting-started): informa que não concede novas chaves de acesso; exige chave pública/privada e protege esses segredos fora do cliente.
- [Firebase — preços e cotas](https://firebase.google.com/pricing) e [Cloudflare Pages — limites](https://developers.cloudflare.com/pages/platform/limits/): cotas e tarifas podem mudar e dependem de uso/região.
