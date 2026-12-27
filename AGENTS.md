# Liame — instruções para agentes (Claude Code e Codex)

> Este arquivo e o `AGENTS.md` têm o MESMO conteúdo. Ao alterar um, altere o outro no mesmo commit.

## Visão do produto

O Liame é um SaaS de tramitação formal de demandas entre o **Ente Público** (ex.: Secretaria de
Saúde) e as **entidades gestoras** (OS, fundações) que administram **unidades** (hospitais, UPAs).

- **Hierarquia (lógica do SEI):** `ENTIDADE/UNIDADE/ÁREA`, ex.: `HMTJ/HEAL/GEMOD`. Qualquer área
  tramita para qualquer outra, inclusive de outra unidade da mesma entidade.
- **Entrada:** o Ente Público envia ofício, notificação ou solicitação pelo portal ou pelo e-mail
  dedicado da entidade. A IA lê e extrai: número, órgão de origem, assunto, OBJETO, prazo (dias
  corridos ou úteis), itens pedidos, unidade, área demandante e risco (glosa, desconto, tomada de
  contas especial). **Um humano revisa os campos antes de autuar.**
- **Autuação:** número próprio `LIA-AAAA.NNNNNN`. Encaminhamento SIMULTÂNEO: área demandante →
  *providências*; diretoria da unidade e GAS → *conhecimento*.
- **Processo:** árvore de documentos, despacho, tramitar (várias áreas ao mesmo tempo), concluir
  na área (se nenhuma outra área tiver o processo aberto, volta para a diretoria da unidade),
  responder ao Ente Público. Histórico imutável (quem, quando, o quê).
- **Assistente de IA:** encontra processos anteriores parecidos e gera rascunho de resposta.
  **A área SEMPRE revisa e envia. A IA nunca envia nada sozinha.**
- **Machine Learning:** cada resposta aprovada vira exemplo (tema, área, texto final). Embeddings
  (pgvector) para buscar respostas parecidas e sugerir a área. Correções da área (troca da área
  sugerida, edição do rascunho) são gravadas como feedback. **Dados de uma entidade nunca são
  usados para outra.**
- **Monitor da Liame:** usuário da equipe Liame com acesso às unidades que acompanha. Huddle
  diária: vencidos, vencendo em até 3 dias, parados há 4+ dias, pauta gerada, registro de cobrança
  no histórico do processo.
- **Painel da diretoria:** abertos, vencidos, % respondido no prazo, tempo médio de resposta, onde
  está parado (por unidade e área), por órgão de origem, status de cada processo, exportação PDF.
- **Rapidez e poucos cliques (ouvido de usuários, 25/12/2026):** sistema lento é abandonado ou
  usado só por obrigação. Toda tela nova é pensada em cliques e tempo: a tarefa comum no menor
  número de cliques, resposta visível ao clique na hora (botão muda, "Salvando…", carregamento
  parcial), nada de etapa extra, consultas ao banco em paralelo e só do que a tela mostra. Medir
  antes de dizer que está rápido (pacote F do plano de melhorias).
- **Padrão visual (pacote UX, 25/12/2026):** fonte Manrope e paleta verde do protótipo do Figma
  (tokens em `globals.css`) em todo o sistema, inclusive no Ambiente Liame. Pouco texto na tela:
  avisos viram contadores ou selos, sem faixas de frase solta. Menu lateral enxuto (Processos com
  abas; a Pesquisa fica na busca do topo) e recolhível.

## Diretriz fundamental: o SEI é a referência processual (Rafael, 21/12/2026)

O SEI é a **principal referência funcional e processual** do Liame. É um sistema consolidado,
usado há mais de uma década por muitos órgãos públicos. Sua lógica deve ser estudada e entendida
antes de criarmos regras próprias.

O objetivo do Liame é uma experiência moderna, intuitiva, rápida e adequada às entidades de saúde,
**preservando a lógica processual consolidada do SEI**:
- um servidor que já usa o SEI deve pensar: "eu já sei usar isso, só que aqui é muito mais fácil";
- um diretor deve pensar: "finalmente consigo saber o que está acontecendo na minha instituição".

**Fontes:**
- [Manual oficial do SEI](https://manuais.processoeletronico.gov.br/pt-br/latest/SEI/index.html).
  O site recusa leitura automatizada (HTTP 403). Quando um agente precisar de uma seção, pede o
  trecho ao Rafael.
- Resumo do Manual do Usuário 2.5.1, enviado pelo Rafael: `docs/sei-referencia.md`.
- Comparativo do que o Liame faz hoje: `docs/COMPARATIVO-SEI-LIAME.md`.

**Princípios do produto:**
1. **SEI como referência processual:** preservar a lógica que os servidores já conhecem.
2. **Usabilidade moderna:** menos cliques, aprendizado fácil.
3. **Segurança nos bastidores:** o sistema protege os dados sem interromper o usuário.
4. **Gestão como diferencial:** diretores e monitores acompanham e cobram os processos.

**Regras permanentes de desenvolvimento:**
1. Antes de planejar qualquer funcionalidade processual, consultar a seção correspondente do
   manual oficial do SEI e citá-la no plano.
2. Preservar a lógica de tramitação, criação de documentos, recebimento, atribuição, conclusão,
   reabertura, ciência, retorno programado e demais operações consolidadas.
3. Toda divergência funcional relevante em relação ao SEI é identificada, justificada e levada ao
   Rafael para decisão **antes** da implementação.
4. Não acrescentar bloqueios, confirmações, justificativas, permissões ou etapas sem necessidade
   concreta.
5. Preferir **alertas informativos** quando a situação não compromete a segurança, a integridade
   dos documentos ou uma obrigação legal.
6. Implementar os controles de segurança de preferência nos bastidores (banco, RLS, registro),
   preservando a fluidez.
7. Preservar o isolamento entre entidades, a LGPD, a autenticidade dos documentos e a
   rastreabilidade das operações.
8. Velocidade e simplicidade são requisitos do produto.
9. Melhorias visuais e de usabilidade são bem-vindas, desde que preservem a lógica processual.
10. Quando algo não existe no SEI, investigar por quê antes de propor. A ausência também pode ser
    uma decisão consciente de produto.

**Segurança × burocracia.** Bloquear é para o que compromete:
- o isolamento entre entidades;
- a integridade de documento definitivo;
- obrigação legal;
- a identidade na assinatura.

O resto vira alerta. Exemplos:

| Situação | Comportamento |
|---|---|
| Encaminhar processo | Escolher o destino e enviar |
| Processo vencido | Alertar e permitir a tramitação |
| Trocar de caixa | Um clique |
| Elaborar despacho | Abrir o editor direto |
| Processo atribuído a um colega | Quem tem competência atua |
| Prazo interno depois do prazo do órgão | Alertar |
| Abrir processo | Registrar o recebimento automaticamente |
| Dados de outra entidade sem autorização | Bloquear |
| Alterar documento definitivo | Bloquear |
| Assinar documento | Confirmar a identidade conforme a regra de assinatura |

**Onde o Liame é deliberadamente diferente do SEI:**
- implantação guiada em sete etapas;
- organograma visual;
- **autoridade operacional hierárquica descendente automática**;
- alertas de prazo e acompanhamento preventivo;
- painel executivo da diretoria;
- monitor Liame com huddles;
- IA que lê, classifica e sugere encaminhamento (a pessoa sempre confirma);
- recebimento de ofícios integrado (futuro);
- visão consolidada da entidade.

**Decisão do Rafael sobre hierarquia.** Quem tem autoridade operacional sobre uma caixa atua nas
caixas subordinadas, inclusive para criar documentos, encaminhar e movimentar processos, sem
cadastrar permissões em cada subordinada. É uma melhoria deliberada sobre o modelo de permissões do
SEI. **Não criar camada de autorização por cargo nem exigir configuração adicional sem aprovação
do Rafael.**

## Referências no repositório

- `docs/prototipo/index.html` — **protótipo aprovado** (HTML único, dados fictícios). Define telas,
  fluxos, vocabulário e visual. A versão real segue essa lógica. Prints em `docs/prototipo/telas/`.
  Abrir: `python3 -m http.server 3915 --directory docs/prototipo` → http://127.0.0.1:3915
- `legacy/demo/` — MVP estático anterior (numeração `PR-NNNN`, sem hierarquia de áreas). Fica como
  demo legada até a Fase 4; não evoluir.
- **Tramitação segue a lógica do SEI** (processo com número próprio, árvore de documentos,
  despacho, envio para várias unidades, manter aberto na área, concluir na área, ciência,
  recebimento, atribuição, retorno programado, minuta). Resumo das regras do manual em
  `docs/sei-referencia.md`; comparativo em `docs/COMPARATIVO-SEI-LIAME.md`; ver "Diretriz fundamental" acima.
- **Visual é padrão próprio do Liame** (tokens em `src/app/globals.css`, componentes em
  `src/components/ui.tsx`). O protótipo define fluxo e vocabulário, não pixel a pixel.

## Stack

- Next.js (App Router) + TypeScript estrito + Tailwind. Deploy no Netlify (`netlify.toml`: build
  `npm run build`, publish `.next`, Node 22; variáveis `NEXT_PUBLIC_SUPABASE_*` no painel).
- Supabase: Postgres, Auth, Storage (PDFs originais), pgvector. **RLS em TODAS as tabelas.**
  Multi-tenant por entidade: toda tabela de negócio tem `entidade_id` e política RLS.
- IA: API da Anthropic (Claude) para leitura, classificação e rascunho, com saída JSON validada
  por schema (zod). Embeddings para busca semântica. **Chaves só no servidor.**
- PDFs: extração de texto; se for imagem, OCR. Original sempre guardado no Storage.
- Testes: Vitest (unidade) e Playwright (fluxos principais). Lint e typecheck no CI.
- Repositório e CI: GitHub (`RafaelHirt/liame`) + GitHub Actions (`.github/workflows/ci.yml`),
  um Pull Request por fase.
- Next.js 16: `middleware` virou `src/proxy.ts`; Cache Components ligado, então todo dado por
  requisição (cookies, sessão, banco) fica dentro de `<Suspense>`. Antes de usar uma API do Next,
  ler `node_modules/next/dist/docs/`.

## Comandos

| Ação | Comando |
|---|---|
| Instalar | `npm ci` |
| Banco local (Docker) | `npx supabase start` (aplica `supabase/migrations/` e `supabase/seed.sql`) |
| Banco local sem Docker | `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres npm run db:reset:local` (Postgres puro + dublê do Auth; cria o banco `liame_test`) |
| Desenvolvimento | `cp .env.example .env.local` → preencher → `npm run dev` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Testes de unidade | `npm test` |
| Testes de banco (RLS) | `DATABASE_URL=... npm run test:db` |
| Build | `npm run build` |
| Testes de fluxo | `npm run build && npm run e2e` (com `E2E_SUPABASE=1` e Supabase rodando, roda todos) |

Usuários do seed (FICTÍCIOS, só local): `marta@hmtj.liame.test` (admin HMTJ, e também na área HMTJ/DIREX),
`carlos@hmtj.liame.test` (diretor HEAL, na diretoria HMTJ/HEAL/DIR), `juliana@hmtj.liame.test` (área HMTJ/HEAL/GEMOD),
`roberto@hmtj.liame.test` (área HMTJ/HEAL/GEFIN), `bianca@liame.test` (monitora),
`cofin@ses.liame.test` (Ente Público SES/COFIN), `helena@faur.liame.test` (admin de outra entidade),
`implantacao@liame.test` (equipe Liame; exige segundo fator, ver README).
Senha de todos: `LiameDemo2026`.

## Convenções

- Interface em português do Brasil; datas `dd/mm/aaaa`; fuso `America/Sao_Paulo` (armazenar em
  UTC, exibir no fuso).
- Vocabulário do protótipo: demanda, processo, autuar, tramitar, despacho, ciência/conhecimento,
  providências, concluir na área, responder ao órgão, huddle, cobrança.
- Código em inglês ou português de forma consistente por módulo; termos de domínio em português
  (`entidade`, `unidade`, `area`, `processo`, `tramitacao`, `andamento`).
- Toda mudança de banco por migração versionada; nunca alterar migração já mergeada.
- Toda tabela nova: `entidade_id`, RLS, políticas por papel e teste em `tests/db/`. O teste
  "toda tabela do schema public tem RLS" falha se esquecer.
- Funções auxiliares de acesso ficam no schema `privado` (não exposto pela API).
- Nada é apagado na estrutura: desativa-se (`ativa`/`ativo`).
- Acesso do monitor da Liame: só às unidades atribuídas em `monitor_unidade` (e às áreas do nível
  da entidade), e só com perfil ativo. Toda tabela nova que tiver `unidade_id` deve seguir essa
  regra (`privado.entidades_acesso_pleno()` / `privado.unidades_monitoradas()`).
- Perfil coerente: a área do perfil pertence à unidade do perfil; perfil ativo só em área e
  unidade ativas. Área/unidade com perfis ativos não é desativada: transfere-se antes (é assim
  que se troca uma diretoria). `vw_area.disponivel` = área e unidade ativas.
- Caminho `ENTIDADE/UNIDADE/AREA`: fonte oficial é a view `vw_area`.
- Tramitação (Fase 2): leitura pelo RLS (`privado.pode_ver_processo`); **toda escrita** de
  processo, documento, andamento e áreas passa pelas funções `public.autuar`, `tramitar`,
  `despachar`, `concluir_na_area`, `responder`, `redistribuir_processos` e, na Fase 2.1,
  `receber`, `atribuir`, `reabrir`, `prorrogar_retorno`, `cancelar_retorno` e as de rascunho, que validam o
  perfil atuante e gravam o andamento na mesma transação. `authenticated` não tem
  INSERT/UPDATE nessas tabelas.
- Listas e contagens: filtrar, ordenar, paginar e contar **no banco** (PostgREST `range`,
  `count`, views). Nunca buscar tudo e filtrar no servidor: a API corta em `max_rows` (1000).
- Texto de documento (LGPD): `authenticated` lê de `documento` só as colunas de metadados. O
  conteúdo sai apenas por `public.ler_documento(processo, documento)`, que grava
  `acesso_documento` na mesma transação. Nunca copiar trecho do texto para andamento, título,
  log ou outra coluna legível.
- Quem vê um processo: admin da entidade (todos); diretor (a sua unidade; sem unidade = toda a
  entidade); diretor/área (onde a sua área participa ou participou, inclusive a área que autuou);
  monitor (unidades que acompanha). Ente público: nada, por enquanto.
- Lógica do SEI (Fase 2.1): quem age é a **área em que o usuário está** (perfil escolhido em
  "Área em que estou", parâmetro `?como=`), nunca o papel. Admin/diretor sem área só consultam.
  - Controle de Processos (`/processos`) = processos abertos na área, em Recebidos e Gerados;
    em vermelho os não visualizados. Abrir o processo na área = `receber` (fica no andamento).
    Ninguém tem "caixa de tudo": a visão da entidade é a Pesquisa (`/pesquisa`).
  - Enviar (`tramitar`) e despacho: só com o processo aberto na área (enviar exige
    providências). Sem "manter aberto", enviar conclui na área de origem.
  - Recebimento ≠ ciência: abrir o processo na área só tira o vermelho (`recebido`); ciência é
    ato formal da área com conhecimento. Nova passagem (reabrir, chegar de novo, conhecimento que
    vira providências) volta em vermelho e sem atribuição.
  - Atribuição: uma pessoa da área por vez, só depois de recebido; cai quando o processo sai da
    área e quando a pessoa deixa a área (perfil desativado ou transferido), com registro.
  - Histórico de passagens: `processo_area` é o estado atual; cada entrada, recebimento,
    atribuição e saída fica em `evento_area` (imutável, por trigger, com `ciclo`). Não
    sobrescrever passagens anteriores.
  - Retorno programado (`retorno_programado`): quem envia dá uma data; o destino só conclui ou
    envia a terceiros se devolver a quem pediu ou mantiver aberto. Quem deu o prazo prorroga ou
    cancela (`/retornos`). Cada retorno é independente (devolver cumpre só o próprio); sem
    ciclos (`retorno_circular`); nunca sobrescrito. Área/unidade com retorno pendente não é
    desativada; a redistribuição transfere ou cancela cada retorno com registro no andamento,
    sem criar retorno circular (motivo `redistribuicao_ciclo`): primeiro cancela as
    autocobranças, depois avalia duplicidade e ciclo entre os restantes, preservando os prazos
    válidos. A área origem ou destino de um
    retorno pendente vê o processo (metadados, prorrogar, cancelar) mesmo sem ter passado por
    ele; o conteúdo continua restrito. O prazo do órgão não muda com os prazos internos.
  - Concluir na área fecha a linha; sem providências abertas, volta para quem responde.
    **Só a diretoria da unidade responde ao órgão** (`responder`), ou a caixa máxima enquanto a
    diretoria estiver sem pessoas habilitadas (`privado.caixa_que_responde`, regra única usada por
    concluir, minuta e resposta; a tela lê `competencia_resposta`). Com providências abertas em
    outras áreas ou retornos pendentes, só com justificativa (conclusão excepcional): a
    justificativa vira despacho nos autos e as pendências encerradas ficam no andamento. Área com conhecimento "registra ciência". Área por onde o processo passou pode
    `reabrir`.
  - Conteúdo dos documentos: só pela área em que se está (`ler_documento(processo, documento,
    perfil)`), se o processo passou por ela; não soma as áreas da pessoa. Recusa com
    `conteudo_restrito`, sem registrar acesso. Os demais que veem o processo veem metadados e
    andamento.
  - Monitor da Liame: consulta (unidades atribuídas) responsáveis, prazos, andamento,
    passagens, não visualizados e retornos; não lê o conteúdo nem age. Acesso ao texto só com
    autorização específica (a definir).
  - Rascunho (minuta) é o único texto editável: da área autora, até ser finalizado (vira
    documento imutável) ou excluído (a exclusão fica no andamento, sem o texto). Leitura só por
    `minutas(perfil, processo)`; escrita só por `salvar_rascunho`, `finalizar_despacho`,
    `excluir_rascunho`, `responder`. Toda operação confere juntas a identidade (`id`) e a
    `versao` da minuta aberta na tela (obrigatória para minuta existente; ambas nulas = não
    havia minuta), senão `minuta_alterada`. Finalizar é uma transação só: o despacho leva o
    texto enviado, em nome de quem finaliza, nunca o texto gravado por outra pessoa. Na tela,
    id, versão e texto da minuta são fixados quando o painel abre, e o formulário recomeça ao
    trocar de área ou de processo.
  - Migração que já entrou na `main` não é editada: correção vai numa migração nova, com
    `create or replace` (ex.: `20261221120000_retorno_trava_processo.sql`).
  - Concorrência: funções que alteram um registro ligado ao processo (ex.: retorno) travam o
    processo primeiro e só então releem o registro com trava, para não agir sobre um retrato antigo.
  - Migração de dados existentes: nunca inventar autor ou data (ex.: recebimento sem registro
    fica nulo).
  - Metadados (assunto, objeto, título) podem conter dados pessoais: não usar para dados
    sensíveis além do necessário; cuidado ao exibir na Pesquisa e em exportações. O formulário
    de Iniciar processo mostra essa orientação (testid `orientacao-dados-pessoais`).
- Perfil em uso no banco (Fase 2.2): o app manda o perfil escolhido no cabeçalho `x-liame-perfil`
  (`criarClienteServidor(perfilId)`); `privado.perfil_em_uso()` só o aceita se for da pessoa e
  ativo. Leitura (RLS, views, contagens) vale **só para esse perfil**, não para a soma dos perfis;
  sem cabeçalho, quem tem mais de um perfil não vê nada (fail-closed). Toda função que recebe
  `p_perfil` passa por `privado.perfil_atuante`, que exige `p_perfil = perfil_em_uso()`, em leitura
  e escrita: sem cabeçalho (com vários perfis) = `perfil_nao_selecionado`; outro perfil no
  cabeçalho = `perfil_divergente`. Toda leitura de processo no app passa o perfil em uso; Pesquisa
  e processo aceitam também perfis de consulta (`perfilDeLeitura`: administração por padrão).
  Links internos levam sempre o perfil resolvido (`?como=<perfil>`): navegar nunca troca a área.
- Listas: o PostgREST corta em 1.000 linhas. Nada de trazer "todos" para filtrar no app: filtro,
  contagem e paginação no banco (`count: "exact"` + `range`, ordem estável com desempate). Dados
  auxiliares (marcações, anotações) só dos processos da página (`p_processos uuid[]`, até 200),
  com **uma linha por processo** (vários itens agrupados em JSON), para que o limite de linhas
  nunca corte itens de um processo.
- Ferramentas da área (Fase 2.2), sem leitura direta das tabelas (só funções com o perfil em uso,
  que conferem a visibilidade a cada consulta, inclusive contagens):
  - Modelos (`modelo_documento` + `modelo_documento_versao` imutável): da entidade (gerido pela
    administração) ou da área. Alterar cria versão nova (`modelo_alterado` se outra pessoa gravou
    antes). Campos automáticos de lista fechada (`variavel_invalida`); `aplicar_modelo` só
    preenche, quem elabora decide (inserir no cursor, substituir com confirmação, cancelar).
    Minuta e documento guardam o próprio texto e, opcionalmente, `modelo_versao_id`.
  - Marcadores: da área, paleta fixa, sempre com o nome. Chave composta (marcador, área) nas
    marcações; desativar tira as marcações com evento; `marcador_evento` imutável guarda nome e cor.
    Concorrência: marcar/desmarcar travam a linha do marcador `for share`; alterar/desativar,
    `for update` (`privado.marcador_da_area`), e `ativo` é conferido depois da trava. Teste com
    duas conexões reais em `tests/db/concorrencia.test.ts` (commit e limpeza próprios).
  - Anotação: uma por área e processo, fora dos autos, com `versao` (`anotacao_alterada`). Nunca no
    andamento nem para outras áreas ou o monitor. Orientar a não registrar dados pessoais.
  - Relacionar: o perfil em uso vê os dois processos e tem o de origem aberto na área; mesma
    entidade por FK; par ordenado e índice único do vínculo ativo; registra no andamento dos dois;
    desfazer só marca a data (nunca apaga). Sem acesso ao outro, só o NUP e `com_acesso = false`
    (ids, data e área do vínculo vêm nulos). O andamento (visível a quem vê cada processo) guarda
    só o NUP do outro: data, autor e área do evento são auditoria do próprio processo e ficam;
    id do vínculo e dados do outro processo não entram no `detalhe`.
  - Acompanhamento especial: por área, com `grupo_acompanhamento`; não amplia acesso (some quando
    a área deixa de ver o processo).
  - Funções `returns table` em plpgsql usam `#variable_conflict use_column`.
- Usabilidade (Fase 2.3):
  - Próxima ação: regra pura em `src/lib/proxima-acao.ts` (tabela de precedência do PLANO, a
    primeira condição verdadeira decide). Só muda o destaque do botão; o banco revalida tudo.
  - Assumir (`assumir_processo`) ≠ atribuir/reatribuir (`atribuir`): assumir só com a linha da área
    sem responsável, trava o processo e relê a linha depois da trava (`ja_atribuido` com o nome de
    quem assumiu em `detail`); nunca sobrescreve. Teste com duas sessões em `concorrencia.test.ts`.
  - Contadores do Início (`pendencias_da_area`) e lista (`pendencias`, mesmo filtro): área do
    perfil validado, datas por `privado.hoje()`, prazo do órgão e prazo de devolução nunca se
    misturam. Alertas do Controle e da Pesquisa usam a mesma divisão (vencidos < hoje; vencem hoje;
    próximos 3 dias). Vermelho só para atraso; quem a área ainda não abriu é "Novo na área" (info).
  - "Parado na área" = `parado_desde` (entrada do ciclo atual em `evento_area`, nunca só
    `aberta_em`, que não se renova quando o ciclo muda com a linha aberta; ou último ato relevante
    da própria área, lista fechada em `privado.ato_relevante`); limiar de 4 dias corridos.
  - Busca por número: `nup_busca`/`numero_busca` (`privado.chave_busca`) e `chaveBusca` no app
    (`src/lib/busca.ts`) com a mesma tabela fixa, sem `lower()` nem configuração regional; os dois
    testes usam os mesmos exemplos (`tests/fixtures/chave-busca.json`). Chave vazia = ignorada.
  - Perfil da tela: cada página registra o perfil que resolveu (`RegistrarPerfil`); a busca do
    cabeçalho usa esse perfil (mesmo sem `?como=`), nunca o padrão da Pesquisa.
  - Encaminhar: a seleção de áreas é um estado próprio (`SeletorDestinos`), separado da busca; os
    ids vão por campos ocultos e as escolhidas ficam à vista, com remoção. Enter na busca de
    áreas nunca envia o formulário.
  - Vários retornos aguardados no mesmo processo: o mais próximo em destaque; o aviso de prazo
    considera todos (`aguardando_total`, `aguardando_apos_prazo`, uma linha por processo).
  - Links que abrem um processo levam `volta=<endereço de origem>`; o processo só aceita caminhos
    internos conhecidos (`voltaDoProcesso`), senão volta ao Controle com o perfil em uso.
  - Cartões e itens de lista inteiros clicáveis com link estendido (um ponto de foco por cartão) e
    `prefetch={false}`: abrir registra o recebimento, então passar o mouse não pode carregar.
  - Tema com contraste WCAG AA conferido em `src/lib/tema.test.ts`; texto base 15 px; selos ≥ 12 px.
- Caixa sem ninguém (`docs/PLANO-caixa-sem-ninguem.md`): caixa sem pessoa habilitada
  (`privado.areas_com_alguem`, que usa `perfil_vigente`) continua no organograma, mas não recebe.
  Todo envio (autuar, tramitar, concluir, ciência) passa por `privado.caixas_que_recebem` (trava,
  depois `resolver_caixas`): a própria caixa; senão sobe por `ligada_a_id` na mesma unidade até a
  diretoria; senão a caixa máxima (`unidade.caixa_maxima_id`/`entidade.caixa_maxima_id`, nula =
  Diretoria Executiva, troca por `definir_caixa_maxima`); senão fica na origem. Nunca "a primeira
  área com gente". O andamento guarda o retrato (`redirecionamentos`, `retornos_cumpridos`,
  `substituicao`); `processo_area.substitui_area_id` marca o recebido no lugar de outra caixa.
  Nada se move sozinho quando a caixa volta a ter alguém: o painel `/caixas` (`painel_caixas`)
  mostra, e mover é tramitar. Na tela, a caixa sem usuários habilitados aparece apagada e não pode
  ser escolhida (decisão do Rafael; selo "Sem usuários habilitados", com quem recebe por ela); só a
  devolução de retorno continua possível. A resolução automática fica para o que ninguém escolhe à
  mão (sugestão por tema, que marca quem recebe por ela; ciência automática; volta à diretoria ou à
  caixa máxima ao concluir) e como rede de segurança no banco. Caixa máxima: na implantação, a
  equipe escolhe; com a entidade ativa, só a administração; suspensa, ninguém. A coluna só muda por
  `definir_caixa_maxima`. O painel `/caixas` ("Caixas sem usuários habilitados") é da administração
  e das monitoras (nunca da equipe Liame), paginado no banco. Lotação (`perfil`) trava a área
  (`privado.trava_lotacao`) para não correr com um envio.
- Entrada simulada (`docs/PLANO-entrada-simulada.md` v2): caixa de entrada para testar o fluxo sem
  e-mail real. Desligada por padrão: só liga com `privado.configuracao` ('entrada_simulada' = true;
  o seed local liga; homologação hospedada só com OK do Rafael; produção nunca). Um protocolo
  central por entidade (decisão do Rafael): `entidade.caixa_protocolo_id`, uma caixa ativa do
  Corporativo (nula = Diretoria Executiva), troca só por `definir_caixa_protocolo` (mesmas
  permissões da caixa máxima, e só com a simulação ligada); a caixa efetiva segue `resolver_caixas`.
  Confere quem está lotado (com área não nula) na caixa efetiva do protocolo e a administração
  (`privado.pode_conferir_perfil`), sempre **pelo perfil em uso** (`privado.pode_conferir` usa
  `perfil_em_uso()`; nunca a soma dos perfis; `pode_conferir_perfil` nunca devolve NULL e o
  tratamento recusa tudo que não for `true`). As telas da Entrada levam `?como=` (inválido = recusa,
  nunca outro perfil); o menu mostra a Entrada só quando a tela está num perfil de `entrada_perfis`
  (`itemEntrada`) e conta as novas só por esse perfil (`contarNovas`). Seletores da caixa do
  protocolo e telas de simular somem com a simulação desligada (`entrada_simulada_ligada`). Limites
  da mensagem iguais aos do Iniciar processo (assunto 200, número 80); filtro por unidade
  (`p_unidade`/`p_sem_unidade`).
  `mensagem_entrada` guarda o original imutável (sem delete; tratar só a partir de 'nova', com
  `for update`); abrir (`abrir_mensagem`) registra em `acesso_mensagem`. A lista (`entrada`) não traz
  o texto; links com `prefetch={false}`. Iniciar é `autuar_mensagem` (chama `autuar` com o texto e a
  data da mensagem, marca 'iniciada' na mesma transação); "Não é processo" é um clique no motivo
  (`marcar_nao_processo`); `mensagem_id` presente e inválido é recusado. Simular envio: administração
  (`/entrada/simular`) ou equipe (`/liame/entidades/[id]/simular`, sem ver a Entrada), aviso fixo de
  dados fictícios, sem confirmação. O processo mostra a mensagem de origem só a quem confere
  (`mensagem_do_processo`).
- Troca de usuário (`docs/PLANO-troca-de-usuario.md` v4): só homologação, desligada por padrão
  (`privado.configuracao` 'troca_de_usuario' = true; o seed local NÃO liga; homologação hospedada só
  com OK do Rafael; produção nunca: a Edge Function `trocar-usuario` recusa fora do projeto de
  homologação e do Supabase local, e não está no workflow de publicação). A equipe (aal2) marca
  contas `.liame.test` de uma entidade (`privado.conta_ficticia`, `marcar_conta_de_teste`) e entra
  como elas em um clique; a sessão de teste dura 8 h absolutas (`privado.sessao_teste`). O
  `session_id` do token é a fonte da verdade (`privado.avaliar_sessao`, regras a–d): conta marcada só
  vale numa sessão registrada da sessão de teste atual e vigente; a equipe fica recusada enquanto o
  teste está aberto. `gancho.antes_da_requisicao` (pgrst.db_pre_request) barra toda requisição da
  API com hint `sessao_teste_encerrada`; Storage tem a policy restritiva `sessao_de_teste`, e
  `e_equipe_liame`/`perfil_vigente`/`entidades_acesso_pleno`/`unidades_monitoradas` também conferem
  `privado.sessao_permitida()`. A regra (b) também exige a sessão no Auth e o destino inteiro
  (`destino_de_teste`): sair localmente revoga na hora, mesmo se o encerramento falhar. Encerrar é
  idempotente (`troca_encerrar` devolve o estado; falha nunca vira sucesso); `limpar_sessoes_teste`
  fecha as que já não valem e apaga no Auth as sessões dos testes encerrados. Marcar/cadastrar perfil
  usam `privado.trava_identidade`; marcar ou desmarcar (só quando muda de fato: a função é
  idempotente e devolve se mudou) apaga as sessões anteriores da conta. Regra (d): toda sessão com
  `session_id` só vale se ainda existir em `auth.sessions` (hint `sessao_encerrada`; vale para todas as
  contas, na API e no Storage). `troca_registrar` trava primeiro a linha da sessão de origem em `auth.sessions` (a saída da equipe
  no meio da troca espera ou faz a troca ser recusada com `sem_sessao`) e confere que a sessão nova é
  da conta. `marcar_conta_de_teste` recusa parâmetros nulos. Ordem única de travas: toda operação que grava em
  `privado.sessao_teste` ou apaga em `auth.sessions` chama `privado.trava_troca()` antes de qualquer
  outra trava (evita deadlock entre trocar e voltar em duas abas). `privado.sessao_permitida()` guarda o
  resultado por consulta (GUC `liame.sessao_ok_*`, chave = início da consulta + claims), porque as
  funções de acesso a chamam linha a linha; sem isso, listas grandes ficavam 3x mais lentas. Quem muda a própria autorização e a checa de novo no mesmo comando usa
  `privado.avaliar_sessao()` direto. `mudar_situacao_entidade` também toma `trava_troca()` primeiro. A Edge
  Function só entrega tokens ao servidor Next.js (segredo `TROCA_TOKEN_SERVIDOR`, cabeçalho
  `x-liame-servidor`). Toda escrita numa sessão de teste vai para `privado.acao_teste`
  (pessoa real só na auditoria; a tela mostra a conta fictícia): **toda tabela nova de `public`
  precisa de `select privado.auditar_em_teste('public.<tabela>')` na migração** (o teste de banco
  confere o inventário). Sair é sempre `signOut({ scope: "local" })` (`sairDestaSessao`; convite
  idem): nunca o global, que derrubaria outra pessoa da equipe na mesma conta. Desligar o recurso, desativar a equipe, suspender a
  entidade ou desmarcar a conta encerram na hora. Conta marcada não entra pelo login com senha.
- Formulários (pacote A do `docs/PLANO-melhorias-homologacao.md`): erro do servidor nunca apaga o que
  foi digitado. Formulário com Server Action envia por `onSubmit` (`useEnvio` em
  `src/components/use-envio.ts`, já usado por `Formulario`, `FormLinha`, `confirmar-acao` e
  `ferramentas`), não por `<form action>`: o React limpa os campos depois de todo envio. Com
  `onSubmit`, `formAction` de botão é ignorado: a escolha do botão vai por `name`/`value` ou
  `data-*` (ex.: `data-minuta` nos painéis do processo). Um envio por vez (trava síncrona:
  `useTrava`) e campos travados durante o envio (`<Travado pendente>`), para nada digitado no
  meio do envio se perder na limpeza. Campo controlado pelo React (ex.: `CampoCnpj`) escuta o
  `reset` do formulário. Campo de senha é `CampoSenha` (olho; o
  botão fica fora do rótulo). A página do convite relê o link a cada mudança do "#" e desconecta a
  sessão aberta no navegador (`encerrarSessaoAnterior(token)`, `scope: "local"`) antes do
  formulário: o servidor confere o convite antes de desconectar, as leituras correm em fila e só a
  vigente PEDE a saída; se a saída falhar, o formulário não aparece. Limite assumido: saída já
  pedida se completa mesmo que outro link chegue no meio, e a tela seguinte avisa.
- Autuação (iniciar processo): exige área; sem área marcada, o processo fica na própria área
  (gerado, recebido e atribuído a quem iniciou). A diretoria ativa da unidade sempre recebe para conhecimento (com ou sem
  `recebe_ciencia`), salvo se já recebe para providências; demais áreas, só com `recebe_ciencia`.
- Ordem do histórico e dos documentos: `criado_em` e, no empate (mesma transação), `ordem`.
- Página do processo filtra pela entidade da sessão: endereço de outra entidade = não encontrado.
- "Responder ao órgão" registra e numera o ofício de resposta e conclui; **não envia nada** para
  fora do Liame (envio externo precisa de decisão do Rafael).
- Prazo: calculado na autuação e gravado. Corridos = recebimento + N, empurrado para o próximo
  dia útil; úteis = N dias úteis a partir do dia seguinte; `data_fixa` = data do ofício. Dia útil =
  seg–sex fora de `feriado` ativo (nacional ou da entidade).
- Área com providências abertas não é desativada; unidade com processos em aberto também não. Na
  troca de diretoria: transferir os perfis, `redistribuir_processos`, desativar a antiga.
- Documento e andamento são imutáveis (trigger + sem grant); texto do histórico é montado em
  `src/lib/andamento.ts` a partir de `acao` + `detalhe` (retrato gravado na hora).
- Abrir o texto de um documento registra `acesso_documento` antes de mostrar (`abrirDocumento`).
- Toda recusa do banco usa `hint` com mensagem em `src/lib/erros.ts` (o teste
  `erros.test.ts` falha se faltar).
- Uma fase = uma branch `claude/fase-N-<tema>` = um Pull Request com: o que mudou, como testar,
  prints das telas, testes passando.

## Regras (inegociáveis)

1. **LGPD:** documentos podem conter dados pessoais e de saúde. Sem dados reais em seed, logs ou
   prompts de teste. Registrar acesso a documentos. Nada de chaves no repositório (use
   `.env.example`).
2. **Imutabilidade:** histórico e documentos enviados não podem ser editados nem apagados, só
   complementados (garantir no banco, não só na interface).
3. **IA rastreável:** toda ação da IA entra no histórico como `Liame (IA)`, com o que foi sugerido.
4. **IA não envia:** nenhuma resposta sai para o Ente Público sem ação humana explícita.
5. **Isolamento:** um usuário de uma entidade nunca lê nem altera dados de outra; embeddings e
   exemplos de ML são filtrados por entidade.
6. **Parar e perguntar** antes de decisões difíceis de desfazer: modelo de dados central, troca de
   stack, qualquer coisa que envie e-mail ou dados para fora.

## Revisão (Codex)

O revisor lê este arquivo, revisa o PR contra `main` e entrega apontamentos marcados como
BLOQUEANTE, IMPORTANTE ou SUGESTÃO, na ordem: segurança/isolamento, LGPD, regras do produto,
casos de borda, testes, clareza. Veredito: APROVAR, APROVAR COM AJUSTES ou PEDIR MUDANÇAS.

Em toda funcionalidade processual, o revisor também confere a aderência ao SEI ("Diretriz
fundamental"): divergência sem justificativa e bloqueio, confirmação, justificativa ou etapa sem
necessidade concreta são apontamentos.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
