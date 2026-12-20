# Plano de fases do Liame

Estado em 19/12/2026, branch `claude/fase-0-planejamento`.

## O que já existe

| Item | Situação |
|---|---|
| `public/` (index.html, app.js, style.css) | MVP estático em JS puro, `localStorage`, numeração `PR-NNNN`, 2 unidades fixas, sem hierarquia de áreas. |
| `tests/fluxo.py` | Teste Playwright (Python) do MVP acima. |
| `docs/prototipo/index.html` | Protótipo aprovado (adicionado nesta branch): `LIA-AAAA.NNNNNN`, `HMTJ/HEAL/GEMOD`, encaminhamento simultâneo, leitura de ofício, assistente, huddle, painel, estrutura. |

**Proposta de encaixe:** o protótipo é a referência. `public/` vira demo legada (sem evolução) e
sai do repositório no fim da Fase 4, quando a versão real cobrir os mesmos fluxos.

## Modelo de dados central (precisa de OK antes da Fase 1)

```
entidade (id, sigla, nome)
unidade  (id, entidade_id, sigla, nome)                       -- HEAL, HCRI
area     (id, entidade_id, unidade_id NULL, sigla, nome, caminho) -- HMTJ/HEAL/GEMOD; unidade NULL = nível da entidade (DIREX)
orgao_externo (id, entidade_id, sigla, nome)                  -- SES/COFIN
perfil   (user_id, entidade_id, papel, unidade_id NULL, area_id NULL, orgao_id NULL)  -- admin_entidade | diretor | area | monitor_liame | ente_publico
monitor_unidade (user_id, unidade_id)
processo (id, entidade_id, nup, tipo, assunto, objeto, orgao_id, unidade_id,
          recebido_em, prazo, prazo_tipo, risco, concluido_em)
processo_area (processo_id, area_id, papel[providencias|conhecimento], aberta, aberta_em, fechada_em)
documento (id, entidade_id, processo_id, tipo, titulo, autor_area_id, storage_path, texto, criado_em)  -- só INSERT
andamento (id, entidade_id, processo_id, ator[usuario|ia|monitor], user_id, area_id, acao, detalhe jsonb, criado_em) -- só INSERT
feriado  (id, entidade_id NULL, data, descricao)
acesso_documento (id, entidade_id, documento_id, user_id, criado_em)
-- Fase 5: exemplo_resposta, feedback_ia (com embedding vector, sempre com entidade_id)
```

- `nup` gerado no banco por sequência anual por entidade: `LIA-2026.000412`.
- Imutabilidade: `documento` e `andamento` sem UPDATE/DELETE (RLS + trigger que rejeita).
- "Com quem está" = `processo_area` com `aberta = true`. Concluir na área fecha a linha; se não
  sobrar nenhuma aberta com `providencias`, reabre a diretoria da unidade.

## Fases

| Fase | Entrega | Pronto quando |
|---|---|---|
| 1 · Base | Next.js + TS + Tailwind, CI (lint, typecheck, testes), Supabase (migrações, Auth), 5 perfis, cadastro entidade/unidade/área, RLS em tudo, seed fictício do protótipo. | Login por perfil; teste automatizado prova que usuário da entidade A não lê a B. |
| 2 · Tramitação | Autuar manual, caixa por área, processo, documentos, despacho, tramitar (multi), concluir, responder, histórico, prazo corrido/útil com feriados. | Fluxo do protótipo ponta a ponta com testes Playwright. |
| 3 · IA | Upload de PDF (texto/OCR), extração com schema zod e revisão humana antes de autuar, encaminhamento automático, assistente de rascunho. | IA registra no histórico como `Liame (IA)`; nada sai sem clique humano. |
| 4 · Monitor e diretoria | Huddle (vencidos, ≤3 dias, parados 4+), pauta, cobranças, painel completo, PDF. | Telas equivalentes às do protótipo; demo legada removida. |
| 5 · ML | Base de conhecimento por entidade, embeddings, sugestão de área/resposta, feedback, métrica de acerto. | Métrica de acerto visível; isolamento por entidade testado. |
| 6 · E-mail | Endereço dedicado por entidade, autuação pendente de confirmação humana. | Nada é autuado sem confirmação. |

Depois (só arquitetura preparada): chat com monitores, agenda, integrações SGH/RH/Financeiro.

## Decisões (aprovadas em 19/12/2026)

Plano e as 4 decisões abaixo aprovados pelo Rafael. Orientação adicional: tramitação segue a
lógica do SEI; o visual tem padrão próprio do Liame.

1. **CI e PRs no GitHub** (GitHub Actions + Pull Request) no lugar de GitLab CI/MR, já que o
   repositório está no GitHub.
2. **Modelo de dados acima** (é o ponto mais difícil de desfazer).
3. **Contas externas** (você cria; eu nunca vejo as chaves): projeto Supabase, site Netlify e
   chave da API da Anthropic, salvos como segredos do ambiente/CI. Até lá, a Fase 1 roda com
   Supabase local (Docker) e testes, sem nada publicado.
4. **Demo legada**: mantida até a Fase 4, movida para `legacy/demo/` (o `public/` agora é do Next.js).

## Fase 2 · decisões de implementação (para revisão no PR)

Dentro do modelo aprovado; nada foi enviado para fora do Liame.

1. **Escrita só por funções do banco.** Autuar, tramitar, despachar, concluir, responder e
   redistribuir são funções (RPC) que validam o perfil e gravam o andamento na mesma transação.
   Ninguém insere ou altera processo, documento ou andamento direto pela API.
2. **Quem vê:** admin (toda a entidade), diretor (a sua unidade; sem unidade, toda a entidade),
   área (onde participa ou participou, inclusive a que autuou), monitor (unidades atribuídas).
   Ente público ainda não vê processos.
3. **Quem tramita e responde:** admin, diretor da unidade ou área com providências abertas.
   Área com conhecimento registra ciência. A diretoria não "conclui": responde ao órgão.
4. **Responder ao órgão registra a resposta** (ofício numerado `NNN/AAAA · ENT/UNID`) e conclui.
   **Não envia** e-mail nem dados ao órgão: envio externo fica para decisão sua.
5. **Prazo** calculado na autuação e gravado no processo: corridos (recebimento + N, empurrado
   para o próximo dia útil), úteis (N dias úteis a partir do dia seguinte) ou data fixa. Feriados
   nacionais 2026–2027 vêm na migração; a entidade cadastra os seus (estaduais, municipais, pontos
   facultativos). Feriado novo não muda prazo já calculado.
6. **Troca de diretoria / reorganização:** área com providências abertas não é desativada; o admin
   redistribui os processos para outra área (com andamento em cada um) e depois desativa.
   Unidade com processos em aberto também não é desativada.
7. **Documento recebido** nesta fase é o texto colado; o PDF com leitura automática é da Fase 3.
8. **Acréscimos ao modelo** (sem mudar o desenho): `processo.numero_documento/criado_por`;
   `documento.autor_caminho/autor_nome/autor_orgao_id` e `andamento.ator_rotulo/usuario_nome`
   (retrato do autor na data, para o histórico não mudar se a área for renomeada);
   `feriado.ativo`; numeração em `privado.sequencia`; uma linha por processo e área em
   `processo_area` (reabre a mesma linha).

## Fase 2.1 · Lógica do SEI (aprovada em 19/12/2026; implementada no PR #3)

### Ajustes aprovados na revisão do plano (incorporados)

1. Histórico de cada passagem pela mesma área (`evento_area`, com `ciclo`): entrada,
   recebimento, atribuição e saída, sem sobrescrever a anterior.
2. Recebimento automático (abrir) separado da ciência formal.
3. Retornos programados independentes, em cascata, sem ciclos e sem pendências órfãs em
   redistribuições (transferidos ou cancelados com registro; desativação bloqueada).
4. Resposta só pela diretoria da unidade; com pendências, conclusão excepcional justificada e
   auditável.
5. Monitor da Liame consulta responsáveis, prazos, movimentações e pendências, sem o texto.
6. Leitura e atuação pela área selecionada (perfil em uso), sem somar as áreas da pessoa.
7. Migração sem inventar autores ou datas de recebimento.
8. AGENTS.md e CLAUDE.md atualizados; testes de regressão no banco e na interface.

Terceira revisão do PR #3 (corrigido no mesmo PR): despacho finalizado numa transação só,
com identidade e versão da minuta conferidas (versão obrigatória); redistribuição sem retorno
circular; a área que herda a cobrança de um retorno vê o processo (sem o conteúdo); orientação
visível sobre dados pessoais em assunto e objeto. Quarta revisão: a redistribuição cancela
primeiro as autocobranças e só depois avalia duplicidade e ciclo, sem perder cobranças válidas
nem depender da ordem de criação dos retornos. Decisões de produto registradas: metadados
com vários perfis aceitos provisoriamente (rever na Fase 2.2); monitor continua sem o texto.

Sugestão do revisor, aceita pelo Rafael em 20/12/2026: Fase 2.2 com modelos de documentos,
marcadores, relacionamento entre processos e acompanhamento especial, antes da IA (ver abaixo).

Pedido do Rafael: "a lógica tem que ser a mesma do SEI". Referência: `docs/sei-referencia.md`,
tirada do Manual do Usuário do SEI. Decidido em 19/12/2026: PR novo, seguindo o SEI nos três
pontos abaixo (a, b, c). O visual continua com padrão próprio do Liame.

### Decisões aprovadas

- **a) Conteúdo só para quem participou.** Texto de documento só para perfis cuja área teve o
  processo aberto (como o processo restrito do SEI). Os outros veem o número, os metadados e os
  títulos.
- **b) Rascunho pode ser excluído.** Enquanto é rascunho, a área autora pode editá-lo ou excluí-lo,
  e a exclusão fica no histórico. Documento finalizado continua imutável, como hoje.
- **c) Ninguém tem um "caixa de tudo".** A visão da entidade inteira vira a tela **Pesquisa**
  (admin e diretoria). O dia a dia é o Controle de Processos da área.

### O que muda para o usuário

1. **"Demandas" vira "Processos"** em todas as telas. A rota `/demandas` passa a ser `/processos`,
   e a antiga redireciona para a nova.
2. **Área em que estou:** caixa de seleção no topo com as áreas dos perfis do usuário. Tudo o que
   ele faz fica registrado em nome dessa área (no SEI, a unidade).
3. **Controle de Processos** da área: o que está aberto nela, em **Recebidos** e **Gerados**.
   - Em vermelho até alguém da área abrir. O primeiro que abre registra "Recebido por <nome>" no
     histórico.
   - Coluna "Atribuído para", filtro **Atribuídos a mim** e alertas de retorno programado.
4. **Atribuir** o processo a uma pessoa da área, com redistribuição.
   - Automático para quem autua e para quem reabre.
   - Bloqueado enquanto o processo não foi recebido.
   - Cai quando o processo sai da área.
   - Não impede os colegas da área de trabalhar no processo.
5. **Enviar** (nome do SEI para tramitar) **conclui na área de origem**, salvo "Manter aberto na
   minha área". Pode levar um **retorno programado** (data em que o destino deve devolver).
6. **Retorno programado** (os prazos internos):
   - A área com prazo pendente só pode **devolver** para quem pediu, ou enviar a terceiros
     **mantendo o processo aberto**. Neste caso pode dar o seu próprio prazo, em cascata.
   - Não pode concluir antes de devolver.
   - Tela com **Para devolver** e **Aguardando retorno**. Quem deu o prazo pode prorrogá-lo ou
     cancelá-lo, sempre com registro no histórico.
   - O prazo do órgão externo (o prazo do ofício) continua no processo, como hoje.
7. **Reabrir na área:** qualquer área por onde o processo passou, enquanto ele não foi respondido
   ao órgão.
8. **Resposta institucional:** só a **diretoria** responde ao órgão (registra o ofício de
   resposta), como o signatário no SEI. As áreas devolvem o processo para ela.
9. **Rascunho** (despacho ou minuta de resposta): editável e excluível pela área autora. Ao
   **finalizar**, vira documento imutável. Quando a IA chegar (Fase 3), as minutas dela também
   entram como rascunho, porque a IA nunca envia nada sozinha.
10. **Pesquisa** (admin e diretoria): número, assunto, órgão, situação e com quem está, na
    entidade toda, inclusive processos concluídos. O conteúdo dos documentos segue a regra (a).

Fica para depois: anotação, marcadores, acompanhamento especial, sobrestar, relacionar, anexar,
blocos, ciência em documento e cancelamento de documento finalizado.

### Mudanças no modelo de dados (ponto difícil de desfazer)

```
processo_area  + origem ('gerado'|'recebido')          -- coluna Gerados/Recebidos da área
               + recebida_em, recebida_por             -- null = vermelho (não visualizado)
               + atribuida_a (user), atribuida_em      -- uma pessoa por processo e área; zera ao fechar
retorno_programado (id, entidade_id, processo_id, area_origem_id, area_destino_id,
                    data, situacao ['pendente'|'devolvido'|'cancelado'], criado_em, criado_por,
                    encerrado_em)                      -- prorrogação = nova data + andamento
rascunho (id, entidade_id, processo_id, area_id, tipo, titulo, texto, criado_por,
          atualizado_em)                               -- única tabela editável; finalizar = insert em documento + delete aqui
acao_andamento + 'recebido', 'atribuido', 'retorno_definido', 'retorno_prorrogado',
                 'retorno_cancelado', 'reaberto', 'rascunho_excluido', 'documento_finalizado'
```

- **Funções (RPC) novas ou alteradas:**
  - `receber`, `atribuir`, `reabrir`, `salvar_rascunho`, `excluir_rascunho`,
    `finalizar_despacho`, `prorrogar_retorno`, `cancelar_retorno`;
  - `tramitar` passa a receber `manter_aberto` e `retorno`;
  - `responder` só pela diretoria.
  - Todas recebem a **área em que estou** e conferem se o perfil é daquela área.
- **Visibilidade:**
  - A regra (a) entra em `ler_documento`: o texto só sai se o perfil tiver área com linha em
    `processo_area` daquele processo.
  - Admin e diretor sem área passam a ver só os metadados pela Pesquisa. **Consequência:** quem
    autua ou age num processo precisa de um perfil de área (o admin que hoje autua ganha um perfil
    na área de protocolo ou na diretoria).
- **Migração dos dados existentes:**
  - Linhas abertas hoje viram "recebidas". A área que autuou vira "gerado". Ninguém fica em
    vermelho.
  - A atribuição fica vazia.
  - Prazos internos ainda não existem, então não há o que migrar.
- **Seed fictício:** passa a ter processos em vermelho, atribuídos e com retorno programado
  (vencendo e vencido), para a demonstração.
- **Testes:** cada regra acima ganha teste de banco (inclusive as recusas) e o fluxo ponta a ponta
  ganha E2E: receber, atribuir, enviar com retorno, devolver, concluir e reabrir.

## Fase 2.2 · Ferramentas da área (aprovada com ajustes em 20/12/2026; incorporada pelo PR #5)

Fecha o "motor do SEI" antes da IA (Fase 3). Sugestão do Codex na revisão da Fase 2.1, aceita
pelo Rafael em 20/12/2026; plano revisado pelo Codex (APROVAR COM AJUSTES) e ajustes
incorporados abaixo. Segue a lógica do SEI (`docs/sei-referencia.md`, seção 11) com o visual do
Liame. Nada passa de uma entidade para outra.

### Decisões do Rafael (20/12/2026)

1. **Anotação** entra na 2.2.
2. **Anexar processos** fica para depois; relacionar cobre a reiteração de ofícios.
3. **Modelos** da entidade (administração) e da área.

### Visibilidade (regra de produto, revisão do Codex)

| Informação | Quem vê |
|---|---|
| Anotação, marcadores e acompanhamento especial | Só a própria área (nunca outras áreas, a administração sem área ou o monitor) |
| Modelo institucional | Áreas da entidade; gerido pela administração |
| Modelo da área | Só a própria área |
| Tramitação, responsável e prazo | Conforme o acesso ao processo pelo perfil em uso |
| Conteúdo dos documentos | Só áreas por onde o processo passou (Fase 2.1) |

### 1. Perfil em uso aplicado no banco (bloqueante 1)

- O perfil em uso vai em cada requisição ao banco (cabeçalho `x-liame-perfil`).
  `privado.perfil_em_uso()` só o aceita se for do usuário autenticado, ativo e da entidade.
  Sem cabeçalho: vale o único perfil ativo da pessoa; com mais de um perfil e sem cabeçalho, o
  banco não devolve processo nenhum (fail-closed).
- `privado.pode_ver_processo` (usada pelo RLS de processo, linhas, documentos, andamento,
  retornos, passagens e pelas views `vw_controle`/`vw_retorno`) passa a olhar só o perfil em uso,
  não a soma dos perfis. Vale para detalhe do processo, listas, contagens, alertas, Pesquisa e
  relacionamentos.
- Funções com `p_perfil` recusam um perfil diferente do perfil em uso da requisição
  (`perfil_divergente`). `ler_documento` passa a conferir a visibilidade pelo próprio `p_perfil`.
- Permissões institucionais continuam pelo perfil usado: administração vê a entidade, diretoria
  a sua unidade, monitor as unidades que acompanha. O seletor "Área em que estou" passa a listar
  também os perfis sem área (administração, diretoria e monitor, só consulta), para a pessoa
  escolher com qual perfil consulta.
- Testes: pessoa com dois perfis na mesma entidade (GEMOD e GEFIN) e pessoa com perfis em duas
  entidades.

### 2. Modelos de documento, com versões (importante 1, sugestão 1)

- `modelo_documento` (situação, tipo, nome, versão atual; institucional quando `area_id` é nulo)
  e `modelo_documento_versao` (cada versão, imutável: nome, texto, quem e quando).
- Institucional: criado e alterado pela administração. Da área: pela própria área.
- Alterar cria uma versão nova, com a versão aberta conferida (`modelo_alterado`). Desativar não
  apaga versões nem afeta textos já preenchidos.
- Campos automáticos numa lista fechada: `{{nup}}`, `{{orgao}}`, `{{numero_documento}}`,
  `{{assunto}}`, `{{prazo}}`, `{{unidade}}`, `{{area}}`, `{{responsavel}}` (nome do responsável
  pela elaboração; ainda não há assinatura formal) e `{{data}}`. Outra variável é recusada
  (`variavel_invalida`).
- A minuta e o documento final guardam a referência opcional à versão do modelo usada.
- Na tela, aplicar um modelo numa minuta já escrita pede escolha: inserir no cursor, substituir
  (com confirmação) ou cancelar. Nunca sobrescreve em silêncio.
- Orientação visível: modelo não leva dado pessoal.

### 3. Marcadores (importante 3, sugestão 2)

- `marcador` (da área; nome, cor de uma paleta fixa com contraste, ativo), `processo_marcador`
  (marcações atuais: vários por processo, o mesmo marcador uma vez só) e `marcador_evento`
  (histórico imutável, com o nome e a cor do momento).
- Chaves compostas `(marcador, área)` garantem no banco que um marcador da GEMOD não é usado pela
  GEFIN, mesmo na mesma unidade.
- Desativar o marcador tira as marcações atuais (com evento) e preserva o histórico, que continua
  visível só para a área. A cor sempre aparece com o nome.
- Filtro por marcador no Controle de Processos.

### 4. Anotação (importante 2)

- Uma anotação ativa por área e processo, editável por quem está na área, com autoria, última
  alteração e versão (`anotacao_alterada` se outra pessoa gravou antes). Pode ser removida.
- Continua lá quando o processo sai e volta à área. Nunca aparece no andamento, para outras
  áreas ou para o monitor. Orientação visível sobre dados pessoais e de saúde.
- Prioridade aparece como alerta no Controle de Processos.

### 5. Relacionar processos (bloqueante 2)

- `processo_relacionado`: par sem ordem (`processo_a < processo_b`), mesma entidade por chave
  estrangeira composta, sem autorrelacionamento e sem duplicidade em qualquer sentido (índice
  único nos vínculos ativos). Desfazer marca quando e por quem; o vínculo antigo fica, e um novo
  pode ser criado depois.
- Criar exige: perfil em uso com acesso aos **dois** processos e o processo de origem aberto na
  área. Processo sem acesso responde como inexistente (não revela que existe).
- Desfazer exige acesso aos dois e um deles aberto na área.
- O vínculo e o andamento dos dois processos são gravados na mesma transação, com os dois
  processos travados em ordem fixa.
- Na tela: NUP, assunto e situação para quem vê o relacionado; só o NUP e "sem acesso" para
  quem não vê.

### 6. Acompanhamento especial (importante 4)

- `grupo_acompanhamento` (da área; renomear e desativar sem perder as associações) e
  `acompanhamento` (área, processo, grupo, observação).
- Só processos que o perfil em uso vê. O acesso é conferido de novo a cada consulta, inclusive
  nas contagens: quando a área perde o acesso (ex.: o retorno herdado foi cancelado), o processo
  some da lista. Nada é ampliado.
- Não entra no andamento do processo.

### Fica para depois

- Anexar processos, sobrestar, blocos internos, operações em lote e nível de acesso sigiloso.
- Assinatura eletrônica (gov.br ou provedor como DocuSign/Clicksign): fase própria depois da 3,
  porque envia documentos para fora do Liame.

### Banco

- Migração nova; as já mergeadas não são editadas. Tabelas novas com `entidade_id`, RLS e
  escrita só por funções (RPC). Anotação, marcadores, grupos e acompanhamentos não têm leitura
  direta: saem por funções com `p_perfil`. `acao_andamento` + `relacionado`,
  `relacionamento_desfeito`.

### Testes

- Banco: cada regra e recusa; isolamento (dois perfis na mesma entidade, perfis em entidades
  diferentes, outra área da mesma unidade); concorrência (versão de modelo e de anotação,
  relacionamento duplicado); versionamento de modelos; perda de acesso no acompanhamento.
- E2E: aplicar modelo, marcar e filtrar, anotar, relacionar e desfazer, acompanhar.
- Seed fictício ganha modelos, marcadores, anotação, processos relacionados e acompanhamentos.

### Fase 2.2 · notas da implementação (para revisão no PR)

- Migração nova `20261222120000_ferramentas_da_area.sql`; nenhuma migração da `main` foi editada.
- Consulta (Pesquisa e tela do processo): o seletor "Consultar como" lista todos os perfis da
  pessoa na entidade. Sem escolha, vale o da administração (vê toda a entidade); senão a área em
  que se está. Para agir, escolhe-se a área ("Área em que estou").
- A estrutura (`/estrutura`) conta os processos abertos com o perfil da administração.
- Seed: dois modelos fictícios da entidade (despacho e ofício de resposta), sem dados pessoais. O
  texto inicial da resposta (padrão da Fase 2.1) continua; o modelo é opcional.
- Concorrência: além da conferência de versão (modelo, anotação) e dos índices únicos, a corrida
  entre desativar/alterar e aplicar marcadores tem teste com duas sessões reais do PostgreSQL
  (`tests/db/concorrencia.test.ts`): a sessão A segura a linha do marcador, a B espera a trava
  (conferido em `pg_stat_activity`) e, depois do commit de A, é recusada (`marcador_inativo`) ou
  grava o nome novo. Sem a trava, o teste falha.
- Revisão do PR #5 (Codex): perfil passado = perfil em uso em todas as funções
  (`perfil_nao_selecionado`); Controle filtra por marcador no banco (`controle_com_marcador`) e
  carrega marcações/anotações só da página; alerta de anotação prioritária contado no banco;
  Acompanhamento especial paginado no banco; links levam o perfil resolvido; relacionados sem
  acesso só com o NUP. Modelo padrão da resposta: decisão posterior (segue o texto da Fase 2.1).
- Segunda auditoria do PR #5 (Codex): `marcacoes` devolve uma linha por processo com os
  marcadores em JSON (100 processos × 11 marcadores não perdem marcador no limite de 1.000
  linhas); o andamento de relacionar/desfazer não leva mais o id do vínculo.
- Dados do evento × dados do processo relacionado: no andamento de um processo, a data, o autor
  e a área do evento de relacionar/desfazer são a auditoria **desse** processo e ficam visíveis a
  quem o vê (rastreabilidade). O que identifica ou descreve o **outro** processo (id, id do
  vínculo, assunto, prazo, situação, quem o relacionou do lado de lá) só aparece para quem também
  vê o outro processo; para os demais, apenas o NUP, como no SEI.


## Fase 2.3 · Usabilidade do dia a dia (aprovada com ajustes em 20/12/2026)

Origem: avaliação da demonstração por dois consultores (20/12/2026), triada pelo Claude e
aprovada pelo Rafael. Plano revisado pelo Codex (APROVAR COM AJUSTES: 2 bloqueantes de projeto,
5 importantes, 3 sugestões), todos incorporados abaixo. Objetivo: ao abrir o Liame, a pessoa
responde de imediato a quatro perguntas: **o que preciso fazer, quem é responsável, qual é o
prazo e o que está impedindo a conclusão**.

**Sem mudança no modelo de dados central.** Uma migração nova, aditiva: colunas no fim das views,
funções de leitura (pendências) e a função `assumir_processo`. Nenhuma tabela nova, nenhuma regra
de acesso afrouxada, nenhuma migração anterior editada.

### Fora do escopo (decisões pendentes do Rafael, fases próprias)

| Item | Onde |
|---|---|
| Caminho completo da resposta: elaborar → aprovar → registrar envio → comprovar envio → confirmar recebimento; barra de etapas; processo de origem no Estado/SEI | Fase 2.4 |
| Anexar o PDF do ofício (arquivo com dados pessoais e de saúde) | Fase própria, antes da IA |
| Tirar `?como=` do endereço (cookie) | Adiado (muda a correção I3 do PR #5) |
| Notificações (sino interno; e-mail é envio para fora) | Adiado |
| Envio para conhecimento no painel de envio (altera `tramitar`) | Adiado |
| Áreas frequentes no envio | Adiado |
| IA | Fase 3, suspensa |

Enquanto a 2.4 não vem, os textos da interface dizem o que o Liame faz hoje: o botão final da
resposta passa a **"Registrar resposta e concluir"** (o Liame registra; não envia nada ao órgão).

### 1. Próxima ação: precedência determinística (bloqueante 1)

Uma única regra, pura e testada (`src/lib/proxima-acao.ts`). **A primeira condição verdadeira, de
cima para baixo, decide a ação principal.** O destaque só muda o peso visual do botão: nada é
executado sozinho, e o banco continua revalidando cada ação.

| # | Situação (área em que se está) | Ação principal |
|---|---|---|
| 1 | Processo respondido, ou perfil só de consulta (sem área, monitor) | Nenhuma |
| 2 | Processo fechado na área, mas a área participou | Nenhuma principal; **Reabrir** fica como ação secundária |
| 3 | Aberto para conhecimento | **Registrar ciência** |
| 4 | Providências sem responsável | **Assumir processo** |
| 5 | Providências atribuídas e retorno programado devido pela área | **Devolver para <área>** |
| 6 | Diretoria competente (da unidade, com providências), sem outras providências abertas e sem retornos pendentes | **Responder ao órgão** |
| 7 | Providências atribuídas à própria pessoa | **Elaborar despacho** |
| 8 | Providências atribuídas a outra pessoa | Nenhuma principal; mostra o responsável e as ações secundárias |
| 9 | Demais situações (processo não aberto e sem participação da área) | Nenhuma |

- As ações secundárias continuam as de hoje: quem deve devolver pode elaborar despacho antes; a
  diretoria com pendências mantém a resposta excepcional com justificativa; a atribuição a outra
  pessoa não tira dos colegas o que eles já podiam fazer.
- "Despacho" passa a **"Elaborar despacho"**; "Enviar processo" passa a **"Encaminhar para outra
  área"**.

### 2. Assumir processo sem sobrescrever (bloqueante 2)

| Operação | Comportamento |
|---|---|
| **Assumir processo** (`public.assumir_processo`, nova) | Só quando a linha da área está sem responsável. Trava o processo (`processo_para_agir`, `for update`), relê a linha **depois da trava** e confere. Se outra pessoa assumiu antes: recusa com `ja_atribuido` e o nome de quem assumiu; a tela mostra "Este processo acabou de ser assumido por <nome>. A tela foi atualizada." Se a própria pessoa já é a responsável, não faz nada. Só providências (conhecimento não tem responsável operacional). Registra `atribuido` no andamento, como hoje. |
| **Atribuir** (`public.atribuir`, sem mudança) | Escolher uma pessoa da área. |
| **Reatribuir** (mesma função) | Trocar deliberadamente o responsável: na tela, o botão vira "Reatribuir" quando já há responsável. |

Teste obrigatório com **duas sessões independentes** do PostgreSQL: as duas tentam assumir ao
mesmo tempo; só uma consegue, a outra recebe `ja_atribuido` com o nome da primeira.

### 3. Início: "Pendências da minha área" (importante 1)

Contadores **contados no banco** (`public.pendencias_da_area`), sempre restritos à área do perfil
validado pelo banco (`privado.perfil_atuante`: perfil passado = perfil em uso), com a
visibilidade conferida (`perfil_ve_processo`). Datas pelo fuso de São Paulo (`privado.hoje()`).
Cada processo conta **uma vez por contador** e pode aparecer em mais de um contador.

| Grupo | Contador | Regra |
|---|---|---|
| Prazos | **Vencidos** | Providências abertas na área e prazo do órgão **antes de hoje** |
| Prazos | **Vencem hoje** | Providências abertas na área e prazo do órgão **igual a hoje** |
| Prazos | **Próximos 3 dias** | Providências abertas na área e prazo do órgão **de amanhã até hoje + 3**, inclusive |
| Prazos | **Para devolver** | Retorno programado **pendente devido pela área** (destino = área) |
| Organização | **Novos na área** | Participação aberta (providências ou conhecimento) com recebimento ainda não registrado |
| Organização | **Sem responsável** | **Providências** abertas na área sem atribuição (conhecimento não entra) |
| Organização | **Parados** | Providências abertas e paradas na área há **4 dias corridos** ou mais (seção 4) |
| Organização | **Aguardando retorno** | Retorno programado **pendente solicitado pela área** (origem = área), **mesmo sem o processo aberto na área** (vem de `retorno_programado`, não do Controle) |

- O prazo do órgão e o prazo de devolução (retorno programado) **nunca se misturam**: "Para
  devolver" usa só o retorno; os três de prazo usam só o prazo do órgão.
- Tela em dois grupos (Prazos; Organização da área) e, abaixo, **uma lista de trabalho** que segue
  o contador escolhido (`public.pendencias`, mesma regra e mesmo filtro), paginada e ordenada no
  banco (data mais urgente, NUP, id), 50 por página.
- Os alertas atuais (Controle e Pesquisa) passam a separar **vencidos** (antes de hoje) de **vencem
  hoje** (`src/lib/processos.ts`), para não contradizer os indicadores.
- Sem área (administração sem área, monitor): resumo pelo perfil de consulta (vencidos, vencem
  hoje, próximos 3 dias da entidade ou das unidades acompanhadas) e atalho para a Pesquisa.
- Menu lateral: itens futuros com o rótulo "Em breve" no lugar de "Fase 4".

### 4. "Parado" por área e por ciclo (importante 2)

- **Última movimentação do processo** (já existe em `vw_processo`): atividade geral dos autos.
- **Parado na minha área** (novo, `parado_desde` na `vw_controle`): a mais recente entre o início
  do ciclo atual da área (`processo_area.aberta_em`, que a reabertura renova) e o último ato
  **relevante da própria área** nesse ciclo.
- Atos relevantes (lista fechada): autuar, encaminhar (tramitar), despacho, ciência, concluir na
  área, responder, reabrir, prorrogar ou cancelar retorno, conclusão excepcional.
- **Não reiniciam o relógio:** abrir/receber, atribuir/assumir, marcador, anotação, relacionar,
  acompanhamento, cobrança do monitor e movimentação de **outra** área.
- Limiar inicial: **4 dias corridos**, alinhado ao que o AGENTS.md já prevê para o monitor (decisão
  de produto do Rafael; pode mudar sem mexer no modelo).

### 5. Tela do processo: topo com o essencial

- Bloco de abertura no lugar da faixa colorida com frase longa: assunto; o que o órgão pede
  (primeiras linhas do Objeto, com "ver mais"); indicadores separados: **Prazo do órgão**,
  **Devolver para <área>** (quando houver retorno devido; seção 7), **Com quem está**, **Para
  conhecimento**, **Responsável** (ou "Sem responsável"), **Parado na área há X dias**.
- Selo do canto e bloco usam a mesma fonte de verdade.
- Próxima ação em destaque (seção 1); demais ações secundárias.
- Coluna direita: "Com quem está" e os retornos sobem para ela (o andamento segue no corpo).

### 6. Busca normalizada por número (importante 3)

- Duas chaves novas, separadas, no fim da `vw_processo`: `nup_busca` e `numero_busca` =
  minúsculas **só com letras e dígitos** (sem pontos, barras, traços, espaços, acentos). Nada de
  concatenar campos numa chave só. Campo nulo dá chave nula.
- O app normaliza o termo do mesmo jeito (`src/lib/busca.ts`); se o termo normalizado ficar vazio
  (só pontuação), a condição normalizada é ignorada. A busca textual atual continua.

| Cadastrado | Pesquisa | Encontra? |
|---|---|---|
| Ofício nº 2.184/2026 | 2184/2026 | Sim |
| Ofício nº 2.184/2026 | 21842026 | Sim |
| Ofício nº 2.184/2026 | 2.184/2026 | Sim |
| Ofício nº 2.184/2026 | 2184 | Sim |
| LIA-2026.000412 | LIA2026000412 | Sim |
| LIA-2026.000412 | lia-2026.000412 | Sim |
| LIA-2026.000412 | 2026000412 | Sim |
| Ofício nº 2.184/2026 | 2184/2025 | Não |

### 7. Prazo do órgão × prazo de devolução (importante 5)

- Quando a área deve um retorno programado, cartão (Controle e Início) e tela do processo mostram
  **os dois prazos**, com a obrigação mais urgente da área em destaque. Exemplo:
  "Devolver à HMTJ/HEAL — vencido há 2 dias" e, abaixo, "Prazo do órgão — faltam 8 dias".
- O vermelho fica só para atraso (de qualquer um dos dois prazos); processo que ninguém da área
  abriu passa a **"Novo na área"** (tom informativo), no Controle, no Início e no processo.
- "Vencido há X dias" com tamanho legível (nunca 11 px).

### 8. Controle de Processos

- **Cartão inteiro clicável**, com `prefetch={false}`: abrir o processo registra o recebimento, e
  passar o mouse ou rolar a tela **não pode** tirar o "Novo na área".
- O cartão mostra **com quem está** (áreas com providências), **responsável da própria área** e
  **dias que faltam** (ou há quantos venceu), além do retorno devido (seção 7).
- **Visão em lista** (`?visao=lista`), ordenável por prazo, NUP e recebimento, com ordem estável e
  paginação no banco.
- **Filtro por situação do prazo** (vencidos, vencem hoje, próximos 3 dias), no banco, combinável
  com "Atribuídos a mim", marcador e paginação.

### 9. Views: RLS e cardinalidade (importante 4)

- `create or replace view` mantendo **`security_invoker = true`** nas duas views, com as colunas
  novas **no fim**, sem mudar nome, tipo ou ordem das existentes.
- `vw_controle` continua com **uma linha por processo e área aberta**. Colunas novas:
  `providencias_abertas` (caminhos das áreas com providências abertas, agregados numa subconsulta,
  sem junção que multiplique linhas), `parado_desde` e `retorno_devido_origem_id`. A atribuição
  mostrada é sempre a da **própria linha** (a área do Controle), nunca a de outras áreas.
- Nada de texto de documento, minuta, anotação ou marcador nas views.
- `controle_com_marcador` (que devolve o tipo da `vw_controle`) é conferida depois da mudança.
- Monitor continua vendo só as unidades atribuídas: as colunas novas não ampliam linhas (o RLS da
  view de origem é o mesmo).

### 10. Iniciar processo, envio, siglas, legibilidade e contexto

- **Iniciar:** prazo vazio e obrigatório; dica curta de LGPD junto aos campos (mantém o testid
  `orientacao-dados-pessoais`); áreas com sigla e nome.
- **Envio:** busca de área (filtro local sobre a lista já carregada) e o texto "Todas as áreas
  marcadas recebem para providências".
- **Siglas:** o componente de caminho mostra o nome da área ao passar o mouse, **ao receber foco
  pelo teclado e ao toque** (celular); nos pontos de decisão o nome aparece direto ao lado.
- **Legibilidade:** texto base de 14 para 15 px, cinzas mais escuros, contraste mínimo WCAG AA
  (4,5:1) conferido por teste unitário sobre as cores do tema.
- **Telas vazias** explicam a função e oferecem a ação.
- **Pesquisa:** busca no topo, em destaque; busca geral no cabeçalho que leva à Pesquisa com o
  perfil em uso.
- **Voltar preservando o contexto:** os links para o processo levam `volta=<endereço de origem>`
  (Controle com área, página, filtros, ordenação e visão; Início com o contador; Pesquisa com
  filtro e termo). O botão de voltar do processo usa esse endereço, aceito **só se for um caminho
  interno** do Liame (começa com uma das rotas conhecidas; nunca `//` ou endereço externo); senão,
  volta ao Controle com o perfil em uso.

### Testes

- **Banco:**
  - duas sessões assumindo ao mesmo tempo (só uma consegue);
  - cada contador nos limites de data: ontem, hoje, amanhã, D+3 e D+4;
  - processo aberto em três áreas (GEMOD e GEFIN com providências, diretoria com conhecimento):
    uma linha na GEMOD, GEFIN listada em "com quem está", atribuição da GEMOD, contadores sem
    duplicar;
  - "Aguardando retorno" sem o processo aberto na área;
  - devolução vencida com prazo do órgão futuro (conta em "Para devolver", não em "Vencidos");
  - movimentação de outra área não reinicia "parado" local; reabrir reinicia o ciclo;
  - usuário com dois perfis: contagens diferentes por perfil; perfil ausente recusado com vários
    perfis e aceito com um só;
  - monitor com unidades atribuídas e não atribuídas;
  - Controle combinando marcador, situação do prazo, atribuição e paginação;
  - busca normalizada (tabela da seção 6, espaços, letras, pontuação isolada, nulos, caracteres
    especiais, termo vazio depois de normalizar);
  - mais de 1.000 processos na área: contagens e última página da lista de pendências.
- **Unidade:** próxima ação (cada linha e combinações com várias condições verdadeiras, inclusive
  diretoria com retorno pendente); normalização do termo; dias até o prazo com virada do dia no
  fuso de São Paulo; textos dos indicadores; contraste do tema; validação do endereço de volta.
- **E2E:** Início com contadores e lista; cartão clicável **sem** registrar recebimento ao passar o
  mouse; visão em lista ordenada; "Assumir processo" muda a ação para "Elaborar despacho";
  diretoria com retorno pendente; processo fechado na área com "Reabrir"; prazo fixo já vencido
  (posterior ao recebimento) no Iniciar; busca "2184/2026"; voltar preserva filtros; navegação por
  teclado nos cartões. Os E2E existentes com textos alterados são atualizados no mesmo PR.

### Entrega

- PR em rascunho (`claude/fase-2-3-usabilidade`), CI verde, auditoria do Codex. Sem merge pelo
  Claude, sem mexer no Supabase hospedado (a migração aditiva vai para lá só depois da aprovação),
  sem iniciar a Fase 3.

### Segunda auditoria do Codex (commit 57a1bbe): correções antes do merge

- **Enter na busca de áreas:** no painel "Encaminhar para outra área", Enter no campo "Buscar
  área" só filtra e nunca envia o formulário. O envio é só pelo botão. Teste E2E: Enter com área
  marcada não envia nada (confirmado recarregando a página).
- **Vários retornos aguardados:** quando a área espera retorno de várias áreas no mesmo processo,
  o retorno mais próximo continua em destaque ("Aguardando X (e mais N áreas)"). O aviso de prazo
  considera **todos** os retornos pendentes e diz quantas áreas retornam depois do prazo do órgão
  ("1 de 2 áreas aguardadas tem retorno depois do prazo do órgão"). `pendencias` ganha
  `aguardando_total` e `aguardando_apos_prazo` no fim, com uma linha por processo, então os
  contadores continuam contando cada processo uma vez. Testes de banco, de unidade e E2E.

## Fase 2.3.2 · Testes de desempenho (recomendação do Codex, a planejar)

Antes de produção com muitas unidades: carga com volume simulado (fictício), por exemplo 30+
unidades, milhares de usuários e dezenas de milhares de processos. Medir:
- tempo de resposta do Início, do Controle, da Pesquisa e do encaminhamento;
- planos de consulta (`explain analyze`) de `pendencias`, `vw_controle` e da busca normalizada,
  incluindo a revisão de índices;
- comportamento com muitos usuários simultâneos.

As metas de desempenho saem dessa fase. As metas de tempo real estão na seção seguinte.

## Fases futuras registradas (pedido do Rafael, 20/12/2026; cada uma com plano e revisão próprios)

### Tempo real: a tela reage sem F5

Quando um processo é encaminhado, a tela de quem está na área destinatária (mesmo aberta há horas)
deve se atualizar sozinha: aviso de processo novo, Recebidos +1, contadores atualizados.

- **Tecnologia a avaliar:** Supabase Realtime, com **canais privados por área**, autorizados pelo
  mesmo perfil em uso e pelas mesmas regras de acesso.
- **Sem conteúdo nas notificações:** o evento só diz "algo mudou no processo X da área Y". A tela
  busca de novo o que mudou, pelas regras de sempre.
- **Eventos:**

| Evento | Atualização automática |
|---|---|
| Processo encaminhado | Aparece na caixa da área destinatária |
| Processo recebido | Atualiza o status para os demais integrantes |
| Processo assumido | Exibe o novo responsável |
| Processo devolvido | Atualiza a área solicitante |
| Despacho finalizado | Indica nova movimentação |
| Resposta registrada | Atualiza o status do processo |
| Retorno prorrogado | Atualiza o prazo |
| Processo concluído | Remove da caixa de pendências |

- **Metas (a validar em teste):**

| Operação | Meta |
|---|---|
| Confirmar encaminhamento | até 1,5 s |
| Aparecer na tela do destinatário conectado | até 2 s |
| Atualizar contadores | até 3 s |
| Atualizar responsável | até 2 s |
| Recuperar atualizações após reconexão | até 5 s |

- **Sem consulta periódica da página inteira.** Com 1.000 usuários, consultar a cada 5 s dá 720 mil
  consultas por hora, ou mais, porque uma página faz várias consultas. A estratégia é:
  - atualizar só os componentes afetados pelo evento;
  - fazer uma sincronização de segurança quando a conexão volta ou a pessoa retorna à aba.
- **Nunca apagar o que está sendo escrito:** uma atualização automática não pode apagar uma minuta
  ou um formulário em edição.
- Substitui o item "Notificações (sino interno)" adiado na Fase 2.3. E-mail continua sendo envio
  para fora e precisa de decisão própria.

### Ambientes de homologação e produção, e domínio próprio

- **Dois ambientes separados:**
  - homologação: projeto Supabase próprio, com dados fictícios, onde cada PR é testado;
  - produção: Supabase em plano pago, com backup diário e restauração testada.
  - As migrações passam primeiro pela homologação.
- **Domínio próprio** (por exemplo, liame.com.br), apontando para a hospedagem escolhida. O
  tempo real não depende da hospedagem: a conexão é entre o navegador e o Supabase, e a Netlify
  não impede isso. Trocar a Netlify por servidor próprio fica para quando houver motivo concreto
  (contrato, exigência do cliente ou custo).
- Contas e domínio são criados pelo Rafael.

### Console do Liame (ambiente do criador da ferramenta)

Área exclusiva da equipe do Liame, separada das entidades, para:
- criar entidades e unidades;
- desenhar o organograma: áreas e "ligada diretamente a";
- manter o catálogo fechado de **especialidades**, das quais a área recebe uma (novas
  especialidades são pedidas ao Liame);
- acompanhar implantação e uso.

Exige um papel novo (equipe Liame) acima das entidades, com acesso auditado. É mudança no modelo
de dados central e em RLS, então precisa de aprovação. Proposta: planejar junto com a fase de
Especialidades e organograma.

### Aprendizado entre entidades (decisão do Rafael: sim, com segurança)

Decisão de 20/12/2026: o aprendizado será compartilhado entre entidades. Isso muda a regra "dados
de uma entidade nunca são usados para outra". A regra só deixa de valer quando esta fase for
aprovada, e somente nestas condições, a detalhar no plano da fase de ML:
- autorização em contrato de cada entidade, revogável;
- só exemplos sem dados pessoais e de saúde: anonimização antes de sair da base da entidade, com
  revisão;
- base compartilhada separada das bases das entidades, com registro de origem e possibilidade de
  retirar exemplos;
- o que é compartilhado é o padrão de classificação (tipo de demanda → especialidade), nunca
  documentos, nomes ou números de processos;
- registro de cada uso, isolamento testado e avaliação de LGPD antes de ligar.

Até lá, vale a regra atual (isolamento total por entidade).

### Ordem proposta

2.3 (em revisão) → Especialidades + organograma + Console do Liame → 2.3.2 desempenho → ambientes
de homologação/produção → 2.4 caminho da resposta → tempo real → PDF → 3 IA → 4 Monitor e diretoria
→ 5 ML (com aprendizado entre entidades) → 6 E-mail. A ordem é decisão do Rafael.


## Fase 2.5 · Implantação: ambiente Liame e ambiente do cliente (PLANO para revisão, 20/12/2026)

Pedido do Rafael (20/12/2026). Roda **antes** da 2.4 (caminho da resposta), por decisão de ordem do
Rafael. Hoje só os dados de teste criam entidades, e a configuração de cada cliente depende de
quem tem acesso ao banco. Esta fase permite **implantar um cliente pela tela**:
- a equipe Liame monta a entidade e as unidades;
- a administração do cliente cuida do dia a dia da estrutura.

**É mudança no modelo de dados central e nas regras de acesso:** plano → revisão do Codex →
aprovação do Rafael → implementação em PRs separados (2.5a, 2.5b, 2.5c). Migrações novas e
aditivas; nenhuma migração incorporada é editada.

### Onde roda

- **Homologação = o Supabase e a Netlify de demonstração de hoje.** Produção fica na Caixa das
  Ideias (decisão do Rafael: não agora).
- Faixa fixa no topo: "Ambiente de homologação · dados fictícios". Ela aparece quando a variável
  pública `NEXT_PUBLIC_LIAME_AMBIENTE=homologacao` estiver definida; quem define na Netlify é o
  Rafael. Sem a variável, não há faixa.

### O que já existe (não muda)

A administração da entidade (`admin_entidade`) já:
- cria unidades, áreas e órgãos;
- marca a diretoria da unidade;
- desativa áreas e unidades (nada é apagado);
- redistribui processos;
- transfere lotação e liga ou desliga perfis.

Continuam valendo:
- a área não muda de unidade;
- a entidade de um registro nunca muda;
- o andamento guarda o "retrato" do caminho da área (`ator_rotulo`), então renomear não reescreve
  o histórico.

### Decisões pendentes do Rafael

| # | Decisão | Opções | Recomendação |
|---|---|---|---|
| D1 | Como criar usuários | (a) Convite por e-mail do Supabase Auth: **envia e-mail para fora**. (b) A administração define uma senha inicial, com troca obrigatória no primeiro acesso. (c) O Liame gera um link de convite de uso único, com validade, que a administração copia e manda pelo canal da entidade. | (c) na homologação: nada sai do Liame sozinho, e a pessoa escolhe a própria senha. |
| D2 | Chave de servidor para criar contas | Criar conta no Supabase Auth exige a chave secreta do projeto **no servidor**: variável da Netlify, só no servidor, criada pelo Rafael, nunca no repositório. A alternativa é uma Edge Function do Supabase com a chave lá dentro. | Variável de servidor na Netlify, usada só pela ação "criar usuário", que confere no banco se quem pede pode criar. |
| D3 | Quem configura no cliente | (a) Só a administração da entidade, como hoje. (b) Também um papel novo de "administração da unidade", que edita só a própria unidade. | (a) agora. (b) fica na Caixa das Ideias até um cliente pedir. |
| D4 | "Ver como" em produção | (a) Só na homologação. (b) Também em produção, com autorização da entidade (a administração liga e desliga). | (a) agora. Produção decide depois. |

### 2.5a · Estrutura: equipe Liame, especialidades, organograma, menu do usuário

**Equipe Liame (papel acima das entidades)**
- Tabela nova `equipe_liame` (usuário, ativo, desde). Fica separada de `perfil`, porque o perfil
  pertence a uma entidade e a equipe está acima delas.
- Ninguém se coloca na equipe pela tela. Entrar e sair é feito por SQL, pelo Rafael, guiado como
  as migrações. Isso evita que um erro de tela crie um superusuário.
- A equipe Liame **não lê processos nem documentos** dos clientes. Ela vê estrutura (entidades,
  unidades, áreas, perfis, especialidades) e contagens. A única exceção é o "ver como" (2.5c),
  com regras próprias.
- Tudo o que a equipe faz vai para `registro_liame`: só inclusão, sem editar nem apagar (como o
  andamento). Cada registro tem quem fez, o quê, em qual entidade e quando.

**Ambiente Liame** (`/liame`, com layout e menu próprios, só para a equipe)
- **Entidades:** lista e criação (sigla, nome). Ao criar, também se criam o primeiro usuário de
  administração da entidade (depende da 2.5b) e os órgãos externos iniciais.
- **Entidade › unidades e áreas:** as mesmas operações que a administração do cliente já tem,
  feitas pela equipe durante a implantação.
- **Especialidades:** catálogo **único do Liame**, igual para todas as entidades (nome,
  descrição, ativa). Só a equipe cria, edita e desativa.
- **Pedidos de especialidade:** a administração do cliente pede uma especialidade nova. A equipe
  aprova (cria no catálogo) ou recusa, com motivo.
- **Monitores:** o papel `monitor_liame` ("concedido só pela Liame") passa a ser dado por aqui.
- **Registro:** consulta ao `registro_liame`.
- A pessoa entra pelo mesmo login. Quem é da equipe vê "Ambiente Liame" no menu do usuário.

**Especialidade da área**
- A área ganha a coluna `especialidade_id`, que referencia o catálogo. Pode ser nula, com o
  rótulo "A definir", para não travar as áreas que já existem.
- Só aceita especialidade ativa. Desativar uma especialidade não mexe nas áreas que já a usam:
  elas continuam mostrando a especialidade, com o selo "desativada".
- Na tela de áreas: "Gerência de Planejamento · Financeiro".
- Serve de base para a classificação manual (exemplos rotulados para o ML, Fase 5). Isso não
  entra nesta fase.

**Organograma ("ligada diretamente a")**
- A área ganha a coluna `ligada_a_id`, que referencia outra área. Pode ser nula: é o topo da
  unidade ou da entidade.
- O banco garante:
  - mesma entidade;
  - se a área é de uma unidade, ela se liga a uma área da mesma unidade ou a uma área da
    entidade sem unidade (ex.: superintendência);
  - sem ciclos (uma área não pode ficar abaixo de si mesma);
  - não liga a área desativada.
- Desativar uma área que tem áreas ligadas a ela: a tela avisa e pede para religar antes.
- Tela **Organograma** (por unidade): árvore recuada e navegável por teclado (sigla, nome,
  especialidade, quantas pessoas). Um desenho gráfico fica para depois, na Caixa das Ideias.
- **Não muda tramitação nem visibilidade.** O organograma é informação. Quem vê qual processo
  continua igual.

**Administração do cliente**
- Na tela "Unidades e áreas":
  - editar o nome, a especialidade e o "ligada a" da área;
  - pedir especialidade nova;
  - ver o organograma.
- A sigla continua como está hoje. Mudar sigla fica de fora, para não confundir a busca e os
  usuários; o histórico já está protegido pelo retrato.

**Menu no nome do usuário** (canto superior direito)
- Um botão com o nome e o papel abre o menu:
  - **Minhas áreas:** os perfis da pessoa; escolher um troca a "Área em que estou" na tela atual,
    mantendo o endereço e trocando só `como`;
  - **Ambiente Liame** (só equipe);
  - **Ver como outro usuário** (só equipe e só onde for permitido; 2.5c);
  - **Sair**.
- Acessibilidade: botão com `aria-expanded`, Esc fecha, foco volta ao botão, navegação por setas.

### 2.5b · Usuários (depende de D1 e D2)

- A administração do cliente (e a equipe, durante a implantação) cria o usuário: nome, e-mail,
  área ou áreas e papel. Isso gera o perfil (vínculo) na mesma operação.
- Pela opção (c) recomendada:
  - o Liame gera um link de uso único com validade de 72 horas;
  - quem criou copia o link e manda pelo canal da entidade;
  - a pessoa define a própria senha.
  - O link nunca aparece em log, e só o hash dele fica no banco.
- Usuário que já existe em outra entidade: ganha só o perfil novo. O e-mail é único no Auth.
- Desligar usuário = desativar todos os perfis na entidade. A conta não é apagada; o histórico
  continua com o nome.

### 2.5c · Ver como outro usuário (homologação; D4)

É a parte mais sensível. Por isso fica num PR próprio, depois da 2.5a e da 2.5b.
- **Só leitura:** a equipe vê o Liame como a pessoa vê (Início, Controle, Pesquisa, processo),
  mas qualquer ação é recusada **no banco**, não só escondida na tela.
- **Sem conteúdo de documento:** `ler_documento` recusa enquanto o "ver como" estiver ativo.
  Aparecem só tramitação, prazos e responsáveis.
- **Sessão registrada:**
  - tabela `ver_como_sessao` (quem, como quem, motivo, início, fim), com até 30 minutos;
  - faixa fixa "Vendo como Fulano · só leitura · Encerrar";
  - cada abertura e encerramento vai para `registro_liame`.
- **Como funciona por dentro (para o Codex avaliar):** o login da pessoa **nunca** é assumido. O
  servidor manda o perfil-alvo num cabeçalho próprio, e as funções de leitura aceitam esse perfil
  somente se houver uma sessão ativa da equipe para ele. As funções que gravam continuam usando
  quem realmente está logado e recusam durante a sessão.
- Liga só onde D4 permitir. Na homologação, sim.

### Banco (resumo)

| Item | Tipo |
|---|---|
| `equipe_liame`, `especialidade`, `pedido_especialidade`, `registro_liame`, `ver_como_sessao` | Tabelas novas, com RLS |
| `area.especialidade_id`, `area.ligada_a_id` | Colunas novas, que podem ser nulas |
| `privado.e_equipe_liame()` | Ajudante de acesso |
| `public.criar_entidade`, `public.responder_pedido_especialidade` | Funções novas, com registro |
| Validação do organograma (mesma entidade e unidade, sem ciclos) | Gatilho novo |
| Políticas da equipe sobre a estrutura: ler tudo; criar e alterar estrutura | Políticas novas; **nenhuma política existente é afrouxada** |

### Testes

- **Banco:**
  - equipe cria entidade e unidade, e a administração do cliente **não** cria entidade;
  - a administração da entidade A não toca na B;
  - catálogo de especialidades: só a equipe grava, e o cliente só pede;
  - organograma: ciclo recusado, outra entidade recusada, outra unidade recusada, área
    desativada recusada;
  - a equipe não lê processo nem documento;
  - `registro_liame` não aceita alteração nem exclusão;
  - 2.5b: o link expira e só serve uma vez, e o usuário de outra entidade ganha só o perfil;
  - 2.5c: gravação recusada, documento recusado, sessão vencida sem acesso, registro criado.
- **Unidade:** árvore do organograma (montagem e ordem), textos do menu, validação do link.
- **E2E:**
  - a equipe monta uma entidade fictícia nova, do zero até o primeiro processo;
  - a administração cria uma área com especialidade e "ligada a" e a vê no organograma;
  - o menu troca a área em uso sem sair da tela;
  - a faixa de homologação aparece;
  - 2.5c: faixa "Vendo como" e ação recusada.
- **Dados de teste:** um usuário fictício da equipe (`implantacao@liame.test`) e especialidades
  de exemplo. Nada real.

### Fora desta fase (Caixa das Ideias)

- Produção.
- MFA e SSO.
- Organograma gráfico.
- Administração da unidade (D3b).
- Mudar sigla.
- Classificação de ofícios por especialidade (ML).
- Convite por e-mail (D1a), se não for escolhido agora.

### Entrega

Este plano vai em PR de rascunho só de documentação, para revisão do Codex. Depois da aprovação
do Rafael (com D1–D4 respondidas), vêm 2.5a, 2.5b e 2.5c, cada uma com PR em rascunho, CI verde e
auditoria. Nada vai ao Supabase hospedado sem aprovação; a migração de cada parte é guiada para o
Rafael rodar depois do merge.
