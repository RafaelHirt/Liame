# Plano de fases do Liame

Estado em 19/12/2026, branch `claude/fase-0-planejamento`.

## Diretriz fundamental: o SEI é a referência processual (Rafael, 21/12/2026)

Toda fase segue o SEI (Manual do Usuário; resumo em `docs/sei-referencia.md`; comparativo em
`docs/COMPARATIVO-SEI-LIAME.md`): consultar o manual antes de planejar, preservar a lógica do SEI,
justificar e levar ao Rafael qualquer divergência antes de implementar, e não criar bloqueio,
confirmação, justificativa, permissão ou etapa que o SEI não tem sem necessidade real (isolamento,
integridade de documento, obrigação legal ou identidade na assinatura). Preferir alertas a travas;
segurança nos bastidores. Texto completo no `AGENTS.md`.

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
  diretoria, áreas com especialidade, administrador ativado). *Na 2.5b1 (v6, B2 da auditoria) os
  requisitos passam a ser os da tabela "Ativação" da v6; "áreas com especialidade" deixa de
  bloquear.*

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
    *v6 (B1 da auditoria): a autorização de quem emitiu é a do momento da emissão. Um convite
    emitido regularmente pela equipe em `implantacao` continua válido depois da ativação. No aceite
    confere-se que quem emitiu não foi desligado (da equipe ou da administração). A mudança de
    estado da entidade, sozinha, não invalida convites; 72 horas, revogação e as demais
    conferências continuam;*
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

### v6 · Implantação guiada e autoridade hierárquica (21/12/2026; aguarda auditoria do Codex)

A v6 junta três coisas:
1. a **auditoria do Codex sobre a v5**, consolidada pelo Rafael em 12 apontamentos (A1 a A12;
   tabela de rastreabilidade no fim);
2. a **diretriz fundamental** do Rafael: o SEI é a referência processual, sem burocracia
   desnecessária (texto completo no `AGENTS.md`; comparativo em `docs/COMPARATIVO-SEI-LIAME.md`,
   PR próprio);
3. a **decisão do Rafael sobre hierarquia**: quem tem autoridade sobre uma caixa atua nas caixas
   abaixo dela.

O que a v4 e a v5 aprovaram continua valendo, salvo o que esta seção substitui expressamente.

**É mudança no modelo de dados central e nas regras de acesso.** O caminho é: auditoria do Codex →
aprovação do Rafael → implementação. Migrações novas e aditivas. A 2.5a, já incorporada no PR #9,
não é editada. Até lá: só planejamento e documentação. Nenhum código, nenhuma mudança no Supabase
hospedado, nenhum merge, Fase 3 suspensa.

Nomes na tela × nomes no banco:
- **caixa** = `area`;
- **tema** = `especialidade`;
- **lotação** = `perfil` com área;
- **caixa de atuação** = a caixa em nome da qual a pessoa age agora;
- **olhinho** = visão extra de uma caixa sobre outra.

#### O que muda em relação à v4

| v4 | v6 |
|---|---|
| "O organograma não dá acesso a processos" | **Dá.** O organograma define o que cada caixa vê (regra V) e onde cada pessoa pode atuar (herança H). |
| Organograma gráfico na Caixa das Ideias | Entra: montagem visual, arrastando caixas. |
| Convite emitido um a um | Pré-cadastro ("A convidar") e emissão **em lote** na etapa final. |
| Sem cargos | Cargos: catálogo padrão do Liame mais os da entidade. Cargo **não** dá permissão. |
| Especialidade só descreve a área | Especialidade vira **tema**, com a caixa de destino por unidade. |
| Atuar só na área do próprio perfil | Atuar na própria caixa **e nas subordinadas** (herança H), sem cadastrar perfil em cada uma. |
| 2.5b única | 2.5b1 funil de implantação (7 etapas), 2.5b2 lado do cliente (visibilidade e autoridade). A 2.5c ("ver como") não muda. |

#### A diretriz aplicada a este plano

Pela diretriz, bloqueio, confirmação e justificativa só se justificam quando protegem o isolamento
entre entidades, a integridade de documento definitivo, uma obrigação legal ou a identidade na
assinatura. Conferência do plano:

| Controle | Decisão | Por quê |
|---|---|---|
| Isolamento entre entidades, RLS, revogação imediata, registro | Mantido, nos bastidores | Segurança sem custo para o usuário |
| Herança automática, sem perfil por subordinada | Adotado | Decisão do Rafael; menos configuração |
| Trocar para uma caixa subordinada | Um clique no seletor, sem confirmação | Como trocar de unidade no SEI (§2.2) |
| Superior atuando em processo atribuído a outro | Permitido | Atribuição não impede quem tem competência (SEI §4.2) |
| Mover caixa no organograma | **Mostrar o impacto antes de soltar e oferecer Desfazer**, sem janela de confirmação | A2/A5 pedem o impacto antes; a diretriz pede sem etapa extra. Atende os dois. |
| Envio dos convites | Confirmação explícita, uma vez por lote | Envia dados para fora (regra do projeto) |
| Justificativa da equipe por lote de convites na implantação (D9) | Mantida | Ato raro, de alto impacto, feito pela equipe Liame |
| CPF obrigatório | Mantido como decisão do Rafael; necessidade documentada (D13) | LGPD exige finalidade e base legal |
| Conferências da etapa 7 | Avisos, não travas, salvo os requisitos de ativação da v4 | Alertas em vez de bloqueios |
| Desativar caixa que recebe um tema | Pede o substituto na mesma tela, já sugerindo a caixa de cima | Evita ofício sem destino; ato administrativo raro |

#### Fluxo da implantação (7 etapas)

Começa em `/liame` › Entidades › **Nova entidade**. A página da entidade em implantação vira um
passo a passo, que substitui o painel de implantação da 2.5a: os itens do painel viram as
conferências da etapa 7.
- Dá para ir e voltar entre as etapas.
- **Cada ação é gravada na hora**: sair no meio e voltar depois retoma de onde parou. Ao abrir a
  entidade, o passo a passo **volta à última etapa usada** (guardada na entidade) e mostra as
  pendências de todas (S1). Uma implantação grande pode levar dias.
- O cabeçalho de cada etapa mostra as pendências dela.

| # | Etapa | O que faz |
|---|---|---|
| 1 | Entidade | Nome, sigla, CNPJ. Cria junto o **Corporativo** com a caixa **Diretoria Executiva**. Dados do contrato ficam para depois. |
| 2 | Unidades | Cria unidades. Cada uma nasce com a caixa **Diretoria**. Excluir só unidade vazia; o resto desativa. |
| 3 | Cargos | Importa do catálogo padrão e cria cargos próprios. |
| 4 | Organograma e pessoas | Cria e arrasta caixas ("caixas soltas" até ter lugar). Cadastra pessoas nas caixas, com a opção **Administrador da entidade** (I2). Mostra a estrutura e as lotações; o que cada caixa vê e onde atua entra na 2.5b2. |
| 5 | Temas | Por unidade (e no Corporativo): a caixa que **recebe** cada tema e as que **acompanham**. |
| 6 | Testar | Simula ofícios (unidade + tema → destino) com **a mesma função que o "Iniciar processo" usa** (I3) e mostra quem está lotado na caixa de destino. Nada é gravado. ("O que a pessoa vê e onde atua" entra na 2.5b2.) |
| 7 | Liberar acesso | Resumo da implantação com indicadores clicáveis que levam à correção (S2: unidades, caixas, cargos, pessoas cadastradas, prontas para convite, incompletas, caixas sem ninguém, temas configurados), conferências, convites em lote, andamento do administrador (I2) e ativação. Ativar **revalida no banco** os requisitos obrigatórios da tabela "Ativação", na mesma transação. |

#### Decisões do Rafael

v5 (21/12/2026), mantidas:
- **R1 · Cargos.** Catálogo padrão (`cargo_padrao`) mais cargos próprios. Cada cargo vale para a
  entidade toda ou para uma unidade. Pode ser criado no cadastro da pessoa. Sem ninguém, exclui; em
  uso, desativa. **O cargo não muda o que a pessoa vê nem onde atua**.
- **R2 · Pessoas.** Cadastradas dentro de uma caixa: nome completo, e-mail (login), **CPF
  obrigatório** e cargo. Situação: A convidar → Convite enviado → Ativa.
- **R3 · Temas.** Uma caixa recebe por unidade; outras acompanham. Sem caixa na unidade: vai para a
  caixa do Corporativo que recebe o tema; sem essa: para a diretoria da unidade. É **sugestão** de
  destino no "Iniciar processo": a pessoa confirma.
- **R5 · Olhinho** (2.5b2). Uma caixa pode receber visão de outras caixas específicas, e das que ficam abaixo
  delas. Só consulta (ver matriz). É explícito, registrado no registro administrativo, e aparece
  nos dois lados: "o que esta caixa vê" e "quem mais vê o que está aqui". Só dentro da mesma
  entidade.
- **R6 · Clareza na montagem** (2.5b2; na 2.5b1 só a estrutura e as lotações). A tela sempre diz o que cada caixa vê:
  - etiqueta nas diretorias ("Vê tudo", "Vê toda a unidade");
  - painel da caixa com "o que vê" e "quem mais vê";
  - verde no organograma para o que a caixa selecionada vê;
  - impacto ao mover uma caixa, antes de soltar ("GAD, DG passam a ver e a atuar em FAT"), com Desfazer;
  - no Testar, onde a pessoa vê e onde atua.
- **R7 · Caixa da pessoa** (2.5b2). Duas abas: **Comigo** (o que está na caixa dela) e a visão ampliada,
  com o nome da regra que vale para ela ("Minha área e abaixo", "Minha unidade" ou "Todas as
  unidades"), com a coluna "Por que vejo".
- **R8 · Convites só no fim.** Ninguém recebe nada durante a montagem. Na etapa 7 a pessoa escolhe
  quem convidar, vê o total e confirma ("Enviar N convites" → "Confirmar envio").

**R4 · Visibilidade (regra V), mantida, com a separação do A2.** Quem vê os **dados de controle**
do processo:
- **Diretoria Executiva:** toda a entidade (nunca outra entidade).
- **Diretoria da unidade:** toda a unidade.
- **Demais caixas, inclusive as do Corporativo:** o que está com elas e com as subordinadas, os
  temas que acompanham e as caixas do olhinho.
- **Continua valendo:** o que passou pela caixa, o monitor nas unidades atribuídas e a consulta
  administrativa.

Dados de controle são número, metadados, situação, com quem está, prazos e andamento.

**R9 · Herança hierárquica operacional (21/12/2026, nova).** "Quem pode mais pode menos": quem tem
autoridade sobre uma caixa atua nela e em todas as subordinadas, direta ou indiretamente.
- **Diretoria Executiva:** toda a entidade.
- **Diretoria da unidade:** toda a unidade.
- **Gerências e coordenações:** todas as suas subordinadas.
- **Nunca** para cima, para os lados ou para outra entidade.
- **Quem tem a autoridade:** todos os lotados na caixa superior (D12, decidido).
- **O que pode fazer na subordinada:** criar documentos, elaborar despachos, iniciar, receber,
  atribuir, encaminhar, devolver, concluir e reabrir processos, **com as mesmas regras processuais
  da caixa subordinada** (ex.: retorno programado pendente continua exigindo devolver ou manter
  aberto).

#### Modelo de autorização (A1, A2, A4)

**Como no SEI, tudo acontece dentro de uma caixa** (§2.2, `docs/sei-referencia.md` seção 1). Para
atuar numa subordinada, a pessoa **entra nela pelo seletor** (um clique) e age em nome dela:
- o Controle, o recebimento, os marcadores e as anotações são os daquela caixa;
- o registro guarda quem realmente agiu e por qual autorização.

Conceitos:
- **Perfil de origem:** a lotação real da pessoa (o `perfil`).
- **Caixa de atuação:** a área em nome da qual age agora. É a área do perfil de origem ou uma
  subordinada.
- **Origem da autorização:** `lotacao` (a própria caixa), `hierarquia` (subordinada, H) ou
  `consulta`.
  - `consulta` cobre a visão sem atuar: olhinho, acompanhamento de tema, passagem, monitor,
    administração e "ver como".
  - Só `lotacao` e `hierarquia` atuam.

**Matriz de permissões** (quatro regras separadas no banco):

| Origem | Ver dados de controle | Ler texto dos documentos | Atuar | Administrar |
|---|---|---|---|---|
| Lotação na caixa | ✅ | ✅ se o processo passou pela caixa (regra (a) da 2.1) | ✅ | ❌ (só `admin_entidade`) |
| Herança H, atuando como a subordinada | ✅ | ✅ se o processo passou pela **caixa de atuação** | ✅ | ❌ |
| Regra V, sem entrar na caixa (visão ampliada da própria caixa) | ✅ | ❌ (para ler, entra na caixa pelo seletor, se tiver H) | ❌ | ❌ |
| Olhinho e acompanhamento de tema | ✅ | ❌ | ❌ | ❌ |
| Monitor Liame | Como hoje (unidades atribuídas, sem texto) | ❌ | ❌ | ❌ |
| `admin_entidade` | Como hoje (consulta administrativa) | Como hoje | Só com perfil de área | ✅ |

**A herança nunca concede:**
- administrar usuários ou alterar permissões;
- assinar por outra pessoa (fase de assinatura);
- acesso automático a sigilosos (quando existirem; SEI §2.8);
- **competências exclusivas da diretoria**: responder ao órgão continua só com quem é lotado na
  diretoria da unidade. A Diretoria Executiva entra na caixa da diretoria da unidade para
  acompanhar e despachar, mas só responde ao órgão se for lotada nela.

**D12 · Quem tem a autoridade hierárquica — decidido pelo Rafael (21/12/2026): todos da caixa.**
Qualquer pessoa lotada numa caixa atua nas caixas abaixo dela. Sem campo de chefia e sem regra por
cargo: zero configuração, como no SEI, onde quem está na unidade age pela unidade.

Avaliadas e descartadas: (B) só chefia e substituto, por uma caixa de seleção no cadastro (o Claude
recomendava; menos alcance para assistentes da Diretoria Executiva, mas um campo a mais e caixas sem
chefia marcada ficariam sem herança); (C) pelo cargo, que criaria a camada por cargo que a diretriz
proíbe.

Consequência que a implantação deve deixar clara: **quem é lotado na Diretoria Executiva atua na
entidade toda**, e na diretoria da unidade, na unidade toda. O painel "O que esta caixa vê" da
etapa 4 e o Testar (etapa 6) mostram isso. Para limitar o alcance de alguém, basta lotá-lo numa
caixa mais abaixo (por exemplo, uma "Secretaria da Diretoria" ligada à diretoria). O registro
completo (usuário real e origem) continua valendo para toda ação herdada.

#### Seletor de lotações e troca de caixa (A3)

O menu do nome (2.5a) passa a ter três grupos:
1. **Minhas lotações:** os perfis reais, agrupados por unidade (Corporativo primeiro).
2. **Áreas subordinadas:** árvore expansível, com busca, das caixas onde atua por herança.
3. **Outros acessos:** consulta (administração, monitor, olhinho).

Regras:
- **Várias lotações**, inclusive Corporativo e unidades da mesma entidade (já previsto na 2.5b da
  v4).
- A caixa em uso fica **sempre visível no cabeçalho**. Atuando por herança, o cabeçalho mostra
  "GLO · por GAD".
- Continuam: o aviso de texto não salvo e a proteção contra troca de contexto em duas abas (2.5a).
- **Trocar de caixa nunca registra recebimento nem ciência.** Abrir um processo já dentro da caixa
  registra, como hoje (regra de recebimento I5).

#### Banco (A4, A5)

- **Regra central:** `privado.perfil_vigente(perfil, operacao)` continua sendo a única porta.
- **Nova `privado.atuacao(p_perfil, p_area)`:** devolve perfil de origem, caixa de atuação e
  origem, depois de conferir:
  - `perfil_vigente`;
  - mesma entidade;
  - área ativa;
  - área = área do perfil, ou área em `area_alcance` abaixo dela (todos os lotados herdam, D12);
  - nunca ascendente ou lateral.
- **Por requisição:** o cabeçalho que já leva o perfil em uso passa a levar também a caixa de
  atuação. Toda função de leitura ou escrita valida os dois a cada chamada. Desativar o perfil,
  mudar o organograma ou a lotação vale na requisição seguinte.
- **Funções revistas para receber a caixa de atuação:** `autuar`, `receber`, `atribuir`,
  `assumir_processo`, `tramitar`, `salvar_rascunho`, `excluir_rascunho`, `finalizar_despacho`,
  `despachar`, `concluir_na_area`, `reabrir`, `prorrogar_retorno`, `cancelar_retorno`,
  `relacionar`, `desfazer_relacionamento`, anotações, marcadores, acompanhamento,
  `ler_documento`, `pendencias`, `pendencias_da_area` e as views do Controle.
- **Fora da herança:** `responder` continua exigindo lotação na diretoria.
- **Visibilidade:** `privado.perfil_ve_processo` é recriada com a regra V, separada de
  `privado.pode_ler_documento` e de `privado.pode_atuar` (A2).
- **Registro:** o andamento e o registro administrativo passam a gravar:
  - o usuário real;
  - o perfil de origem;
  - a caixa de atuação;
  - a origem da autorização.
  O `ator_rotulo` mostra "GLO (por GAD · Fulano)".
- **`area_alcance`** (ancestral, descendente, profundidade):
  - mantida pelo gatilho do organograma da 2.5a, na mesma transação e com a mesma trava da
    entidade (`pg_advisory_xact_lock`);
  - ao mudar `ligada_a_id`, recalcula só a subárvore movida;
  - área desativada sai do alcance na consulta (junção com `area.ativa`), sem apagar linhas;
  - índices em (ancestral, descendente) e (descendente);
  - **nenhum perfil é criado por subordinada.**
- **Impacto antes de mover (A5):**
  - ao arrastar uma caixa, antes de soltar, a tela mostra quem passa a ver e a atuar nela, e quem
    perde;
  - no formulário "Fica abaixo de", o mesmo resumo aparece antes de salvar;
  - depois, "Desfazer".
  - O impacto é calculado no banco (`public.impacto_organograma`, só leitura).
- **Desempenho:** a 2.3.2 ganha o cenário hierárquico com tempos-alvo medidos com o RLS ligado
  (`EXPLAIN ANALYZE` no CI):
  - 5.000 usuários;
  - 200.000 processos;
  - 2.000 caixas;
  - 10 níveis de profundidade.

#### Temas e especialidades (A6)

- **Uma fonte de verdade para o destino:** `tema_destino`, um por (entidade, unidade, tema).
  - Área ativa, da mesma entidade e da mesma unidade (ou corporativa quando a unidade é nula).
  - Conferido por gatilho e com a trava da entidade.
- **Unicidade com unidade nula (I3):** o destino corporativo (unidade nula) também é único por
  (entidade, tema): índice único com `nulls not distinct`, testado com duas gravações simultâneas.
- **Uma regra só para o destino (I3):** `privado.destino_sugerido(entidade, unidade, tema)` devolve
  a caixa e o motivo (destino da unidade → destino do Corporativo → diretoria da unidade). O
  "Iniciar processo" e o Testar chamam **a mesma função**; um teste compara os dois para cada
  linha. Exemplo fictício:

  | Unidade | Tema | Destino esperado | Motivo |
  |---|---|---|---|
  | HUX | Financeiro | HUX/GEFIN | destino da unidade |
  | HUX | Jurídico | Corporativo/JUR | sem destino na unidade; destino do Corporativo |
  | HUX | Tema sem configuração | HUX/Diretoria | nenhum destino; diretoria da unidade |
- **`tema_acompanhamento`:** só consulta. Nunca concede atuação. Na 2.5b1 é só configurado; o
  efeito (ver o processo) entra com a regra V na 2.5b2.
- **`area.especialidade_id`:**
  - deixa de ter efeito no roteamento e na visibilidade;
  - continua só como descrição ("especialidade principal") até ser retirada numa fase futura;
  - **a tela de temas não a edita**, então não há duas configurações para o mesmo fim.
- **Dados que já existem:** a migração não cria destinos sozinha, para não inventar configuração.
  Na etapa 5, a especialidade de cada área aparece como sugestão, e a pessoa confirma.
- **Desativar a caixa de destino:** a mesma tela pede o substituto, já sugerindo a caixa de cima. O
  banco recusa desativar destino sem substituto (como já recusa desativar área com subordinadas).

#### CPF e LGPD (A7)

**Necessidade e base legal (a documentar com o jurídico; D13):**
- *Finalidade:* identificar a pessoa sem ambiguidade dentro da entidade (o e-mail muda; homônimos
  existem) e preparar a assinatura eletrônica, que exige o CPF do signatário.
- *Papéis:* a entidade é a controladora; o Liame é o operador (contrato com cláusula de tratamento
  de dados).
- *Base legal proposta:* execução de contrato e procedimentos preliminares (LGPD, art. 7º, V) e,
  quando houver assinatura, cumprimento de obrigação legal ou regulatória (art. 7º, II). Confirmar
  com o jurídico.

**Proteções:**
- **Cifrado** em coluna própria (`pessoa_cpf`, por entidade), com chave guardada separadamente no
  Supabase Vault. Só funções `security definer` cifram e decifram.
- **Unicidade** por `(entidade_id, cpf_hmac)`, com HMAC de chave própria, separada da chave de
  cifragem.
- **Rotação:** coluna `chave_versao`; a recifragem é um procedimento por SQL, executado pelo
  Rafael.
- **Exibição:** mascarado por padrão (`***.456.789-**`). Número completo só para a administração
  da entidade, por função própria, e **cada consulta vai para o registro** (quem, quando, de quem).
- **Nunca** em log, mensagem de erro, URL, registro administrativo (só mascarado), seed ou teste
  (só CPFs fictícios gerados).
- **Retenção e descarte:** enquanto houver vínculo ativo na entidade, mais o prazo de guarda que a
  entidade definir (D13). **Quem nunca teve vínculo ativo (I4)** também tem regra de descarte:
  - implantação abandonada (entidade que nunca foi ativada);
  - cadastro incompleto (rascunho) parado;
  - convite nunca aceito (expirado ou revogado);
  - pessoa cadastrada por engano: pode ser **excluída** enquanto estiver "A convidar" (nunca teve
    acesso nem histórico de processo); o registro administrativo guarda só o fato, com CPF
    mascarado.
  Os prazos de cada caso são definidos com orientação jurídica **antes de usar dados reais**; até
  lá, só dados fictícios na homologação. O descarte é procedimento registrado. No fim, a coluna cifrada e o HMAC são apagados por procedimento
  registrado. É exceção justificada à regra "nada é apagado", que vale para histórico e
  documentos; o cadastro segue a LGPD (art. 16).
- **Isolamento:**
  - o CPF de uma entidade nunca é comparado com o de outra;
  - mensagens de duplicidade falam só da própria entidade;
  - o aceite com conta existente não revela outros vínculos.

#### Pessoas e convites em lote (A8)

O fluxo de segurança da v4 (2.5b) continua inteiro. Acrescenta o estado `a_convidar`:
- **Pré-cadastro sem acesso:** `a_convidar` não tem token, não tem `expira_em` e não cria conta.
  Rascunho com dado faltando é permitido (D10) e nunca é emitido.
- **Revisão antes da emissão:** a etapa 7 lista pessoa, caixa, cargo e se é administradora.
  Cadastros incompletos aparecem como aviso e ficam **fora da seleção** (não travam o lote).
- **Emissão em lote transacional e idempotente:**
  - `lote_convite` com chave de idempotência única;
  - repetir o mesmo envio devolve o mesmo resultado, sem duplicar;
  - se um item selecionado ficar inválido entre a seleção e o envio (ex.: caixa desativada por
    outra pessoa), nenhum é emitido e a tela mostra a lista do que corrigir.
- **Recuperar links (I1).** O link continua aparecendo uma vez e o banco guarda só o resumo
  criptográfico. Por isso emissão e recuperação são separadas:
  - repetir o envio com a mesma chave devolve **o resultado do lote** (quem foi convidado, situação,
    validade), sem links e sem duplicar pessoas, convites ou vínculos;
  - "Gerar links de novo", para os convites pendentes escolhidos, reemite (o anterior fica
    substituído, regra da v4) e mostra os links novos;
  - exemplo: a internet cai depois de emitir 200 convites. Ao voltar, a etapa 7 mostra "200
    convites emitidos, links não exibidos" e o botão "Gerar links de novo".
- Convites **individuais**, de uso único, válidos por **72 horas**.
- Revogação, substituição e **revalidação completa no aceite** (v4). Tratamento seguro de conta
  existente (senha preservada, nada revelado).
- **Quem emite (D9, aprovado com o ajuste B1):**
  - em `implantacao`, a equipe Liame, com justificativa por lote;
  - depois da ativação, só a administração da entidade emite novos convites;
  - **convites já emitidos na implantação continuam válidos** após a ativação (B1).
  A tabela "Quem concede cada perfil" ganha essa linha.
- **Primeiro administrador (I2):**
  - no cadastro da pessoa (etapa 4), a opção **☑ Administrador da entidade**. A mesma pessoa pode
    ser administradora e ter lotação numa caixa (o convite leva os dois vínculos);
  - o convite segue a v4: aceite → aguardando confirmação da equipe → confirmado. Sem privilégio
    até a confirmação;
  - a etapa 7 mostra o andamento: convite emitido → aguardando aceite → aguardando confirmação da
    equipe Liame → administrador confirmado, com o botão "Confirmar" para a equipe;
  - recomendação na tela: dois administradores (aviso, não trava, como no painel da 2.5a).
- Sem autoconcessão e sem elevação: ninguém se convida, nem convida para papel acima do que pode
  conceder.
- **Mantidos:**
  - a confirmação adicional do administrador pela equipe;
  - a **comprovação de titularidade do e-mail** como condição obrigatória antes de clientes reais;
  - D8: na homologação, os links são copiados; o envio por e-mail pelo Liame depende de decisão
    própria do Rafael.

#### Ativação da entidade (B2 da auditoria; substitui os requisitos da 2.5a)

Uma pendência secundária não impede a implantação inteira. A ativação revalida no banco, na mesma
transação e com a trava da estrutura, só os itens obrigatórios. A 2.5b1 recria
`painel_implantacao` e a conferência de `mudar_situacao_entidade` numa migração nova (a da 2.5a não é
editada).

| Requisito | Comportamento |
|---|---|
| Entidade com cadastro válido | Obrigatório |
| Diretoria Executiva criada (Corporativo) | Obrigatório |
| Pelo menos uma unidade ativa com diretoria; toda unidade ativa com diretoria | Obrigatório |
| Administrador ativo e confirmado | Obrigatório |
| Área sem especialidade antiga | Não bloqueia, não avisa |
| Tema sem destino na unidade, com alternativa válida (Corporativo ou diretoria) | Aviso |
| Caixa sem ninguém lotado | Aviso |
| Caixa solta (sem lugar no organograma) | Aviso |
| Pessoa com cadastro incompleto | Aviso; fica fora do envio |
| Pessoa que ainda não aceitou o convite | Não bloqueia |
| Só um administrador | Aviso (recomendado: dois) |

#### Decisões de segurança anteriores (A10, sem mudança)

- Suspensão da entidade com efeito imediato.
- Proteção do último administrador e da última conta da equipe.
- Separação entre equipe Liame e clientes (B1).
- Registro administrativo; recuperação do segundo fator.
- **MFA obrigatório só para a equipe Liame.** Usuários das entidades entram com e-mail e senha
  (D7). A autenticação para assinar fica para a fase de assinatura.
- **"Ver como"** só na homologação: passivo, auditado, temporário e sem conteúdo de documentos
  (2.5c).

#### Entregas (A11; ordem decidida pelo Rafael em 21/12/2026: "vamos por parte")

Primeiro o **funil de implantação inteiro** (as 7 etapas, do cadastro da entidade ao envio dos
convites), feito pela equipe Liame. Depois o **lado do cliente** (o que cada integrante vê e onde
atua). Assim cada entrega fecha um pedaço que se usa de ponta a ponta, sem misturar as duas frentes.

| Etapa | Resultado | Teste ponta a ponta |
|---|---|---|
| **2.5b1 · Funil de implantação (7 etapas)** | Passo a passo completo com gravação por ação e pendências: entidade (com Corporativo e Diretoria Executiva), unidades (com Diretoria), cargos (catálogo e próprios), organograma visual (arrastar, caixas soltas) e pessoas (CPF cifrado, `a_convidar`, rascunho D10), temas (`tema_destino` e `tema_acompanhamento`), Testar **o roteamento** (unidade + tema → caixa, e quem está lotado nela), Liberar acesso (conferências, lote idempotente, link copiado na homologação, D8) e ativação revalidada no banco. As regras de acesso dos integrantes continuam **as de hoje** | **Equipe Liame implanta uma entidade fictícia do zero até os convites; a pessoa convidada entra e abre o primeiro processo** |
| 2.5b2 · Lado do cliente: visibilidade e autoridade | Regra V, olhinho (configuração e efeito juntos), `area_alcance`, impacto antes de mover, caixa de atuação, `privado.atuacao`, seletor em três grupos, registro com origem, funções de escrita e leitura revistas, `pode_ler_documento` e `pode_atuar`; o Testar ganha "o que vê e onde atua" | Gerente vê e atua na subordinada (despacho, encaminhar, concluir) e é recusado na lateral e na superior; o andamento mostra "por GAD" |
| 2.5c · Ver como | Sem mudança | Sem mudança |

**Critério de conclusão da 2.5b1 (Rafael e Codex, 21/12/2026):** o Rafael, sozinho e sem
desenvolvedor acompanhando, faz na homologação: entrar no Ambiente Liame → cadastrar uma entidade →
unidades → cargos → montar o organograma visual → cadastrar e lotar pessoas → configurar temas →
simular ofícios → revisar pendências → gerar convites → confirmar o administrador → ativar → uma
pessoa convidada entra e inicia um processo. A suíte automatizada (E2E) demonstra a mesma jornada
**numa entidade criada do zero**, sem depender dos cadastros fictícios do seed. Nenhuma outra frente
abre antes dessa validação.

Por que nessa ordem: o funil não depende das regras novas de acesso. Se a 2.5b1 ligasse o olhinho
ou a regra V só na tela, a implantação mostraria permissões que o banco ainda não aplica; por isso
eles entram junto com a aplicação no banco, na 2.5b2.

#### Testes (A11)

Todos os cenários da v4 continuam. Novos:

| Cenário | Tipo | Prioridade | Etapa |
|---|---|---|---|
| Regra V em cada papel; Diretoria Executiva nunca vê outra entidade; caixa do Corporativo não vê tudo | Banco | Crítica | 2.5b2 |
| `area_alcance` consistente com duas edições simultâneas, mover subárvore, desativar e reativar | Banco, concorrência | Crítica | 2.5b2 |
| Tema: um destino por unidade (concorrência); destino de outra unidade recusado; desativar destino sem substituto recusado | Banco | Alta | 2.5b1 |
| Olhinho e acompanhamento: veem dados de controle, não leem texto, não atuam | Banco | Crítica | 2.5b2 |
| Herança: atua na subordinada direta e indireta; recusa na lateral, na superior e em outra entidade | Banco, E2E | Crítica | 2.5b2 |
| Herança não concede: administrar, responder ao órgão sem lotação na diretoria, alterar permissões | Banco | Crítica | 2.5b2 |
| Sessão aberta: mover a caixa, mudar a lotação ou desativar o perfil vale na requisição seguinte (leitura e escrita) | Banco, E2E | Crítica | 2.5b2 |
| Caixa de atuação forjada no cabeçalho (outra entidade, lateral, inexistente) recusada | Banco | Crítica | 2.5b2 |
| Registro grava usuário real, perfil de origem, caixa de atuação e origem em cada função de escrita | Banco | Alta | 2.5b2 |
| Trocar para subordinada não registra recebimento; abrir o processo dentro dela registra | E2E | Crítica | 2.5b2 |
| Várias lotações (Corporativo e unidade); duas abas com caixas diferentes | E2E | Alta | 2.5b2 |
| Desempenho hierárquico com RLS (cenário da 2.3.2) | Carga | Alta | 2.5b2 |
| CPF: inválido e duplicado na entidade recusados; mesmo CPF em entidades diferentes isolado; número completo só para a administração e registrado; nunca em log, erro ou URL; rotação de chave | Banco, unidade | Crítica | 2.5b1 |
| `a_convidar` sem acesso; lote atômico e idempotente (repetir não duplica); dois lotes simultâneos | Banco, concorrência | Crítica | 2.5b1 |
| Emissão por quem não pode (D9) e autoconcessão recusadas | Banco | Crítica | 2.5b1 |
| Ativação revalida os requisitos no banco, inclusive em corrida com desativação | Banco, concorrência | Alta | 2.5b1 |
| Cargo não altera visibilidade nem atuação | Banco | Média | 2.5b1 |
| Convite emitido pela equipe em `implantacao`, entidade ativada, aceite no dia seguinte: válido; revogado ou vencido: recusado (B1) | Banco, E2E | Crítica | 2.5b1 |
| Ativação com cada obrigatório faltando é recusada; com só avisos (área sem especialidade, caixa vazia, tema sem destino na unidade, convite não aceito) passa (B2) | Banco | Crítica | 2.5b1 |
| Repetir o lote com a mesma chave devolve o resultado sem links e sem duplicar; "Gerar links de novo" substitui os anteriores e o link antigo é recusado (I1) | Banco | Crítica | 2.5b1 |
| Administrador marcado no cadastro: aceite → aguardando confirmação → confirmado; sem privilégio antes; admin com lotação recebe os dois vínculos (I2) | Banco, E2E | Crítica | 2.5b1 |
| Testar e "Iniciar processo" dão o mesmo destino e motivo para cada (unidade, tema), inclusive Corporativo com unidade nula; destino corporativo duplicado recusado em concorrência (I3) | Banco | Alta | 2.5b1 |
| Excluir pessoa "A convidar" cadastrada por engano; não é possível excluir quem já teve acesso (I4) | Banco | Média | 2.5b1 |
| Retomar o passo a passo na última etapa usada (S1) | E2E | Média | 2.5b1 |
| **Jornada completa numa entidade criada do zero, sem o seed** (critério de conclusão) | E2E | Crítica | 2.5b1 |

#### Decisões que dependem do Rafael

| # | Decisão | Recomendação |
|---|---|---|
| D8 | Como o convite chega | **Aprovado (21/12/2026):** homologação com link copiado. E-mail pelo Liame: decisão própria antes da produção (envia dados para fora). |
| D9 | Quem emite os convites | **Aprovado com o ajuste B1 (21/12/2026):** equipe Liame em `implantacao`, com justificativa por lote; depois, só a administração emite novos; os já emitidos continuam válidos. |
| D10 | Pessoa com dado faltando | **Aprovado (21/12/2026):** salva como rascunho; não é convidada até completar. |
| D11 | Contas de teste no login da homologação | Fora da 2.5b1 (o Codex não recomenda decisões novas agora). Fica para depois. |
| D12 | Quem herda a autoridade | **Decidido (21/12/2026): todos os lotados na caixa superior.** |
| D13 | CPF: momento e guarda | **Aprovado com ajuste (21/12/2026):** obrigatório na homologação, só com dados fictícios. Necessidade, base legal e prazos de retenção e descarte (inclusive I4) validados com o jurídico **antes de dados reais**. |

O comparativo com o SEI (`docs/COMPARATIVO-SEI-LIAME.md`) traz outras seis decisões (C1 a C6) sobre
o que já existe: conhecimento, concluir sem resposta, reabrir depois da resposta, ciência,
pesquisa e justificativa na resposta. Elas não bloqueiam a 2.5 e viram fase própria.

#### Auditoria do Codex sobre a 2.5b1 (commit c006e23): aprovar com ajustes

| # | Gravidade | Apontamento | Solução | Onde |
|---|---|---|---|---|
| B1 | Bloqueante | Convites da implantação perderiam a validade na ativação | Autorização avaliada na emissão; ativação não invalida; teste da sequência | Revalidação no aceite (v4, nota v6); "Pessoas e convites em lote"; Testes |
| B2 | Bloqueante | Ativação exigia especialidade que o funil não configura | Tabela "Ativação" substitui os requisitos da 2.5a | "Ativação da entidade"; nota no painel da 2.5a |
| I1 | Importante | Links perdidos sem como recuperar | Resultado do lote sem links + "Gerar links de novo" | "Pessoas e convites em lote" |
| I2 | Importante | Como nasce o primeiro administrador | Opção no cadastro + andamento na etapa 7 | Etapas 4 e 7; "Pessoas e convites em lote" |
| I3 | Importante | Simulação diferente do processo real | `privado.destino_sugerido` única; unicidade com unidade nula | "Temas e especialidades" |
| I4 | Importante | CPF de quem nunca teve vínculo | Regras de descarte por caso; prazos com o jurídico antes de dados reais | "CPF e LGPD" |
| S1 | Sugestão | Retomar de onde parou | Última etapa guardada | "Fluxo da implantação" |
| S2 | Sugestão | Resumo com indicadores | Resumo clicável na etapa 7 | Etapa 7 |
| S3 | Sugestão | Tirar antecipações da 2.5b2 | Etapas 4, 6 e 7, R5–R7 e revisão do lote marcados ou ajustados | "Fluxo"; "Decisões do Rafael"; "Pessoas e convites" |

#### Rastreabilidade da auditoria (A12)

O texto consolidado da auditoria não traz gravidade. A coluna "Gravidade" é **proposta do Claude**,
para o Codex confirmar.

| # | Apontamento | Gravidade (proposta) | Solução | Onde |
|---|---|---|---|---|
| A1 | Herança hierárquica operacional, nunca ascendente, lateral ou entre entidades; avaliar vínculo à chefia | Bloqueante | R9; `privado.atuacao` com `area_alcance`; D12 decidido: todos da caixa | "Decisões do Rafael" (R9); "Modelo de autorização" |
| A1 | Operações herdadas, respeitando as regras processuais | Importante | Lista de operações; mesmas regras da caixa subordinada | R9 |
| A2 | Separar visualizar, ler documentos, atuar e administrar | Bloqueante | Matriz de permissões; três funções no banco | "Modelo de autorização"; "Banco" |
| A2 | Herança não concede administração, permissões, assinatura por terceiros, sigilosos, competências da diretoria | Bloqueante | Lista "a herança nunca concede"; `responder` fora da herança | "Modelo de autorização" |
| A2 | Olhinho e acompanhamento só consulta; monitor só monitora | Importante | Matriz | "Modelo de autorização" |
| A3 | Seletor em três grupos, várias lotações, caixa sempre visível, aviso de não salvo, duas abas, troca sem recebimento | Importante | Seção própria | "Seletor de lotações" |
| A4 | Autorização centralizada, revisão de todas as funções, perfil de origem × caixa de atuação, validação por requisição, RLS, registro completo | Bloqueante | `perfil_vigente` + `atuacao`; lista de funções; cabeçalho; registro com origem | "Banco" |
| A5 | `area_alcance` sem perfis por subordinada; transações, ciclos, concorrência, índices, transferências e desativações | Bloqueante | Gatilho com trava, recálculo da subárvore, junção com `ativa`, índices | "Banco" |
| A5 | Impacto antes da confirmação | Importante | Antes de soltar e antes de salvar, mais Desfazer (sem janela extra, pela diretriz) | "Banco"; "A diretriz aplicada" |
| A5 | Desempenho com milhares de usuários e hierarquias extensas | Importante | Cenário na 2.3.2 com RLS e `EXPLAIN` no CI | "Banco" |
| A6 | Fonte única, migração sem contradição, destino válido, substituto ao desativar, acompanhamento sem atuação | Importante | `tema_destino` única; `especialidade_id` sem efeito; sugestão na etapa 5; substituto obrigatório | "Temas e especialidades" |
| A7 | CPF: necessidade, base legal, cifra, HMAC, máscara, consulta auditada, sem logs, rotação, retenção, isolamento | Bloqueante | Seção própria; D13 | "CPF e LGPD" |
| A8 | `a_convidar`, revisão, lote transacional e idempotente, 72 h, revogação, conta existente, D9, quem concede, sem autoconcessão, confirmação do administrador, titularidade do e-mail | Bloqueante | Seção própria | "Pessoas e convites em lote" |
| A9 | Sete etapas, salvar e continuar, voltar, pendências, testar permissões, ativação revalidada no banco | Importante | Fluxo com gravação por ação e pendências; etapa 6 com "onde atua"; ativação transacional | "Fluxo da implantação" |
| A10 | Preservar suspensão, último administrador, separação equipe × cliente, registro, recuperação, MFA da equipe, D7, "ver como" | Importante | Sem mudança | "Decisões de segurança anteriores" |
| A11 | Testes de banco, unidade, E2E e concorrência; subdivisão | Importante | Tabela de testes; 2.5b1 funil / 2.5b2 cliente | "Entregas"; "Testes" |
| A12 | Tabela de rastreabilidade | — | Esta tabela | — |

**Pendentes:** D11, fora da 2.5b1 (D8, D9, D10, D12 e D13 decididos em 21/12/2026). Base legal e prazo de guarda do CPF (jurídico, via D13).
Conferência das seções do manual online do SEI, que recusou leitura automatizada (o Rafael cola os
trechos quando necessário).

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
- ~~Organograma gráfico.~~ Entra na v6 (2.5b1).
- Administração da unidade (D3b).
- Mudar sigla.
- Classificação por especialidade (ML).
- Convite por e-mail (D1a): volta como decisão D8 da v6, antes da produção.

### Entrega

Este plano vai em PR de rascunho só de documentação. Depois da nova revisão do Codex e da
aprovação do Rafael (D1–D6), vêm 2.5a, 2.5b e 2.5c, cada uma com PR em rascunho, CI verde e
auditoria. Nada vai ao Supabase hospedado sem aprovação. A migração e a configuração na Netlify
(variáveis, MFA) de cada parte são guiadas para o Rafael fazer depois do merge.
