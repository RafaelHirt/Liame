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

## Fase 2.2 · Ferramentas da área (plano, aguardando aprovação)

Fecha o "motor do SEI" antes da IA (Fase 3). Sugestão do Codex na revisão da Fase 2.1, aceita
pelo Rafael em 20/12/2026. Segue a lógica do SEI (`docs/sei-referencia.md`, seção 11) com o
visual do Liame. Tudo é da **área em que se está** (perfil em uso), como na 2.1, e nada passa
de uma entidade para outra.

### O que entra

1. **Modelos de documento** (texto padrão do SEI).
   - Biblioteca de modelos de despacho e de ofício de resposta: da entidade (cadastrados pela
     administração, valem para todas as áreas) e da área (só para ela).
   - Campos automáticos preenchidos ao usar: NUP, órgão, nº do documento recebido, assunto,
     prazo, unidade, área, nome de quem assina e data de hoje.
   - Usar um modelo só preenche a minuta (rascunho); nada é finalizado nem enviado sozinho.
     Substitui o texto de resposta fixo de hoje.
   - Modelo não faz parte dos autos: pode ser editado ou desativado por quem o criou (a área ou
     a administração), com registro de quem alterou e quando. Orientação visível: modelo não leva
     dado pessoal.
2. **Marcadores** (SEI 3.x).
   - Cada área cria os seus (nome e cor) e marca processos, com um texto curto opcional.
   - Só a área vê os próprios marcadores. Filtro por marcador no Controle de Processos.
   - Pôr, trocar ou tirar um marcador fica num histórico próprio do marcador (imutável), fora
     do andamento do processo, como no SEI.
3. **Anotação** (SEI 4.5) — *decisão do Rafael, ver abaixo*.
   - Recado interno da área sobre o processo, fora dos autos, com opção de prioridade. Só a
     área vê. Aparece no Controle de Processos como alerta.
4. **Relacionar processos** (SEI 6.3).
   - Liga dois processos da mesma entidade nos dois sentidos, sem hierarquia (ex.: um ofício
     que reitera outro). Quem relaciona é uma área com o processo aberto.
   - Pode ser desfeito. Relacionar e desfazer ficam no andamento dos dois processos; o vínculo
     desfeito continua registrado (nada é apagado).
   - Na tela do processo, o relacionado aparece com NUP, assunto e situação só para quem pode
     ver aquele processo; para os demais, só o NUP e "sem acesso".
5. **Acompanhamento especial** (SEI 6.4).
   - A área guarda numa lista própria processos que quer seguir depois que saíram dela, em
     grupos, com observação. A tela mostra onde cada um está, prazo e retornos.
   - Só processos que a área já pode ver: não amplia acesso nem dá leitura de conteúdo.
   - Não entra no andamento do processo (como no SEI).
6. **Listas pela área em uso** (pendência aceita provisoriamente na 2.1).
   - Hoje o banco libera os metadados pela soma de todos os perfis da pessoa; as telas já
     filtram pela área em uso, mas a regra fica só na tela.
   - Na 2.2 as listas (Controle, Pesquisa, Retorno programado, Acompanhamento) passam a ser
     filtradas no banco pelo perfil em uso, como já acontece com o conteúdo dos documentos.

### Fica para depois

- **Anexar processos** (junção permanente, SEI 6.3): é irreversível; melhor decidir com o uso
  real — *decisão do Rafael*.
- Sobrestar, blocos internos, operações em lote e nível de acesso sigiloso.
- Assinatura eletrônica (gov.br ou provedor como DocuSign/Clicksign): fase própria depois da 3,
  porque envia documentos para fora do Liame.

### Banco (modelo de dados: precisa de OK)

- Tabelas novas, todas com `entidade_id`, RLS e escrita só por funções (RPC):
  - `modelo_documento` (entidade ou área, tipo, nome, texto, ativo, quem e quando alterou);
  - `marcador` (área, nome, cor, ativo), `processo_marcador` (estado atual por área) e
    `marcador_evento` (histórico imutável);
  - `anotacao` (área, processo, texto, prioridade; editável pela área, fora dos autos), se
    aprovada;
  - `processo_relacionado` (par de processos sem ordem, quem relacionou, quando, desfeito
    em/por; nunca apagado);
  - `acompanhamento` (área, processo, grupo, observação).
- `acao_andamento` + `relacionado`, `relacionamento_desfeito`.
- Funções novas recebem a área em que se está (`p_perfil`) e conferem se o perfil é dela.
- Listas pela área em uso: funções de leitura com `p_perfil` (como `minutas` e
  `ler_documento`), usando `privado.perfil_ve_processo`.
- Migrações novas; as já mergeadas não são editadas.

### Testes

- Banco: cada regra e cada recusa (área errada, outra entidade, processo sem acesso,
  marcador/anotação/modelo de outra área, relacionamento duplicado ou consigo mesmo,
  histórico imutável), e isolamento entre entidades.
- E2E: usar modelo na minuta, marcar e filtrar, anotar, relacionar e desfazer, acompanhar.
- Seed fictício ganha modelos, marcadores, um par de processos relacionados e acompanhamentos.

### Decisões para o Rafael

1. **Anotação** (recado interno da área) entra na 2.2? Recomendação: sim; é pequena e muito
   usada no SEI.
2. **Anexar processos** entra agora? Recomendação: não; relacionar cobre a reiteração de
   ofícios e é reversível.
3. **Modelos:** da entidade e da área, ou só da entidade? Recomendação: os dois.

