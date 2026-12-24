# Plano: melhorias da homologação (v1)

Resultado do uso completo da homologação pelo Rafael em 24/12/2026: 20 apontamentos no cadastro e
implantação (C1–C20) e 20 no uso diário (U1–U20). Este plano diz o que muda em cada um, em que
ordem e o que precisa de decisão. Nada é implementado antes da validação do Rafael.

## Princípio

**Simples e resolve o problema.** O SEI é simples e funciona: uma tela por tarefa, poucos campos,
o processo como uma árvore de documentos. Cada mudança abaixo é medida assim:

- Tira passo, campo ou tela, ou deixa claro o que já existe. Não acrescenta regra nova ao usuário.
- Linguagem de sistema profissional: nada de frases de bastidor ("fica para depois", "não travam").
- Erro nunca apaga o que a pessoa digitou.
- Onde o SEI já resolveu bem (árvore, tipos de documento, envio), seguimos a lógica dele
  (`docs/sei-referencia.md`), com o visual do Liame.

## Resumo dos pacotes

| Pacote | Itens | Tamanho | Muda o banco? | Depende de |
|---|---|---|---|---|
| A. Ajustes rápidos | C1, C4, C6, C7, C16, U4, U15 | pequeno | não | só validação |
| B. Implantação clara | C5, C8–C15, C17–C20 | médio | pouco (aditivo) | A |
| C. Uso diário simples | U1–U3, U10, U13, U16–U19 | médio | pouco (aditivo) | A |
| D. Processo estilo SEI | U6–U9 | grande | sim (aditivo) | A (D-1 e D-3 decididas) |
| E. Numeração e origem | U11, U12 | grande | sim (modelo central) | decisão D-2 |
| F. Desempenho | U5 | médio | não | Supabase Pro |

Um PR por pacote. O D pode ser dividido em dois PRs (árvore e documentos; envio).

## A. Ajustes rápidos

| Item | Hoje | Proposta |
|---|---|---|
| C1 Ver a senha | Campo de senha sem opção de mostrar. | Ícone de olho em todos os campos de senha (login, convite, troca de senha). |
| C4 Máscaras | CPF e CNPJ digitados soltos. | Máscara enquanto digita (000.000.000-00 e 00.000.000/0000-00). O banco continua guardando só os dígitos. |
| C6 Textos de bastidor | "Fica para depois / Dados do contrato... Não travam a implantação." | Remover. Revisar todos os textos do funil com o mesmo critério. |
| C7 Botão Continuar | Fora do enquadramento da página. | Barra de ações fixa no rodapé de cada etapa, alinhada ao conteúdo, igual em todas as etapas. |
| C16 Segundo convite | Abrir outro link no mesmo navegador continua na conta da pessoa anterior. | A página do convite encerra a sessão aberta no navegador antes de mostrar o convite novo, e diz de quem é o convite. Teste E2E com dois links seguidos. |
| U4 Link do processo | Não há como copiar o endereço. | Botão "Copiar link" no topo do processo. Quem recebe o link só abre se tiver acesso. |
| U15 Erro apaga o formulário | Ao faltar um campo, a mensagem aparece e tudo some. | O formulário mantém tudo o que foi digitado e marca só o campo que falta. Vale para todos os formulários (Iniciar processo é o pior caso). |

## B. Implantação clara

| Item | Hoje | Proposta |
|---|---|---|
| C5 Portal da transparência | Pedido no cadastro da entidade. | Sai da entidade e vai para cada unidade (campo opcional na etapa de unidades). A importação por IA passa a ler o portal da unidade. Banco: coluna nova em `unidade`; a da entidade fica só como histórico. |
| C8 Conferir organograma importado | Confusa: clicar em diretoria leva para outro lugar e a pessoa se perde. | Uma tela só: o desenho do organograma à esquerda e, à direita, a lista do que a IA leu. Clicar numa caixa só a destaca e abre a edição ao lado, sem sair da tela. Botões claros: "Está certo", "Corrigir", "Remover". |
| C9 Tela cheia | Não ocupa a tela toda. | Tela cheia real (todo o monitor), com zoom pelo scroll, arrastar para mover, botão "Ajustar à tela" e busca por nome de caixa. |
| C10 Excluir caixa | Não há opção. | Excluir caixa no organograma enquanto não tiver pessoas, processos nem caixas abaixo. Com algo vinculado, a tela diz o quê e oferece mover antes. |
| C11 Tema em área sem pessoas | Aceita qualquer área, sem aviso. | Na escolha da área de cada tema: campo de busca por digitação, áreas com pessoas primeiro e áreas sem pessoas marcadas "sem pessoas" (continuam escolhíveis, porque a regra de caixa sem ninguém sobe o processo). |
| C12 Testar | Lista de texto. | Simulação visual: escolhe-se um tema e o desenho mostra o caminho (Protocolo → área do tema → caixa que recebe), com um ícone de olho em cada caixa mostrando quem vê o processo ali. Serve para demonstrar ao cliente. |
| C13 Temas do Corporativo | A dúvida é se há temas que não podem ir para o Corporativo. | Conferir a regra atual e mostrar na própria tela o motivo quando um tema não puder ser ligado (sem regra nova). |
| C14 Convites | O Liame não envia e-mail; não há texto do convite. | Mostrar o texto pronto para copiar junto com o link (saudação, entidade, validade de 72 horas). Envio automático por e-mail fica para quando houver o e-mail do sistema (decisão já pendente). |
| C15 Conclusão | Depois de liberar, não há fechamento. | Tela final "Implantação concluída": resumo (unidades, áreas, pessoas, convites aceitos ou pendentes) e um botão "Ativar entidade". |
| C17 Link perdido | O link aparece uma vez só (por segurança) e não fica claro como gerar outro. | Na lista de pessoas, cada convite pendente ou vencido tem "Gerar novo link". O anterior deixa de valer (já é assim no banco). |
| C18 e C20 Situação das pessoas | Não fica claro por que alguém ainda "precisa confirmar". | Uma coluna de situação com poucas palavras: "Convite enviado", "Aguardando sua confirmação (administrador)", "Ativa", "Vencido". Administração da entidade exige confirmação da equipe, e a tela diz isso. |
| C19 "Entidade não disponível" | Quem aceita convite com a entidade em implantação só descobre ao tentar entrar. | Na hora de aceitar, a mensagem diz: "Sua conta está pronta. O acesso abre quando a implantação for concluída." No painel, a entidade em implantação mostra quantas pessoas aguardam a ativação. |

## C. Uso diário simples

| Item | Hoje | Proposta |
|---|---|---|
| U1 Início | Lista longa: prazos, tudo da área, seus perfis. | Painel: cartões com números (na caixa, vencem hoje, vencem em 7 dias, atrasados), calendário do mês com a quantidade de processos que vencem em cada dia (clicar no dia lista os processos e abre cada um), "Prazos" e "Organização da área" como estão. Sai "Tudo na área" (fica no Controle) e "Seus perfis" (fica no menu do usuário). |
| U2 Menu | 14 itens na lateral. | Controle de Processos é a tela principal, com abas: Caixa (recebidos e gerados), Retorno programado, Acompanhamento especial e Pesquisa; botão "Iniciar processo" no topo. A lateral fica com Início, Controle de Processos e um grupo "Configurações" (modelos, marcadores, estrutura, usuários, feriados) que só aparece para quem tem permissão. |
| U3 "Vieram de outras áreas" | Nome confunde. | Renomear para "Recebidos", como no SEI, com a origem na linha (ente público ou área). |
| U10 Retorno programado | Só data. | Três opções no mesmo campo, como o prazo do processo: data, dias corridos ou dias úteis. A data calculada aparece na hora. |
| U13 Tema sugere áreas | Escolher tema não mostra as áreas. | Ao escolher o tema, as áreas ligadas a ele aparecem marcadas como sugestão; áreas sem pessoas não aparecem na lista de envio. |
| U16 Tipo e Tema | Dois campos parecidos. | O campo "Tipo" sai do formulário; o "Tema" fica no lugar dele. (O banco mantém a coluna `tipo` preenchida com o tema, para não quebrar histórico nem pesquisa.) |
| U17 Caixas depois do envio | A dúvida é se o processo já aparece nas caixas. | Depois de enviar, a tela mostra "Enviado para: …" com as caixas de destino, e o processo aparece na hora na caixa de cada uma. |
| U18 "Com quem está" | Pouco legível no Controle. | Coluna com as siglas das áreas onde está aberto e um ícone de prazo; passar o mouse mostra o nome completo. |
| U19 Ordenar | Ordem fixa. | Ordenar por "Mais recentes" ou "Vence primeiro"; a escolha fica lembrada. |

## D. Processo estilo SEI (D-1 e D-3 decididas em 24/12/2026)

Hoje a tela do processo é uma página longa, só permite despacho, o editor é uma caixa de texto e o
envio fica no meio das informações. A proposta copia a **estrutura** do SEI 4 (manuais e prints
em `docs/sei-referencia.md` §12, o SEI real observado pelo Rafael com outro Claude e os prints da
árvore enviados em 24/12/2026), com visual moderno do Liame. Desenho de referência:
[Liame · telas novas com a engrenagem do SEI](https://claude.ai/artifact/CrHdhJUfo8V1wX79BAYSGc).

**Decisões do Rafael (24/12/2026)**
- **D-1:** telas aprovadas. A árvore tem **o mesmo estilo da do SEI** (pastas numeradas em
  romanos, ícone por tipo, nome e número de cada documento), mais moderna, e **invertida**: o
  último documento em cima, a raiz (número do processo) embaixo.
- **Tipos de documento, por enquanto:** Ofício e Despacho (mais o arquivo externo, para anexar
  PDF ou planilha; ver item 3). Memorando, relatório, parecer e outros ficam para depois.
- **D-3:** assinatura e blocos de assinatura ficam para depois. Nada de "Assinar" nas telas agora.

**1. Tela do processo**

- Cabeçalho: número do processo, ofício de origem, assunto; à direita, prazo do órgão, com quem
  está e "você está em" (a área).
- **Árvore à esquerda, no estilo do SEI, invertida:**

  ```
  ▾ XLI            (pasta mais recente, aberta)
     Despacho 812  ← último documento, em cima
     Ofício 811
     …
  ▸ XL
  ▸ …
  ▸ I
  2026.000123      ← número do processo: a raiz, embaixo
  ```

  Pastas de 20 documentos numeradas em romanos (I, II, III…), só a mais recente aberta. Cada
  documento: ícone do tipo, nome e número de ordem no processo (1, 2, 3…, que não muda ao
  inverter), área que gerou e data ao passar o mouse; minuta aparece em itálico e cinza, como no
  SEI. Embaixo da árvore: Consultar andamento, Processos relacionados (agrupados por tipo, com a
  quantidade) e Anotação da área.
- **Direita:** o documento selecionado como uma folha. Clicando na raiz: "Processo aberto nas
  áreas: HMTJ/HEAL/GEFIN (atribuído para Fulana)…", como no SEI.
- **Barra de ações com ícone e nome escrito**, sempre visível: Incluir documento, Enviar,
  Atribuir, Dar ciência, Concluir na área, Copiar link. "Enviar" abre ao lado, sem esconder o
  documento.

**2. Controle de Processos**

- Uma lista com filtros rápidos: Todos, Recebidos, Gerados, Meus, Vencidos ou até 3 dias (com a
  quantidade em cada um), busca por número, ofício ou assunto e "Iniciar processo".
- Colunas: processo, assunto (com a última novidade embaixo, ex.: "Documento novo da GEFIN"),
  origem, responsável e prazo do órgão em data e em dias ("vencido há 2 dias", "em 4 dias").
- Em negrito o que ninguém da área abriu ainda; abrir registra o recebimento (o "vermelho" do SEI).
- Seleção em lote: Enviar, Atribuir, Concluir.

**3. Incluir documento: dados e editor na mesma tela**

- Esquerda: tipo em botões (**Ofício, Despacho, Arquivo externo**), "Começar de" (em branco ou
  modelo da área) e Nome na árvore (vem preenchido com o tipo).
- Direita: o editor do tamanho de uma folha, com o cabeçalho da unidade já montado; barra com
  negrito, itálico, sublinhado, lista, tabela, texto padrão e **Citar documento do processo**
  (insere "Ofício nº 2.184/2026 (documento 1)").
- Topo: Voltar ao processo, Salvar minuta, Finalizar.
- **Arquivo externo** (PDF do ente, planilha, imagem): nome na árvore, data e o arquivo; abre no
  navegador. Fica no Supabase Storage, só para quem tem acesso ao processo, e cada abertura é
  registrada (LGPD), como já acontece com os documentos de texto.
- "Destinatário" e "Quem pode ler" do desenho ficam de fora agora: acrescentariam campo e regra
  sem pedido do Rafael. O documento segue a regra atual de acesso ao processo.

**4. Minuta antes de finalizar.** Já existe (a tabela de minutas da 2.1): só a área que a fez vê,
edita e exclui. Ao finalizar, vira documento e nunca mais muda nem se apaga. Correção depois disso
é outro documento, como no SEI. Nada muda nessa regra; a tela passa a mostrar a minuta na árvore.

**5. Enviar:** painel ao lado com busca de áreas (as do tema sugeridas e "áreas por onde
tramitou"), manter aberto na minha área e retorno programado em data ou dias corridos/úteis (U10).

**Impacto no banco (aditivo, plano de migração no PR do pacote):** número de ordem calculado da
ordem atual dos documentos (sem coluna nova); novo tipo de documento para o arquivo externo; o
campo `storage_path`, já reservado no documento, passa a guardar o arquivo; bucket privado com
política por acesso ao processo; registro de acesso ao arquivo. Ofício gerado pela área usa o tipo
de resposta que já existe. Nenhuma migração já aplicada é editada.

**Ordem dentro do D:** (1) tela do processo com a árvore e a barra de ações; (2) Controle;
(3) Incluir documento com editor e minuta; (4) arquivo externo. Um PR por etapa, se ficar grande.

## E. Numeração e origem (decisão D-2, modelo central)

O que o Rafael descreveu:

1. **Processo iniciado na entidade:** nasce com número do Liame, roda pelas áreas e depois é
   formalizado ao ente público. Quando o ente responde, a resposta cai na mesma árvore, e o
   processo passa a usar o número SEI do ente.
2. **Processo iniciado pelo ente:** o documento chega com o número SEI do ente. Se já existe
   processo com esse número na entidade, o documento entra nele; se não, nasce um processo com o
   mesmo número, no Protocolo da unidade, que encaminha pelas áreas conforme o tema.

Proposta (resumo para a decisão; o detalhe vai num plano próprio):

- O processo tem o número do Liame sempre (fixo, para links e histórico) e um campo "número do
  ente" opcional e único por entidade. Na tela aparece o número do ente quando existir.
- "Iniciar processo" deixa de pedir órgão de origem e número do documento: esses campos ficam só
  para o documento externo recebido (D). O número dos documentos internos é automático e
  sequencial por unidade e ano.
- A entrada de documento do ente procura pelo número do ente antes de criar processo novo.

**D-2 (Rafael):** aprovar o "número do ente" como campo do processo e a numeração automática dos
documentos internos. Por ser modelo central, só segue com plano próprio auditado.

## F. Desempenho

- Arquivos e mensagens crescem no Supabase Storage (que já roda na AWS, S3) e no Postgres; não
  é preciso sair do Supabase por volume.
- **Decisão do Rafael (24/12/2026):** o banco continua no Supabase (produção em São Paulo). A
  hospedagem das telas vai para o AWS Amplify em São Paulo na montagem da produção, depois das
  melhorias de experiência. Antes, testar a compatibilidade com a versão do Next.js do Liame; se
  não houver, contêiner na AWS ou manter Netlify/Vercel. Netlify fica de reserva por alguns dias.
- Medir as telas mais lentas (abrir processo, Controle) com dados de volume.
- Produção no Supabase Pro na região de São Paulo (hoje a homologação está nos EUA: cada clique
  atravessa o continente, e a região também importa para a LGPD).
- Pendência já registrada: estabilizar o teste de desempenho das 300 caixas.

## Ordem proposta

1. A (PR #23).
2. D, logo depois do A (decisão do Rafael em 24/12/2026: a parte do processo é a mais urgente).
3. B e C, um PR cada.
4. E depois da decisão D-2, com plano próprio.
5. F junto com a contratação do Supabase Pro.

## Fora deste plano

Envio de e-mail e WhatsApp, e-mail real de entrada, OCR, Fase 3 e
planilha de pessoas continuam dependendo de decisão própria.

## Perguntas para a auditoria do Codex

1. Algum item acrescenta regra, campo obrigatório ou passo ao usuário? Onde dá para simplificar
   mais?
2. Sugestões para o Início (U1) e para a tela do processo (D), pensando em quem usa o dia todo.
3. A minuta editável (D) é compatível com a regra "documentos enviados não se editam nem se
   apagam"?
4. A ordem dos pacotes faz sentido?
