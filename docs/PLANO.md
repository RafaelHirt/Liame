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


## Fase 2.3 · Usabilidade do dia a dia (plano para revisão do Codex)

Origem: avaliação da demonstração por dois consultores (20/12/2026), triada pelo Claude e
aprovada pelo Rafael para planejamento. Objetivo: quem entra no Liame vê primeiro **o que precisa
fazer agora**, e a tela do processo mostra **o que o órgão pediu, quem age e até quando**.

**Sem mudança no modelo de dados central.** O banco ganha só uma migração pequena, aditiva:
colunas derivadas nas views e funções de contagem. Nenhuma tabela nova, nenhuma regra de acesso
nova, nenhuma migração da `main` editada.

### Fora do escopo (decisões pendentes do Rafael, fases próprias)

- **Caminho completo da resposta (proposta de Fase 2.4):** elaborar → aprovação da diretoria →
  registrar envio ao órgão com protocolo/comprovante → recebimento confirmado; barra de etapas;
  campo do processo de origem no Estado/SEI. O Liame **registra** o envio, sem enviar nada sozinho.
- **Anexar o PDF do ofício** (armazenamento com dados pessoais e de saúde): fase curta antes da Fase 3.
- **Tirar `?como=` do endereço** (cookie em vez de link): muda a correção I3 aprovada no PR #5.
- **Notificações:** sino interno e, à parte, aviso por e-mail (envio para fora).
- **Envio para conhecimento no painel de envio:** hoje o envio é só para providências (o
  conhecimento vem na autuação); mudar isso altera `tramitar`. Aqui o envio só deixa isso explícito.
- **"Áreas frequentes" no envio:** precisa de estatística de envios; fica para depois.
- IA (Fase 3).

### 1. Início: "Pendências da minha área"

- Substitui "Seus perfis", "Estrutura" e "Próximas entregas" (informação interna de
  desenvolvimento) por uma lista de trabalho da área em que se está, ordenada por prazo.
- Contadores clicáveis, **contados no banco** (nunca lista inteira no app): Vencidos, Vencem hoje,
  Vencem em até 3 dias, Sem responsável, Novos na área (ninguém abriu), Parados há 5+ dias,
  Aguardando outra área (retorno programado que a área espera).
- A lista abaixo segue o filtro escolhido, paginada no banco (50 por página, ordem estável:
  prazo, NUP), com link que leva o perfil em uso (regra do PR #5).
- Sem área (administração, monitor): resumo da entidade pelo perfil de consulta (vencidos e em
  risco) e atalho para a Pesquisa; sem lista de trabalho.
- Quem tem mais de uma área usa o mesmo seletor "Área em que estou".
- Menu lateral: itens futuros com o rótulo "Em breve" no lugar de "Fase 4".

### 2. Tela do processo: topo com o essencial e próxima ação

- **Bloco de abertura**, no lugar da faixa colorida com frase longa:
  - assunto (título) e o que o órgão pede (primeiras linhas do Objeto, com "ver mais");
  - indicadores separados: **Prazo do órgão** (data + "vence em X dias" ou "vencido há X dias",
    com destaque proporcional), **Com quem está** (providências), **Para conhecimento**,
    **Responsável** (ou "Sem responsável"), **Parado há X dias**;
  - o selo do canto e o bloco usam a mesma fonte de verdade (fim da aparente contradição).
- **Próxima ação em destaque** (botão principal; as demais ficam secundárias). Regra única, pura e
  testada (`src/lib/proxima-acao.ts`), a partir do que a tela já carrega:

  | Situação na área em que se está | Ação principal |
  |---|---|
  | Aberto para providências, sem responsável | **Assumir processo** (atribuir a si mesmo; mesma função do banco de "Atribuir") |
  | Aberto para conhecimento | **Registrar ciência** |
  | Há retorno programado que a área deve | **Devolver para <área>** |
  | Diretoria da unidade com providências e nenhuma outra área com providências abertas | **Responder ao órgão** |
  | Aberto para providências, com responsável | **Despacho** |
  | Não aberto na área, concluído, ou perfil de consulta | nenhuma (só leitura) |

  O banco continua revalidando cada ação; a regra só decide o destaque.
- "Enviar processo" passa a **"Encaminhar para outra área"**.
- Coluna direita: aproveitar o espaço vazio com "Com quem está" e os retornos (o andamento continua
  no corpo principal).

### 3. Cores e estados

- **"Novo na área"** (tom informativo) para processo que ninguém da área abriu; o **vermelho fica
  só para atraso**. Vale no Controle, no Início e na tela do processo.
- "Vencido há X dias" com tamanho legível (nunca 11 px).

### 4. Controle de Processos

- **Cartão inteiro clicável** (link principal no NUP/assunto que cobre o cartão; botões internos,
  se houver, continuam acessíveis por teclado).
- O cartão mostra também **com quem está** (áreas com providências), **responsável** e **quantos
  dias faltam** (ou há quantos venceu).
- **Visão em lista** (`?visao=lista`), ordenável por prazo, NUP e recebimento, paginada e ordenada
  no banco (ordem estável com desempate).
- **Filtro por situação do prazo** (vencidos, até 3 dias, demais), no banco, combinável com
  "Atribuídos a mim" e com o filtro por marcador existente.

### 5. Iniciar processo

- **Prazo vazio e obrigatório** (hoje vem 10 dias preenchido).
- O aviso de LGPD vira dica curta junto de Assunto, Objeto e Texto (mantém o testid
  `orientacao-dados-pessoais`).
- Áreas com **sigla e nome**, como no painel de envio.
- O campo de texto do ofício continua (o upload do PDF é fase própria).

### 6. Painel de envio

- Busca de área (filtro no próprio navegador sobre a lista já carregada).
- Texto explícito: "Todas as áreas marcadas recebem **para providências**".

### 7. Siglas com nome

- O componente de caminho (`Caminho`) mostra o nome da área ao passar o mouse (e para leitor de
  tela) em todo lugar; nos pontos de decisão (envio, autuação, "Com quem está") o nome aparece ao
  lado da sigla.

### 8. Pesquisa e busca

- **Correção:** busca por número com e sem pontuação. "2184/2026" encontra "Ofício nº 2.184/2026"
  e o NUP é encontrado sem ponto ou traço. No banco: coluna derivada normalizada (só letras,
  dígitos e "/") em `vw_processo` (`create or replace view`, coluna nova no fim); o app normaliza o
  termo do mesmo jeito. A busca atual por texto continua.
- Campo de busca no topo da Pesquisa, em destaque, e busca geral no cabeçalho que leva à Pesquisa
  (com o perfil em uso).

### 9. Legibilidade e telas vazias

- Texto base de 14 para **15 px**; cinzas mais escuros; rótulos pequenos com contraste mínimo
  WCAG AA (4,5:1), conferido por teste unitário sobre as cores do tema.
- Telas vazias explicam a função e oferecem a ação (ex.: Retorno programado: o que é e como
  programar ao encaminhar).

### Banco (uma migração nova, aditiva)

- `vw_processo`: coluna derivada para a busca normalizada.
- `vw_controle`: colunas no fim para o cartão e a lista (áreas com providências, última
  movimentação), mantendo `security_invoker` e o RLS atual.
- Contadores do Início pelo perfil em uso, via contagens com `head` sobre as views (sem trazer
  linhas) ou função de contagem com `privado.perfil_atuante` (perfil passado = perfil em uso).
- Nada de dados reais; seed inalterado (no máximo processos fictícios extras para os estados novos).

### Testes

- **Banco:** busca normalizada (com e sem pontuação, NUP sem ponto); contadores do Início
  conferidos contra o estado do seed, inclusive com mais de 1.000 processos (contagem no banco) e
  sem vazar processos de outra área ou entidade; perfil sem cabeçalho continua recusado.
- **Unidade:** regra da próxima ação (cada linha da tabela); normalização do termo; contraste das
  cores do tema; texto dos indicadores ("vence hoje", "vencido há 1 dia").
- **E2E:** Início com pendências e filtro; cartão inteiro abre o processo; visão em lista
  ordenada; próxima ação "Assumir processo" atribui e muda para "Despacho"; "Encaminhar para outra
  área"; prazo obrigatório no Iniciar; busca "2184/2026"; telas atualizadas nas capturas.
- Os E2E existentes que usam "Enviar processo" e textos alterados são atualizados no mesmo PR.

### Entrega

- Um PR em rascunho (`claude/fase-2-3-usabilidade`), CI verde, revisão do Codex. Sem merge pelo
  Claude, sem mexer no Supabase hospedado (a migração aditiva vai para o hospedado só depois da
  aprovação, como nas fases anteriores), sem iniciar a Fase 3.
