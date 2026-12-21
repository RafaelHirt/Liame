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

- montagem do organograma em estruturas grandes (sugestão do Codex na auditoria do PR #9): a
  hierarquia já é calculada uma vez por tela (`hierarquia()`, entregue no próprio PR #9); aqui,
  medir com volume real e decidir se o organograma precisa carregar sob demanda.
- carregamento sob demanda da estrutura (sugestão do Codex na 2ª auditoria do PR #9). Hoje as
  telas da estrutura buscam todas as páginas (`todasAsLinhas`), o que é correto mas fica caro com
  muitas áreas. Avaliar:
  - organograma por expansão (abrir um ramo busca só os filhos);
  - pesquisa de áreas feita no banco, não na lista já carregada;
  - carregar só as unidades necessárias para a tela;
  - medir com 1.200, 5.000 e 10.000 áreas, com vários usuários simultâneos.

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


## Fase 2.5 · Implantação: ambiente Liame e ambiente do cliente (PLANO v4, aprovado com ajustes pelo Codex em 20/12/2026)

Pedido do Rafael (20/12/2026). Hoje só os dados de teste criam entidades, e configurar um cliente
depende de acesso ao banco. Esta fase permite **implantar um cliente pela tela**:
- a equipe Liame monta a entidade e as unidades;
- a administração do cliente cuida do dia a dia da estrutura.

**É mudança no modelo de dados central e nas regras de acesso:** plano → revisão do Codex →
aprovação do Rafael → implementação em três PRs (2.5a, 2.5b, 2.5c). Migrações novas e aditivas;
nenhuma migração incorporada é editada.

**v2: o que mudou desde a v1.** A primeira auditoria do Codex (commit 74aadf2) pediu mudanças no
plano: 3 bloqueantes, 6 importantes e 3 sugestões. Tudo foi incorporado abaixo:

| Apontamento | Onde está |
|---|---|
| B1 · Separar a equipe Liame dos perfis dos clientes | "Equipe Liame: identidade separada e poderes delimitados" |
| B2 · Ciclo de vida do convite | 2.5b |
| B3 · "Ver como" realmente passivo | 2.5c: consulta de suporte própria, sem as telas operacionais |
| I1 · Login da equipe sem perfil de cliente | "Sessão administrativa própria" |
| I2 · Regras do organograma | "Organograma" |
| I3 · Trocar de área sem perder trabalho | "Menu no nome do usuário" |
| I4 · Registro administrativo completo | "Registro administrativo" |
| I5 · Proteção da chave do Supabase | "Chave de servidor" |
| I6 · O que cada etapa entrega | "Entregas por etapa" |
| S1 · Painel de implantação | 2.5a, com estados da entidade (D6) |
| S2 · Código permanente da especialidade | "Especialidades" |
| S3 · Paginação no Ambiente Liame | "Desempenho" |

**v3: o que mudou desde a v2.** A segunda auditoria do Codex (commit ffba270) pediu: 2 bloqueantes e
5 importantes, todos incorporados abaixo. As 2 sugestões foram para a Caixa das Ideias.

| Apontamento | Onde está |
|---|---|
| B1 · A suspensão precisa alcançar todas as regras de acesso | "Estados da entidade": regra central `privado.perfil_vigente`, matriz por operação e teste de catálogo |
| B2 · O convite precisa garantir a identidade do destinatário | 2.5b: "Identidade do destinatário" |
| I1 · Recuperação do segundo fator | "Segundo fator e recuperação" |
| I2 · Último administrador | "Último administrador da entidade" |
| I3 · Convites pendentes na retirada de acesso | 2.5b: "Retirada de acesso e convites pendentes" |
| I4 · Sessão de suporte presa ao contexto autorizado | 2.5c: "Sessão" |
| I5 · Preservar a regra de recebimento do SEI | "Regra de recebimento (não muda)" e "Menu no nome do usuário" |
| S1 · Linha do tempo dos estados; S2 · separar funções da equipe | Caixa das Ideias |

**v4: ajustes finais.** A terceira auditoria do Codex (commit f32d608) deu APROVAR COM AJUSTES:
- a 2.5a pode começar;
- os dois importantes valem antes da 2.5b;
- as duas sugestões entram nos testes.

| Apontamento | Onde está |
|---|---|
| I1 · Regra única de concessão de perfis | "Quem concede cada perfil" |
| I2 · Validade, revogação e revalidação da confirmação do administrador | 2.5b: "Confirmação do administrador" |
| S1 · Catálogo como complemento dos testes funcionais | "Estados da entidade" |
| S2 · Concorrência nas operações administrativas | "Testes" |

### Decisões do Rafael

| # | Decisão | Recomendação (Claude e Codex) | Situação |
|---|---|---|---|
| D1 | Como criar usuários | Link de convite individual, de uso único, válido por 72 horas, que a administração manda pelo canal da entidade. Na homologação, só identidades fictícias. Antes de clientes reais, comprovação independente do e-mail (2.5b). | ✅ **Aprovada pelo Rafael (20/12/2026)**, com os ajustes da 2ª auditoria |
| D2 | Chave de servidor do Supabase | Variável secreta da Netlify, só no servidor, com os controles da seção "Chave de servidor". | ✅ **Aprovada** |
| D3 | Quem configura no cliente | Só a administração da entidade. Administração por unidade fica na Caixa das Ideias. | ✅ **Aprovada** |
| D4 | "Ver como" | Só na homologação, bloqueado fora dela no servidor e no banco. | ✅ **Aprovada** |
| D5 | Segundo fator (MFA) da equipe Liame | **Obrigatório desde a 2.5a**, mesmo na homologação: e-mail e senha → código de 6 dígitos do aplicativo autenticador (Google ou Microsoft Authenticator) → Ambiente Liame. Usa o TOTP do Supabase Auth, sem custo, com recuperação segura (seção própria). | ✅ **Aprovada** |
| D6 | Estados da entidade | `implantacao` → `ativa` ⇄ `suspensa`, com a regra central e a matriz da seção "Estados da entidade". | ✅ **Aprovada**, com os ajustes da 2ª auditoria |
| D7 | Autenticação de quem não é da equipe | **Equipe Liame:** autenticador obrigatório (D5). **Usuários das entidades:** login do dia a dia com e-mail e senha, sem segundo fator obrigatório. A autenticação adicional para **assinar documentos** fica para a futura fase de assinatura eletrônica. | ✅ **Decisão do Rafael (20/12/2026, auditoria do PR #9)** |

### Onde roda

- **Homologação = o Supabase e a Netlify de demonstração de hoje.** Produção fica na Caixa das
  Ideias (decisão do Rafael).
- Faixa fixa "Ambiente de homologação · dados fictícios", ligada pela variável pública
  `NEXT_PUBLIC_LIAME_AMBIENTE=homologacao`, que o Rafael define na Netlify.
- O que é **bloqueio**, como o "ver como", nunca depende de variável pública. O servidor lê
  `LIAME_AMBIENTE`, sem `NEXT_PUBLIC_`. O banco lê `plataforma_config`, que só muda por SQL,
  pelo Rafael.

### O que já existe (não muda)

A administração da entidade (`admin_entidade`) já:
- cria unidades, áreas e órgãos;
- marca a diretoria;
- desativa (nada é apagado);
- redistribui processos;
- transfere lotação e liga ou desliga perfis.

Continuam valendo:
- a área não muda de unidade;
- a entidade de um registro nunca muda;
- o andamento guarda o retrato do caminho da área (`ator_rotulo`).

### Equipe Liame: identidade separada e poderes delimitados (B1)

- **Identidade separada.** Uma conta da equipe (`equipe_liame`) **nunca** tem perfil ativo em
  entidade, e uma conta com perfil ativo nunca entra na equipe. O banco garante isso dos dois
  lados, com gatilhos em `perfil` (incluir ou ativar) e em `equipe_liame` (incluir ou ativar).
  - Para viver a experiência do cliente na homologação, a equipe usa contas fictícias de cliente,
    separadas, ou o "ver como" (2.5c).
  - A monitora Liame (`monitor_liame`) é um perfil **operacional** dentro da entidade (vê as
    unidades que acompanha). Por isso usa uma conta de cliente, nunca a conta administrativa.
- **Entrar e sair da equipe só por SQL, pelo Rafael.** Não há tela que conceda o papel de equipe,
  e o Rafael é guiado como nas migrações.
- **Desativação imediata.** `privado.e_equipe_liame()` confere a cada requisição se a conta está
  ativa **e** se a sessão passou pelo segundo fator (`aal2`, D5). Desativar um integrante corta o
  acesso administrativo na próxima requisição e encerra as sessões de "ver como" dele.
- **O que a equipe pode e não pode:**

| Ação | Equipe Liame |
|---|---|
| Criar entidade; mudar o estado dela (D6) | ✅ com justificativa |
| Criar e editar unidades, áreas, diretoria, organograma de qualquer entidade | ✅ |
| Manter o catálogo de especialidades; responder pedidos | ✅ |
| Convidar o **administrador** da entidade (2.5b) | ✅ com justificativa |
| Conceder ou retirar `monitor_liame` | ✅ com justificativa, só para contas de cliente |
| Conceder `area` ou `diretor` | ❌ (é da administração do cliente) |
| Conceder papel de equipe; conceder algo a si mesma | ❌ (o banco recusa) |
| Ler processos, documentos, minutas, anotações, assunto ou objeto | ❌ |
| "Ver como" | só a consulta de suporte da 2.5c |

- **Quem concede cada perfil (regra única, I1 v4).** Vale para a 2.5a, a 2.5b, a substituição e o
  procedimento emergencial. Nenhuma outra seção abre exceção.

| Perfil concedido | Quem solicita | Quem autoriza |
|---|---|---|
| `area` | Administração do cliente | Administração do cliente |
| `diretor` | Administração do cliente | Administração do cliente |
| `admin_entidade` | Administração do cliente (ex.: sucessor) **ou** equipe Liame | **Equipe Liame**, que confirma depois do aceite (2.5b) |
| `monitor_liame` | Equipe Liame | Equipe Liame |
| Equipe Liame | Rafael | Rafael, por procedimento administrativo (SQL guiado) |

  - O administrador convidado **fica sem nenhum privilégio** até a confirmação da equipe: o perfil
    só é criado ativo na confirmação.
  - Na 2.5a ainda não há convites: a entidade nova termina a 2.5a com "administrador pendente"
    no painel. A partir da 2.5b, administrador só por convite com confirmação.
- **Sem autoconcessão.** Ninguém concede perfil ou privilégio à própria conta. Valem a separação
  de identidades e a conferência `usuário convidado ≠ quem convida`, também para a administração
  do cliente.
- **Justificativa obrigatória** (texto de 10 a 500 caracteres) nas concessões privilegiadas:
  administrador, monitor, mudança de estado da entidade e abertura de "ver como". Ela fica no
  registro administrativo.

### Sessão administrativa própria (I1)

- Hoje, quem entra sem perfil ativo volta ao login (`sessao.ts`). Fica assim para o app do
  cliente, e o `/liame` ganha uma sessão própria (`obterSessaoLiame`), autorizada só pela equipe.
- Depois do login:
  - quem é da equipe vai para `/liame`, passando antes pela tela do segundo fator se ainda não
    passou;
  - quem tem perfil vai para o Início;
  - quem não tem nenhum dos dois vê "sem acesso".
- E2E: uma pessoa da equipe sem nenhum vínculo com cliente entra e usa o `/liame`; uma conta de
  cliente que tenta abrir `/liame` é recusada.

### Segundo fator e recuperação (D5, I1)

- **Dois fatores cadastrados por conta da equipe:** o autenticador principal (celular) e um de
  contingência (outro aparelho ou gerenciador de senhas com TOTP). O Supabase Auth aceita mais de
  um fator TOTP por conta. Sem os dois cadastrados, o `/liame` só mostra a tela de cadastro do
  segundo fator.
- **Perdeu um fator:** entra com o outro e cadastra um novo. O fator perdido é removido, e a troca
  fica no registro administrativo.
- **Perdeu os dois (recuperação de identidade):** procedimento documentado no README.
  - Quem tem acesso ao painel do Supabase, que tem o próprio segundo fator, confirma a identidade
    da pessoa por um canal combinado previamente, nunca só pelo chat ou pelo e-mail que pediu a
    recuperação.
  - Depois, remove os fatores da conta e **encerra todas as sessões dela** (as anteriores deixam
    de valer).
  - A pessoa cadastra os dois fatores de novo no próximo acesso.
  - Tudo vai para o registro administrativo, com justificativa.
  - O nível de segurança é o mesmo do acesso normal: ninguém recupera a própria conta sozinho
    pela tela.
- **Última conta da equipe:** o banco recusa desativar a última conta ativa da equipe. O Rafael
  hoje é o único integrante, e a recuperação dele é pelo painel do Supabase. A recomendação é ter
  uma segunda conta da equipe assim que houver outra pessoa de confiança.

### Último administrador da entidade (I2)

- O banco recusa desativar (ou desligar) o **último perfil `admin_entidade` ativo** de uma
  entidade `ativa`. A mensagem orienta: "Nomeie outro administrador antes de sair."
- **Substituição auditada:** a administração **solicita** o substituto (emite o convite de
  administrador). A equipe Liame confirma depois do aceite (regra única acima), e só então a
  anterior pode ser desligada. A transferência fica no registro
  administrativo.
- **Procedimento emergencial** (ex.: a única pessoa administradora saiu ou a conta foi
  comprometida): a equipe Liame desativa o último administrador **com justificativa** e convida o
  substituto. Enquanto isso, a entidade aparece no painel como "sem administrador".
- O painel de implantação alerta quando a entidade tem só um administrador. A recomendação
  comercial é ter pelo menos dois.

### Estados da entidade (D6, S1)

| Estado | Quem acessa | Observações |
|---|---|---|
| `implantacao` | Equipe Liame (estrutura); administração da entidade (estrutura e usuários) | Perfis `area` e `diretor` podem ser criados, mas **não entram** no app operacional até a ativação. Sem processos. |
| `ativa` | Todos, conforme as regras de hoje | Estado das entidades que já existem (a migração marca HMTJ e FAUR como `ativa`). |
| `suspensa` | Nenhum usuário da entidade entra. A equipe vê só a estrutura. | Os dados ficam preservados, e nada é apagado. Voltar a `ativa` exige justificativa. |

- **Regra central (B1).** Hoje a autorização passa por vários ajudantes independentes, todos
  lendo `perfil.ativo` diretamente. Conferido no código: `tem_papel`, `entidades_do_usuario`,
  `entidades_acesso_pleno`, `perfis_monitor_ativos`, `unidades_monitoradas`, `perfil_em_uso`,
  `perfil_atuante`, `perfil_ve_processo`, `pode_ver_processo` e `pode_comandar`. A 2.5a cria uma
  regra única, `privado.perfil_vigente(perfil, operacao)`, que confere:
  - se o perfil está ativo;
  - se a entidade dele permite aquela operação no estado em que está (matriz abaixo).
  Todos esses ajudantes são recriados, numa migração nova, para usar **só** essa regra. Nenhum
  continua lendo `perfil.ativo` por conta própria.
- **Efeito imediato.** O banco confere a cada consulta, então suspender vale na próxima requisição
  de quem já está logado, sem esperar o login expirar.
- **Matriz por operação:**

| Operação | Implantação | Ativa | Suspensa |
|---|---|---|---|
| Equipe Liame consultar estrutura | ✅ | ✅ | ✅ |
| Administração configurar estrutura | ✅ | ✅ | ❌ |
| Administração convidar usuários | ✅ | ✅ | ❌ |
| Usuário operacional entrar e trabalhar (Início, Controle, Pesquisa, contadores) | ❌ | ✅ | ❌ |
| Iniciar (autuar) processo | ❌ | ✅ | ❌ |
| Ler documentos | ❌ | conforme o perfil | ❌ |
| Tramitar, despachar, responder, atribuir, assumir | ❌ | conforme o perfil | ❌ |
| Monitor acompanhar unidades | ❌ | conforme o perfil | ❌ |
| Aceitar convite (novo vínculo) | ✅ (o vínculo fica valendo só na ativação, exceto o administrador, que já configura) | ✅ | ❌ |

- Uma pessoa com perfis em **duas entidades** continua trabalhando normalmente na entidade ativa
  quando a outra é suspensa.
- **Os testes funcionais são o critério de aprovação** (S1 v4): cada operação da matriz em cada
  estado, inclusive a suspensão durante uma sessão ativa.
- **Teste de catálogo, como proteção complementar:** um teste de banco percorre as funções dos
  esquemas `public` e `privado` e as políticas RLS (`pg_proc`, `pg_policies`). Ele falha se alguma
  ler `perfil.ativo` sem passar por `privado.perfil_vigente`, salvo as exceções listadas no próprio
  teste, com o motivo (funções que só recebem perfil já validado). Serve para pegar regressões, não
  substitui os testes funcionais.
- **Testes de cada estado:**
  - sessão já autenticada antes da suspensão;
  - usuário com duas entidades;
  - monitor;
  - contadores do Início;
  - todas as leituras (Controle, Pesquisa, processo, documento, retornos, marcadores, modelos);
  - todas as escritas (autuar, tramitar, despachar, responder, atribuir, assumir, concluir,
    reabrir, anotar, marcar, relacionar).
- **Painel de implantação** (S1) na tela da entidade, no `/liame`, calculado dos dados: cadastro,
  unidades, áreas, diretorias, especialidades, organograma, administrador ativado e monitores.
  Mostra o percentual e o que falta. **Ativar exige os itens obrigatórios** (unidade com
  diretoria, áreas com especialidade, administrador ativado).

### Ambiente Liame (`/liame`, layout e menu próprios)

- **Entidades:** lista paginada, com busca e filtro por estado; criação com sigla, nome e órgãos
  externos iniciais. Nasce em `implantacao`.
- **Entidade › painel de implantação, unidades, áreas, organograma consolidado.**
- **Especialidades:** o catálogo, e os pedidos dos clientes (aprovar cria no catálogo; recusar
  pede motivo).
- **Monitores:** conceder e retirar `monitor_liame`.
- **Registro administrativo:** consulta filtrada e paginada.
- **Suporte** (2.5c).

### Especialidades (S2)

- Catálogo **único do Liame**: `codigo` permanente (ex.: FIN, ASS, PLA, JUR, ENG, RH; 2 a 6
  letras maiúsculas, único, imutável), nome, descrição e ativa. O nome pode mudar; o código nunca
  muda. É o código que o ML e os indicadores vão usar.
- A área ganha `especialidade_id`, que pode ser nula ("A definir", para não travar as áreas que
  já existem). Só aceita especialidade ativa. Desativar não mexe nas áreas que já a usam: elas
  mostram o selo "desativada".
- Pedido de especialidade nova: a administração do cliente pede, com nome e motivo, e a equipe
  responde. Fica paginado.

### Organograma (I2)

- A área ganha `ligada_a_id`, que pode ser nula: é o topo. Regras **no banco**:
  - mesma entidade;
  - área **corporativa** (sem unidade) só se liga a outra área corporativa;
  - área de **unidade** se liga a uma área da própria unidade ou a uma área corporativa;
  - sem ciclos, **também com edições ao mesmo tempo**: o gatilho pega uma trava da entidade
    (`pg_advisory_xact_lock`) antes de percorrer a cadeia, então duas edições da mesma entidade
    nunca validam em paralelo;
  - não liga a área desativada, e **não desativa área com subordinadas ativas** (o banco recusa
    e a tela pede para religar antes);
  - toda mudança de subordinação vai para o registro administrativo (antes → depois).
- Exemplo de forma esperada (convenção, não obrigação):

```
HMTJ
├── Diretoria Executiva            (corporativa)
│   ├── Superintendência Financeira
│   └── Superintendência Assistencial
├── HEAL
│   └── Diretoria Geral
│       ├── GEMOD · GEFIN · GEPES
└── HCRI
    └── Diretoria Geral
        ├── GEMOD · GEFIN
```

- Telas: organograma **da unidade** e **consolidado da entidade**, como árvore recuada,
  navegável por teclado, com sigla, nome, especialidade e quantidade de pessoas. Em organograma
  grande, carrega por unidade e expande sob demanda.
- **Não dá acesso a processos.** O organograma é informação; quem vê qual processo continua igual.

### Administração do cliente

- Em "Unidades e áreas":
  - editar o nome, a especialidade e o "ligada a" da área;
  - pedir especialidade nova;
  - ver o organograma.
- A sigla não muda (fica de fora). Toda alteração vai para o registro administrativo da própria
  entidade.

### Regra de recebimento (não muda; I5)

O recebimento continua seguindo a abertura **intencional** do processo por um perfil operacional
autorizado, **qualquer que seja a tela de origem**, como hoje:

| Situação | Registra recebimento? |
|---|---|
| Abrir pelo Controle | ✅ |
| Abrir pelo Início | ✅ |
| Abrir pela Pesquisa com perfil operacional autorizado | ✅ |
| Abrir por link direto com perfil operacional autorizado | ✅ |
| Trocar de área pelo menu | ❌ |
| Passar o mouse sobre o processo | ❌ |
| Consulta administrativa sem área (admin ou diretor sem área) | ❌ |
| Consulta de suporte (2.5c) | ❌ |

Testes E2E cobrem cada linha. As que já existem (Controle, passar o mouse) continuam.

### Menu no nome do usuário (I3)

- Um botão com o nome e o papel abre o menu: **Minhas áreas** (perfis), **Ambiente Liame** (não
  aparece para cliente, porque as identidades são separadas), **Sair**. Acessibilidade:
  `aria-expanded`, Esc fecha, foco volta, setas navegam.
- **Trocar de área com segurança:**
  - **Edição em andamento:** formulários com texto digitado (despacho, resposta, anotação,
    encaminhar) se registram como "em edição". Trocar de área pede confirmação: "Há texto não
    salvo neste formulário. Trocar de área descarta o texto."
  - **Destino:** nas telas de lista (Início, Controle, Pesquisa, Retornos, Acompanhamento,
    Marcadores, Modelos), vai para a mesma tela **só com `como`**. Filtros, marcador, página e
    `volta` da área anterior são descartados.
  - Na tela de um processo, a troca **não abre o processo na área nova**, porque isso registraria
    um recebimento sem abertura intencional. Ela leva ao Controle da área nova.
    - Se o processo estiver aberto lá, aparece o aviso "Você trocou para HMTJ/DIREX. Abrir
      LIA-2026.000412 nesta área?" com um link. Clicar é abertura intencional e registra o
      recebimento, pela regra acima.
    - Se a área nova não tiver acesso ao processo, o aviso é "Este processo não está disponível
      na área escolhida".
  - **Nada passa de um perfil para outro:** os formulários são montados de novo por perfil (chave
    = id do perfil), então minutas e campos nunca são reaproveitados.

### Registro administrativo (I4)

- Tabela `registro_administrativo`, só inclusão (gatilhos recusam alterar, apagar e truncar), com:
  - id do evento;
  - autor real (usuário) e tipo do autor: equipe, administração da entidade ou sistema;
  - entidade afetada;
  - operação;
  - tabela e id do registro afetado;
  - **antes** e **depois**, só com uma lista de campos permitidos (ids, siglas, nomes de área,
    papel, situação); e-mail aparece mascarado (`j***@dominio`);
  - data e hora;
  - justificativa;
  - resultado (sucesso ou recusa).
- Cobre a equipe **e** as alterações administrativas do cliente: gatilhos em unidade, área,
  perfil, órgão, monitor, especialidade e estado da entidade; funções de convite e de "ver como".
- **Recusas de permissão:** as funções privilegiadas conferem a permissão antes de agir. Na
  recusa, gravam o evento como `recusa` e devolvem um erro sem desfazer esse registro (a recusa é
  resultado, não exceção). Erros de validação de dados não são registrados.
- **Acesso:**
  - a equipe vê tudo;
  - a administração da entidade vê os eventos da própria entidade, inclusive as sessões de "ver
    como" feitas nela;
  - ninguém mais vê.
- **Retenção:** proposta de 5 anos, a confirmar juridicamente; fica na Caixa das Ideias para a
  fase de produção.
- **Nunca registrar** senhas, tokens, links de convite ou chaves.

### Chave de servidor (I5, D2)

- Nome `SUPABASE_SECRET_KEY`, **sem** `NEXT_PUBLIC_`. Fica num módulo único,
  `src/lib/supabase/admin.ts`, com `import "server-only"`.
- Um único uso: **criar a conta no Auth ao aceitar um convite** (2.5b), e só depois de o banco
  validar o convite. Emitir convite, revogar e o resto do Liame continuam com a identidade do
  usuário e com RLS.
- Na Netlify, o Rafael define a variável **só para o contexto de produção do site de
  homologação**: sem deploy previews e sem branch deploys. Nos previews, aceitar convite mostra
  "indisponível neste ambiente". Cada ambiente tem a sua chave, e a produção futura terá outra.
- **Rotação:** criar uma chave nova no Supabase, trocar na Netlify, publicar e revogar a antiga.
  O passo a passo fica no README.
- Erros do Auth viram mensagem genérica, sem a chave e sem detalhes internos em log ou na tela.

### 2.5b · Usuários e convites (B2, D1)

**Modelo**
- `convite`:
  - `id`, `entidade_id`, `email` (normalizado em minúsculas), `nome`;
  - `motivo` da revogação ou recusa;
  - `token_hash` (SHA-256; o link tem 256 bits aleatórios e **não é guardado**);
  - `expira_em` (72 horas);
  - `situacao`: pendente, aceito, aguardando confirmação (só administrador), revogado ou
    substituído. "Expirado" é calculado
    (`pendente` e `expira_em < agora`), sem rotina em segundo plano;
  - `criado_por`, `justificativa`, `aceito_por`, `aceito_em`, `revogado_por`, `revogado_em`,
    `substituido_por`.
- `convite_vinculo`: os perfis que o aceite cria (papel, unidade, área). Um convite pode trazer
  várias áreas.
- Só um convite **pendente** por entidade e e-mail (índice único parcial). **Reemitir** marca o
  anterior como substituído e cria o novo na mesma transação.

**Fluxo**
1. **Emitir** (`public.emitir_convite`):
   - quem pode: conforme "Quem concede cada perfil". A administração emite `area`, `diretor` e
     `admin_entidade` (este último como solicitação, que a equipe confirma). A equipe emite
     `admin_entidade` e `monitor_liame`, com justificativa;
   - devolve o link **uma vez**;
   - não cria conta no Auth;
   - a resposta nunca diz se o e-mail já existe no Liame ou em outra entidade.
2. **Abrir o link** (`/convite#<token>`): a consulta mostra só o nome da entidade e o e-mail
   mascarado. Link inválido, vencido, revogado ou substituído dá a mesma mensagem: "Convite
   inválido ou vencido. Peça um novo à administração."
3. **Aceitar:**
   - **Conta nova:** a pessoa define a senha. O servidor cria a conta no Auth para aquele e-mail.
     - Na homologação, que só aceita e-mails fictícios, a conta nasce com e-mail confirmado.
     - Fora dela, só depois do código enviado ao e-mail (seção "Identidade do destinatário").
     - Se a conta já existir, segue o caminho de conta existente.
   - **Conta existente:** a pessoa entra com a própria senha, que **é preservada**, assim como os
     outros vínculos.
   - Depois, já autenticada, `public.aceitar_convite(token)`:
     - trava o convite (`for update`);
     - confere se está pendente, se não venceu, se o e-mail da conta é o do convite e se a conta
       não é da equipe;
     - faz a revalidação completa (seção "Identidade do destinatário");
     - cria os perfis do convite;
     - marca como aceito.
     Tudo numa transação só.
   - **O vínculo só fica ativo depois do aceite.**
4. **Revogar:** a administração revoga um pendente.
5. **Desligar:** desativa os perfis **só da entidade administrada**. A conta continua, e o
   histórico segue com o nome.

**Identidade do destinatário (B2)**
- **Na homologação** (como vai ser construído agora):
  - só identidades fictícias: o banco recusa convite para e-mail fora de domínios de teste
    configurados em `plataforma_config` (ex.: `*.liame.test`), enquanto `ambiente = homologacao`;
  - validade máxima de 72 horas;
  - revogação e reemissão;
  - papéis restritos aos da tabela "Quem concede cada perfil". Nenhum outro (nunca equipe Liame).
- **Antes de clientes reais** (portão obrigatório; sem ele a produção não abre):
  - **comprovação independente do e-mail:** ter o link não basta. No aceite, a pessoa confirma
    um código enviado ao e-mail do convite, pelo Auth do Supabase.
    - Isso **envia e-mail para fora**, então volta ao Rafael como decisão própria na fase de
      produção (provedor de envio, remetente, texto).
    - O fluxo já nasce com esse passo, desligado por `plataforma_config` só na homologação.
  - **Confirmação reforçada para administradores:** depois do aceite, o convite de
    `admin_entidade` fica "aguardando confirmação da equipe". A equipe confirma, com
    justificativa, depois de validar a pessoa por um canal combinado com a entidade. Vale desde a
    homologação, para ser testado. Regras na seção "Confirmação do administrador".

**Confirmação do administrador (I2 v4)**
- **Sem privilégio na espera:** o perfil `admin_entidade` só é **criado** na confirmação. Durante a
  espera não existe perfil administrativo, nem inativo.
- **Validade própria:** 7 dias depois do aceite. Passado o prazo sem confirmação, vence (calculado,
  como o convite) e exige convite novo.
- **Revogável na espera:** pela administração que solicitou ou pela equipe, com motivo. O
  desligamento da pessoa na entidade também revoga.
- **Revalidação na confirmação:**
  - a entidade permite (matriz);
  - a conta que aceitou continua existindo, não é da equipe e o e-mail continua o do convite;
  - quem solicitou continua com permissão e a pessoa não foi desligada depois do aceite;
  - quem confirma é da equipe, ativo, com segundo fator, e **não é a mesma conta convidada**.
- **Uma vez só:** a confirmação trava o convite (`for update`) e só passa de "aguardando
  confirmação" para "aceito". Uma segunda confirmação recebe "já confirmado", e confirmar ao
  mesmo tempo que um desligamento dá um único resultado.
- **Registro:** quem confirmou, quando e com qual justificativa (ou quem revogou e por quê).
- **Revalidação no aceite:**
  - a entidade está em estado que permite aceite (matriz);
  - quem emitiu ainda pode conceder aquele papel (continua ativo e com a mesma autorização);
  - cada área e unidade do convite continua ativa e na mesma entidade.
  Se algo falhou, o convite é recusado com motivo registrado, e a pessoa vê a mensagem genérica.
- **O link nunca vai para log, análise ou relatório de erro:**
  - o token vai no **fragmento** do endereço (`/convite#<token>`), que o navegador não manda ao
    servidor, então não aparece em logs de acesso da Netlify;
  - a página lê o token no navegador e o envia no corpo de uma requisição POST;
  - a página usa `Referrer-Policy: no-referrer`;
  - o Liame não tem ferramenta de análise; se um dia tiver, essa página fica de fora;
  - erros nunca incluem o token nem o e-mail completo.

**Retirada de acesso e convites pendentes (I3)**
- Desligar uma pessoa na entidade **revoga os convites pendentes** dela na mesma entidade, com
  motivo "desligamento".
- Desativar uma área ou unidade revoga os convites pendentes que só levavam a ela. Se o convite
  tiver outras áreas, ele continua, e o aceite cria só os vínculos que ainda valem e avisa quais
  não foram criados.
- Uma concessão retirada **nunca volta** por convite antigo: o aceite revalida tudo (acima) e
  recusa convite emitido antes de um desligamento da mesma pessoa na mesma entidade.
- Revogação e recusa sempre com motivo: desligamento, área desativada, emissor sem permissão,
  entidade suspensa, vencido, substituído ou manual.

**Falhas e concorrência**
- **Falha parcial (conta criada, aceite falhou):** a conta existe sem perfil, ou seja, sem
  acesso. Repetir o mesmo link segue o caminho de conta existente e conclui. Nada duplica: o Auth
  tem e-mail único, e o aceite é atômico e só passa uma vez.
- **Aceite ao mesmo tempo em duas sessões:** a trava faz só uma concluir. A outra recebe
  "convite já utilizado".
- **Isolamento:** a administração da entidade A nunca vê vínculos da pessoa em outras entidades.
  As listas de usuários filtram pelos perfis da própria entidade.
- **Registro:** emissão, reemissão, aceite, revogação e tentativas recusadas, sem o link.

**Múltiplas lotações (registrada na 3ª auditoria do PR #9; proposta do Codex)**

Uma pessoa pode ter várias lotações (perfis em áreas diferentes), por exemplo HMTJ/DIREX, HMTJ/HEMU/DIR
e HMTJ/HEAL/GEMOD. O modelo de perfis e a troca de área já existem (2.2 e 2.5a); falta a apresentação:
- "Minhas áreas" passa a se chamar **"Minhas lotações"**, agrupadas por unidade (corporativa primeiro);
- a lotação em uso fica **sempre visível no cabeçalho**, em todas as telas;
- **lotação padrão ao entrar** (a última usada ou uma escolhida pela pessoa);
- a lotação escolhida é **preservada durante toda a navegação**, inclusive pelos links do menu lateral;
- testes: troca de lotação com edição em andamento (já confirmada hoje), pessoa com lotações em duas
  entidades (isolamento mantido) e retorno à lotação padrão no próximo acesso.

### 2.5c · Ver como (B3, D4)

**Mudança da v1:** a equipe **não navega pelas telas operacionais**, como Início, Controle e
processo. Essas telas registram recebimento ao abrir e carregam anotações, marcadores, modelos e
minutas. O "ver como" passa a ser uma **consulta de suporte própria**, em `/liame/suporte`,
alimentada por funções que devolvem só os campos permitidos.

| Informação ou operação | Ver como |
|---|---|
| Controle da área (lista), contadores, NUP, tipo, órgão, prazos, áreas atuais, responsáveis, situação da tramitação, sequência do andamento (ação, área, data) | ✅ |
| Texto de documentos, minutas, anotações, conteúdo de despachos, **assunto e objeto** | ❌ (não são devolvidos) |
| Registrar recebimento ou ciência; atribuir ou assumir; encaminhar; alterar cadastro; exportar | ❌ (as funções de suporte não gravam nada além do próprio registro) |

- **Sessão** (`ver_como_sessao`), presa ao contexto autorizado:
  - quem abriu (a pessoa da equipe) e a **sessão de login** dela (`session_id` do token);
  - entidade, perfil consultado e a **lotação autorizada** (área, unidade e papel no momento da
    abertura);
  - justificativa: **cada sessão nova pede uma justificativa nova**, sem reaproveitar a anterior;
  - início, `expira_em` = início + 30 minutos, **sem renovação**;
  - encerramento e motivo: manual, expirou, logout, equipe desativada, perfil desativado,
    lotação ou papel alterados, ou entidade suspensa.
  - Um gatilho em `perfil` encerra as sessões abertas daquele perfil quando a área, a unidade, o
    papel ou a situação mudam (ex.: transferência de gerência). O logout da equipe encerra as
    sessões dela, e uma sessão de login diferente da que abriu não usa a consulta.
- **Toda função de suporte valida a sessão no banco a cada chamada:**
  - quem chama é quem abriu, na mesma sessão de login, ativo e com segundo fator;
  - o perfil consultado continua na lotação autorizada;
  - o perfil consultado está ativo;
  - a entidade não está suspensa;
  - a sessão está dentro do prazo;
  - `plataforma_config.ver_como_habilitado` está ligado.
  Se alguma falhar, a sessão é encerrada com o motivo.
- **Registro:** início, justificativa, **cada consulta** (`ver_como_consulta`: sessão, função,
  processo, quando) e encerramento. A administração da entidade vê essas sessões no registro.
- **Fora da homologação:** desligado no servidor (`LIAME_AMBIENTE`) e no banco
  (`plataforma_config`, só por SQL).
- Faixa fixa: "Vendo como Fulano · só leitura · encerra em 23 min · Encerrar".

### v5 · Implantação guiada (protótipo do Rafael, 21/12/2026; aguarda revisão do Codex)

O Rafael montou e testou um **protótipo interativo**, com dados fictícios, de como quer implantar
um cliente. O protótipo **não é código do Liame** e não vai para o repositório: serve só para fixar
o comportamento. Esta seção descreve o que ele aprovou e o que isso muda no plano.

**É mudança no modelo de dados central e na regra de visibilidade.** Por isso o caminho é: revisão
do Codex → aprovação do Rafael → implementação. Migrações novas e aditivas. A 2.5a, já incorporada
(PR #9), não é editada.

**O que muda em relação à v4:**

| v4 | v5 |
|---|---|
| "O organograma não dá acesso a processos" (seção Organograma) | **Passa a dar.** A posição da caixa no organograma define o que ela vê (regra V abaixo). |
| Organograma gráfico na Caixa das Ideias | Entra: montagem visual, arrastando caixas. |
| Convite emitido um a um | Pessoas pré-cadastradas ("A convidar") e convites emitidos **em lote**, na etapa final. |
| Sem cargos | Cadastro de cargos (catálogo padrão do Liame mais os da entidade). |
| Especialidade só descreve a área | A especialidade vira **tema**: define a caixa que recebe o ofício em cada unidade. |
| 2.5b única | 2.5b1 (estrutura guiada) e 2.5b2 (pessoas e liberação de acesso). A 2.5c ("ver como") não muda. |

Nome na tela × nome no banco: **caixa** = `area`; **tema** = `especialidade`; **olhinho** = visão
extra de uma caixa sobre outra.

#### Fluxo da implantação (7 etapas)

Começa em `/liame` › Entidades › **Nova entidade**. A página da entidade em implantação passa a ser
um passo a passo, que substitui o painel de implantação da 2.5a (os itens do painel viram as
conferências da etapa 7). Dá para ir e voltar entre as etapas; **cada ação é gravada na hora**, então
sair no meio e voltar depois retoma de onde parou.

| # | Etapa | O que faz |
|---|---|---|
| 1 | Entidade | Nome, sigla, CNPJ. Cria junto o **Corporativo** com a caixa **Diretoria Executiva**. Dados do contrato (início, valor) ficam para depois. |
| 2 | Unidades | Lista e cria unidades. Cada unidade nasce com a caixa **Diretoria**. Excluir só unidade vazia (só a diretoria, sem pessoas nem processos); o resto desativa. |
| 3 | Cargos | Importa do catálogo padrão do Liame (um a um ou "todos que faltam") e cria cargos próprios. |
| 4 | Organograma e pessoas | Cria caixas e arrasta para o lugar; caixas sem lugar ficam em "caixas soltas". Cadastra pessoas dentro das caixas. Mostra o que cada caixa vê. |
| 5 | Temas | Para cada unidade (e para o Corporativo): a caixa que **recebe** cada tema e as que **acompanham**. |
| 6 | Testar | Simula um ofício (unidade + tema → caixa de destino) e mostra a caixa de uma pessoa ("ver como" do protótipo, só com dados da implantação, sem processos reais). |
| 7 | Liberar acesso | Conferências (caixa solta, caixa sem ninguém, tema sem caixa, cargo desativado; avisam, não travam, salvo os itens obrigatórios da ativação da 2.5a) e envio dos convites em lote, com confirmação explícita. |

#### Decisões do Rafael (21/12/2026)

- **R1 · Cargos.** Catálogo padrão do Liame (`cargo_padrao`, mantido pela equipe) mais cargos
  próprios. Cada cargo vale para a entidade toda ou só para uma unidade. Pode ser criado dentro do
  cadastro da pessoa. Cargo sem ninguém pode ser excluído; em uso, só desativado. **O cargo não muda
  o que a pessoa vê.**
- **R2 · Pessoas.** Cadastradas dentro de uma caixa: nome completo, e-mail (é o login), **CPF
  obrigatório** e cargo. Situação: **A convidar → Convite enviado → Ativa**. Quem entra cria a
  própria senha no primeiro acesso (fluxo do convite da 2.5b, que não muda).
- **R3 · Temas.** Em cada unidade, **uma** caixa recebe o tema; outras podem **acompanhar** (veem os
  processos do tema, mas não são responsáveis). Se a unidade não tem caixa para o tema, vai para a
  caixa do Corporativo que recebe o tema; se nem essa existir, para a diretoria da unidade. É uma
  **sugestão de destino** no "Iniciar processo": a pessoa sempre confirma (a IA segue suspensa).
- **R4 · Visibilidade (regra V).**
  - **Diretoria Executiva** (caixa diretoria do Corporativo): vê todos os processos de todas as
    unidades **da própria entidade**. Nenhuma outra caixa do Corporativo vê tudo.
  - **Diretoria da unidade:** vê todos os processos da unidade.
  - **Demais caixas, inclusive as do Corporativo:** veem o que está com elas e com as caixas abaixo
    delas (`ligada_a_id`, em qualquer profundidade), os processos dos temas que acompanham e as
    caixas do olhinho (R5).
  - Continua valendo o que já existe: a caixa vê o que passou por ela (andamento), o monitor vê só
    as unidades atribuídas, e a consulta administrativa não muda.
- **R5 · Olhinho.** Uma caixa pode receber visão de outras caixas específicas, e das que ficam abaixo
  delas. É explícito, registrado no registro administrativo, e aparece nos dois lados: "o que esta
  caixa vê" e "quem mais vê o que está aqui". Só dentro da mesma entidade.
- **R6 · Clareza na montagem.** A tela sempre diz o que cada caixa vê:
  - etiqueta nas diretorias ("Vê tudo", "Vê toda a unidade");
  - painel da caixa com "o que vê" e "quem mais vê";
  - verde no organograma para o que a caixa selecionada vê;
  - aviso ao mover uma caixa ("GAD, DG passam a ver o que está em FAT").
- **R7 · Caixa da pessoa.** Duas abas: **Comigo** (o que está na caixa dela) e a visão ampliada,
  com o nome da regra que vale para ela ("Minha área e abaixo", "Minha unidade" ou "Todas as
  unidades"), com a coluna "Por que vejo".
- **R8 · Convites só no fim.** Ninguém recebe nada durante a montagem. Na etapa 7 a pessoa escolhe
  quem convidar, vê o total e confirma ("Enviar N convites" → "Confirmar envio").

#### Decisões que ainda são do Rafael (com recomendação)

| # | Decisão | Recomendação |
|---|---|---|
| D8 | Como o convite chega à pessoa | **Homologação:** como na v4 (D1), sem e-mail: a etapa 7 gera os links e mostra para copiar e mandar pelo canal da entidade; só domínios fictícios. **Envio por e-mail pelo Liame** (o que o protótipo mostra) **envia dados para fora**: decisão própria antes da produção, com provedor, remetente e texto (era D1a na Caixa das Ideias). |
| D9 | Quem faz cada etapa | Equipe Liame faz as etapas 1 a 6 em `implantacao` (implantação assistida), com tudo no registro administrativo. Na etapa 7, a equipe emite com justificativa por lote só enquanto a entidade estiver em `implantacao`; depois da ativação, só a administração da entidade convida, como na v4. A regra "Quem concede cada perfil" ganha esse caso. |
| D10 | Pessoa com dado faltando | Pode ser salva como **rascunho** ("Faltam dados"), para não perder o trabalho; **não pode ser convidada** enquanto faltar e-mail válido, CPF válido ou cargo. |
| D11 | Testar como integrante na homologação | Hoje: entrar com as contas fictícias do seed numa janela anônima (a conta da equipe nunca vira cliente, regra B1). Proposta pequena: na tela de login **só da homologação** (bloqueio pelo servidor, `LIAME_AMBIENTE`), uma lista "Contas de teste" que preenche o e-mail; a senha continua digitada. Fora da homologação a lista não existe. |

#### Modelo de dados proposto (para a revisão)

| Item | Proposta |
|---|---|
| `cargo_padrao` | Catálogo do Liame, sem `entidade_id` (exceção justificada, como `especialidade`). Leitura para todos; escrita só da equipe. |
| `cargo` | `entidade_id`, `unidade_id` (nulo = entidade toda), `nome`, `cargo_padrao_id` (nulo = próprio), `ativo`. Único por entidade e nome normalizado. |
| `perfil.cargo_id` | Nulo para os perfis que já existem. Cargo de unidade só em perfil daquela unidade. |
| `tema_destino` | `entidade_id`, `unidade_id` (nulo = Corporativo), `especialidade_id`, `area_id`. **Um por (entidade, unidade, tema)**; a área precisa ser ativa e da mesma unidade (ou corporativa quando `unidade_id` é nulo). |
| `tema_acompanhamento` | Mesmas chaves mais `area_id`; várias por tema; a área não pode ser a de destino. |
| `area_visao_extra` (olhinho) | `entidade_id`, `area_id` (quem vê), `area_alvo_id`, `criado_por`, `criado_em`. Mesma entidade, sem apontar para si, sem duplicar; registro antes → depois. |
| `area_alcance` | Tabela de fechamento da hierarquia (ancestral, descendente), mantida pelo gatilho do organograma da 2.5a, que já trava a entidade. Evita consulta recursiva dentro do RLS. |
| `privado.perfil_ve_processo` | Recriada numa migração nova com a regra V, passando por `privado.perfil_vigente`. |
| `convite` | Nova situação **`a_convidar`**: rascunho sem token e sem `expira_em`. Emitir o lote gera os tokens e muda para `pendente` numa transação. Cada convite leva a caixa (`convite_vinculo`) e o cargo. |
| `area.especialidade_id` | Mantida como descrição ("especialidade principal"). Quem roteia é `tema_destino`. Pergunta para o Codex: manter, ou migrar para `tema_destino` e deixar de usar. |

**CPF (LGPD).** Finalidade: identificar a pessoa sem ambiguidade dentro da entidade e, no futuro,
na assinatura eletrônica.
- Guardado **por entidade** (nunca compartilhado entre entidades), numa tabela própria
  (`pessoa_cpf`: `entidade_id`, convite ou perfil, CPF, `cpf_hash`).
- Unicidade por `(entidade_id, cpf_hash)`, com HMAC e chave de servidor.
- Validação dos dígitos verificadores no banco.
- Telas mostram **mascarado** (`***.456.789-**`). Número completo só para a administração da
  entidade, por função própria, e **cada consulta do número completo vai para o registro**.
- Nunca em log, erro, registro administrativo (só mascarado), seed ou teste (só CPFs fictícios
  gerados).
- Pergunta para o Codex: cifrar a coluna (pgcrypto ou Vault) ou basta RLS, função própria e a
  cifragem do disco do Supabase.

#### Entregas

| Etapa | Resultado | Teste ponta a ponta |
|---|---|---|
| 2.5b1 · Estrutura guiada | Etapas 1 a 6 sem pessoas: passo a passo, cargos, organograma visual, temas (destino e acompanhamento), olhinho, regra V, tela "Testar" | Montar uma entidade fictícia, simular ofícios e conferir quem vê cada um |
| 2.5b2 · Pessoas e liberação | Pessoas nas caixas (A convidar, rascunho), CPF, etapa 7, convites em lote sobre o fluxo da 2.5b da v4, ativação | **Implantação completa até o primeiro processo** |
| 2.5c · Ver como | Sem mudança | Sem mudança |

#### Testes novos

| Cenário | Prioridade |
|---|---|
| Regra V em cada papel: Diretoria Executiva vê toda a entidade e nada de outra; diretoria da unidade vê só a unidade; caixa vê a si, as de baixo, temas acompanhados e olhinho; caixa do Corporativo não vê tudo | Crítica |
| Mover caixa no organograma muda a visão na requisição seguinte, inclusive com duas edições ao mesmo tempo (`area_alcance` consistente) | Crítica |
| Olhinho: só na mesma entidade, registrado, removível; ao desativar a caixa alvo, some | Alta |
| Tema: um destino por unidade (concorrência), destino em área de outra unidade recusado, acompanhamento não pode ser o destino, sugestão unidade → Corporativo → diretoria | Alta |
| Cargo de unidade recusado em perfil de outra unidade; cargo desativado fora da escolha | Média |
| CPF: inválido recusado, duplicado na entidade recusado, mesmo CPF em entidades diferentes isolado, número completo só para a administração e com registro, nunca em log | Crítica |
| `a_convidar` não tem token nem dá acesso; lote emite só os marcados e é atômico; rascunho com dado faltando não é emitido | Alta |
| Cargo não altera visibilidade | Média |
| Lista "Contas de teste" não existe fora da homologação (D11, se aprovada) | Alta |

### Entregas por etapa (I6)

| Etapa | Resultado | Teste ponta a ponta |
|---|---|---|
| 2.5a | Equipe Liame com sessão própria e MFA; entidade criada em implantação, com unidades, áreas, diretorias, especialidades e organograma; painel de implantação; registro administrativo; menu do usuário; faixa de homologação | Equipe monta uma entidade fictícia até o painel mostrar só "administrador pendente" |
| 2.5b | Primeiro administrador convidado e ativado após o aceite; administração do cliente convida as áreas; ativação da entidade | **Implantação completa até o primeiro processo** |
| 2.5c | Suporte supervisionado por "ver como" | Sessão, consulta, expiração e registro |

### Desempenho (S3)

Paginação, busca e filtros **no banco** para entidades, usuários, perfis, convites, pedidos de
especialidade, registro administrativo e consultas de suporte. Organograma carregado por unidade.
O Ambiente Liame nunca carrega todos os usuários de todos os clientes. Índices junto com cada
tabela nova.

### Banco (resumo)

| Item | Tipo |
|---|---|
| `equipe_liame`, `plataforma_config`, `especialidade`, `pedido_especialidade`, `registro_administrativo`, `convite`, `convite_vinculo`, `ver_como_sessao`, `ver_como_consulta` | Tabelas novas, com RLS |
| `entidade.situacao`, `area.especialidade_id`, `area.ligada_a_id` | Colunas novas (`situacao` padrão `ativa` para as que já existem) |
| `privado.e_equipe_liame()` (ativa + `aal2`), separação de identidades, organograma com trava, registro por gatilho | Ajudantes e gatilhos |
| `criar_entidade`, `mudar_situacao_entidade`, `responder_pedido_especialidade`, `emitir_convite`, `revogar_convite`, `aceitar_convite`, `abrir_ver_como`, `encerrar_ver_como`, `suporte_*` | Funções novas |
| `privado.perfil_vigente(perfil, operacao)`; os 10 ajudantes de autorização recriados para usar só essa regra | Mudança nos ajudantes centrais, com teste de catálogo e testes de cada estado |
| Gatilhos: último administrador, última conta da equipe, encerramento de sessões de suporte, revogação de convites no desligamento | Gatilhos novos |
| Nenhuma política existente é afrouxada | |

### Testes

Além dos testes da v1 (catálogo, organograma básico, isolamento entre entidades, registro sem
alteração), entram os cenários pedidos pelo Codex:

| Cenário | Prioridade | Etapa |
|---|---|---|
| Autoconcessão de perfil ou privilégio recusada (equipe e cliente) | Crítica | 2.5a |
| Conta da equipe não recebe perfil; conta com perfil não entra na equipe | Crítica | 2.5a |
| Equipe autentica sem perfil de cliente e usa `/liame`; cliente não abre `/liame` | Alta | 2.5a |
| Sem segundo fator, a equipe não tem acesso administrativo | Alta | 2.5a |
| Integrante desativado perde o acesso na próxima requisição | Alta | 2.5a |
| Estados da entidade: implantação, ativa e suspensa em cada tabela operacional | Crítica | 2.5a |
| Organograma: corporativa × unidade, ciclo, área desativada, desativar com subordinadas, **duas edições simultâneas** | Alta | 2.5a |
| Troca de área com formulário em edição (aviso; nada reaproveitado; sem recebimento) | Alta | 2.5a |
| Registro: campos, mascaramento, recusa registrada, acesso por entidade | Alta | 2.5a |
| Convite aceito ao mesmo tempo por duas sessões | Crítica | 2.5b |
| Convite revogado, substituído ou vencido | Alta | 2.5b |
| Falha parcial entre Auth e aceite: repetir conclui sem duplicar | Alta | 2.5b |
| Usuário em duas entidades: senha preservada, isolamento mantido, desligamento só na entidade | Crítica | 2.5b |
| Ver como não registra recebimento nem ciência e não altera o andamento | Crítica | 2.5c |
| Ver como não devolve minutas, anotações, documentos, assunto ou objeto | Crítica | 2.5c |
| Sessão de suporte vencida, encerrada ou com perfil ou equipe desativados | Crítica | 2.5c |
| Ver como desligado fora da homologação (servidor e banco) | Crítica | 2.5c |
| **Teste de catálogo** (complementar): nenhuma função ou política lê `perfil.ativo` sem `privado.perfil_vigente`, salvo exceções justificadas | Alta | 2.5a |
| **Concorrência** (duas sessões, como os testes de assumir e de marcadores): desativar os dois últimos administradores ao mesmo tempo → pelo menos um continua ativo (salvo emergência) | Crítica | 2.5a |
| Concorrência: ativar a entidade enquanto a diretoria é desativada → nenhuma entidade fica ativa sem os requisitos | Alta | 2.5a |
| Concorrência: incluir a mesma conta na equipe e numa entidade → a identidade fica num contexto só | Crítica | 2.5a |
| Concorrência: aceite e revogação do mesmo convite → um único resultado | Crítica | 2.5b |
| Concorrência: confirmação do administrador e desligamento → o desligamento não é revertido | Crítica | 2.5b |
| Confirmação do administrador: vencida, revogada, duplicada, pela própria conta, após desligamento | Crítica | 2.5b |
| Suspensão com sessões já autenticadas: cada leitura e escrita recusada na requisição seguinte; outra entidade da mesma pessoa intacta; monitor e contadores | Crítica | 2.5a |
| Último administrador ativo não é desativado; substituição e procedimento emergencial registrados | Alta | 2.5a/2.5b |
| Última conta da equipe não é desativada; fator perdido trocado com registro | Alta | 2.5a |
| Regra de recebimento: Controle, Início, Pesquisa e link direto registram; troca de área, mouse, consulta sem área e suporte não registram | Crítica | 2.5a |
| Convite para e-mail fora dos domínios de teste recusado na homologação; papéis fora da lista recusados | Alta | 2.5b |
| Aceite revalida a entidade, o emissor e as áreas; convite anterior a um desligamento recusado; desligamento revoga pendentes | Crítica | 2.5b |
| Administrador aceito só fica ativo após a confirmação da equipe | Alta | 2.5b |
| O token não aparece em log do servidor (fica no fragmento) nem em mensagem de erro | Alta | 2.5b |
| Sessão de suporte encerrada na transferência de lotação, na mudança de papel, no logout e em outra sessão de login | Crítica | 2.5c |

Os dados de teste são fictícios: a conta da equipe `implantacao@liame.test` (sem perfil de
cliente) e especialidades de exemplo.

### Ordem das fases depois da 2.5 (recomendação do Codex; a decisão é do Rafael)

2.5a → 2.5b → 2.5c → segurança e endurecimento da plataforma → 2.3.2 desempenho e carga →
homologação e produção separadas → 2.4 caminho da resposta → tempo real → documentos e PDF →
Fase 3 IA (segue suspensa até consolidar segurança, organização processual e desempenho).

### Fora desta fase (Caixa das Ideias)

- Produção e retenção jurídica do registro.
- SSO.
- ~~Organograma gráfico.~~ Entra na v5 (2.5b1).
- Administração da unidade (D3b).
- Mudar sigla.
- Classificação por especialidade (ML).
- Convite por e-mail (D1a): volta como decisão D8 da v5, antes da produção.

### Entrega

Este plano vai em PR de rascunho só de documentação. Depois da nova revisão do Codex e da
aprovação do Rafael (D1–D6), vêm 2.5a, 2.5b e 2.5c, cada uma com PR em rascunho, CI verde e
auditoria. Nada vai ao Supabase hospedado sem aprovação. A migração e a configuração na Netlify
(variáveis, MFA) de cada parte são guiadas para o Rafael fazer depois do merge.
