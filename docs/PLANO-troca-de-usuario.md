# Plano: trocar de usuário na homologação (v4)

Pedido do Rafael (23/12/2026): na homologação, clicar no próprio nome e passar para outro usuário
de teste, sem sair e entrar de novo a cada vez, para testar o fluxo entre áreas (protocolo →
área → diretoria) com rapidez.

## v4: o que mudou (reauditoria do Codex em b030c4c, PEDIR MUDANÇAS)

Nada muda para quem testa. Ajustes internos:

| Ponto | Mudança |
|---|---|
| B1 residual: origem da sessão | a checagem central decide pela **origem da sessão**, não pela marca atual da conta. Toda sessão criada por troca fica em `privado.sessao_teste_conta` (imutável, nunca apagada; desmarcar, encerrar ou vencer não remove nada). Regra: se o `session_id` do token está em `sessao_teste_conta`, a requisição só passa se ele for a `sessao_atual` de uma sessão de teste vigente com a conta ainda fictícia e a entidade não suspensa. Desmarcada a conta, a sessão assumida continua reconhecida como de troca e é recusada. Além disso, conta fictícia com sessão não registrada é recusada (B1 da v3) |
| B1 residual: sessão da equipe | ao começar, o `session_id` da equipe vai para `sessao_teste.sessao_equipe` na mesma transação. A checagem recusa para sempre esse `session_id` (sessão de teste vigente ou não). A volta é um novo login com segundo fator, que gera outra sessão |
| I1 cobertura | em vez de uma lista fixa de seis tabelas, um gatilho genérico (`privado.registra_acao_teste`, `after insert or update or delete`, por linha) em **todas as tabelas de `public` que recebem escrita**, incluindo `mensagem_entrada` ("Não é processo", iniciar processo) e `rascunho` (criar, salvar, excluir minuta). Leituras protegidas já geram linha em `acesso_documento` e `acesso_mensagem`. Teste de inventário: falha se uma tabela de `public` não tiver o gatilho e não estiver numa lista curta e justificada de exceções (só tabelas que nunca são escritas por usuário, como `cargo_padrao`) |
| I2 revogação individual | o bloqueio imediato é por `session_id` no banco (não atinge outras sessões da mesma conta). A limpeza no Supabase apaga só aquela sessão (`delete from auth.sessions where id = <session_id>`, numa função restrita à Edge Function), **nunca** o encerramento global do usuário. Teste: duas pessoas da equipe na mesma conta fictícia; uma volta para si e a outra continua testando |
| I3 serviços fora da API | o Liame usa hoje: API de dados (coberta pela checagem central), Storage (política restritiva) e as Edge Functions `ler-importacao` e `limpar-importacoes`. `ler-importacao` autoriza pela API de dados com o token do usuário (`iniciar_leitura`), então passa pela checagem; `limpar-importacoes` não age por usuário. O Liame não usa Realtime; se passar a usar, entra no inventário |
| Sugestões | `acao_teste.linha_id` vira `text` (uuid ou bigint como texto), com `tabela` e `operacao`; `motivo_encerramento` com valores fixos (`voltou`, `saiu`, `venceu`, `equipe_desativada`, `entidade_suspensa`, `conta_desmarcada`, `recurso_desligado`); descrição do PR atualizada |

## v3: o que mudou (reauditoria do Codex em 43a8fb0, PEDIR MUDANÇAS)

Nada muda para quem testa: login e segundo fator da equipe, um clique por troca, oito horas, volta
com novo segundo fator. Tudo abaixo é interno.

| Ponto | Mudança |
|---|---|
| B1 ordem da sessão | a sessão assumida é criada **no servidor, sem cookie**: a Edge Function gera o link de uso único e o troca ela mesma por tokens (cliente em memória). Com o `session_id` do token em mãos, grava numa transação a conta assumida, o `auth_session_id` e o registro administrativo. Só depois disso os tokens vão ao servidor do Next, que grava os cookies. Se a gravação falhar, a função encerra na hora a sessão recém-criada (`auth.admin.signOut` daquele token) e nada chega ao navegador. Mesmo se esse encerramento falhar, a sessão não serve: o banco só aceita sessão de conta fictícia registrada como atual de uma sessão de teste vigente (seção 2) |
| B2 isolamento | conta fictícia é **exclusiva de uma entidade**: `conta_ficticia.user_id` é chave primária; marcar recusa conta com perfil em outra entidade; trigger em `perfil` recusa criar ou mover perfil de conta fictícia para outra entidade. Durante a sessão, a checagem central (abaixo) confere a cada requisição: sessão de teste vigente, conta ainda fictícia, entidade não suspensa. A troca entre caixas da mesma entidade (GEMOD ↔ Diretoria) segue livre |
| B2 RLS com `auth.uid()` | em vez de mexer política por política, uma **checagem central antes de toda requisição** da API (`pgrst.db_pre_request` → `privado.antes_da_requisicao()`), que recusa a sessão de conta fictícia que não for a atual de uma sessão de teste vigente. Cobre as políticas que usam `auth.uid()` direto e as funções `security definer`. O Storage não passa pela API: política restritiva (`as restrictive`) em `storage.objects` com a mesma checagem. Teste de inventário: falha se surgir política nova em tabela de `public` ou `storage` que use `auth.uid()` sem estar coberta |
| I1 responsável real | a checagem central põe a sessão de teste na requisição (`set_config('liame.sessao_teste', id, true)`). Gatilhos `after insert` em `andamento`, `acesso_documento`, `acesso_mensagem`, `evento_area`, `marcador_evento` e `registro_administrativo` gravam em `privado.acao_teste (sessao_teste_id, tabela, linha_id, em)` quando há sessão de teste. Como cada pessoa da equipe tem a sua sessão de teste (e a sua sessão do Supabase), duas pessoas na mesma conta fictícia ficam distintas. As tabelas existentes não mudam; o histórico operacional continua mostrando a pessoa fictícia; o responsável real fica só na auditoria da equipe |
| I2 sessão anterior | `sessao_teste.sessao_atual` guarda o `auth_session_id` da conta em uso. A cada troca ele muda na mesma transação, e a checagem central só aceita o atual: a sessão anterior para de funcionar na hora, mesmo com o token ainda dentro da validade. A revogação no Supabase continua, como limpeza |
| I3 só na homologação | a Edge Function confere que o projeto em que roda é o de homologação (referência fixa no código, comparada com a `SUPABASE_URL` que o Supabase injeta) e recusa em qualquer outro, mesmo com a chave ligada. A variável do navegador só esconde o menu. `entrada_simulada` e `troca_de_usuario` continuam independentes |
| Sugestões | faixa com sigla da entidade e caminho completo da caixa; tempo restante discreto; contas usadas por último no topo; busca por nome e sigla da caixa. Nada disso acrescenta passo |

## v2: o que mudou (auditoria do Codex em 7fb91e4, PEDIR MUDANÇAS)

| Ponto | Mudança |
|---|---|
| B1 contas fictícias | além do domínio `.liame.test`, a conta precisa estar cadastrada como fictícia no banco (`privado.conta_ficticia`), por entidade, marcada só pela equipe Liame com segundo fator; o próprio usuário não altera |
| B2 revogação | a autorização vira uma **sessão de teste** no banco (`privado.sessao_teste`), revalidada a cada troca e a cada acesso; encerrada por "Voltar para mim", sair, desativação da equipe, suspensão da entidade, desligamento do recurso ou vencimento |
| B3 prazo absoluto | 8 horas contadas do início, sem renovação pelas trocas; vencida ou encerrada, as sessões assumidas são revogadas no Supabase e, até o token expirar, o banco já nega tudo (as funções de acesso conferem a sessão do token) |
| B4 sessão da equipe | ao começar, a sessão da equipe é encerrada no servidor; não fica credencial de volta; "Voltar para mim" = novo login da equipe com segundo fator |
| I1–I6 | sessão de teste ligada a quem a iniciou; registro administrativo na mesma transação (falhou, não troca); cookies `HttpOnly`, `Secure`, `SameSite=Strict`, só POST por ação do servidor; o link de uso único nunca sai do servidor nem vai para log; função não publicada em produção; `privado.configuracao` nasce na migração da entrada simulada (que vem antes) |

## 1. Regra

- **Onde:** só onde o banco tem a troca ligada (`privado.configuracao`, chave `troca_de_usuario`).
  **Ausente = desligada.** A Edge Function não é publicada em produção. A variável do navegador só
  esconde o menu.
- **Destino permitido, tudo obrigatório:** e-mail terminado em `.liame.test`; conta cadastrada como
  fictícia **só** daquela entidade (sem perfil em outra); perfil ativo na entidade da sessão de
  teste; não é da equipe Liame; entidade não suspensa; recurso ligado; projeto de homologação.
- **Quem começa:** a equipe Liame, ativa, com segundo fator (aal2). Começar cria a sessão de teste
  (uma entidade, 8 horas). Durante ela, a troca entre contas fictícias da mesma entidade é um clique.

## 2. Banco

- `privado.conta_ficticia (user_id primary key, entidade_id, marcada_por, marcada_em)`, alterada só
  por `marcar_conta_ficticia` / `desmarcar_conta_ficticia` (equipe com aal2, conta `.liame.test`,
  sem perfil em outra entidade, com registro). Sem acesso direto. Trigger em `perfil`: conta
  fictícia não ganha perfil em outra entidade. Desmarcar encerra as sessões de teste que a usam.
- `privado.sessao_teste (id, equipe_user_id, entidade_id, iniciada_em, vence_em, sessao_equipe,
  sessao_atual, encerrada_em, motivo_encerramento)`; `vence_em = iniciada_em + 8 horas`, imutável;
  `sessao_equipe` = sessão da equipe encerrada ao começar (recusada para sempre); `sessao_atual` =
  `auth_session_id` da conta em uso.
- `privado.sessao_teste_conta (sessao_teste_id, user_id, auth_session_id unique, em)`: cada sessão
  do Supabase criada por troca; imutável, nunca apagada (é o que a checagem usa para saber a origem
  da sessão).
- `privado.sessao_teste_vigente(id)`: não encerrada, não vencida, equipe ativa, entidade não
  suspensa, recurso ligado.
- `privado.acao_teste (sessao_teste_id, tabela, operacao, linha_id text, em)`, só pelo gatilho
  genérico presente em todas as tabelas de `public` que recebem escrita; leitura só pela equipe com
  aal2.
- **Bloqueio no banco (checagem central):** `privado.antes_da_requisicao()`, configurada como
  `pgrst.db_pre_request`, roda antes de toda requisição da API e decide pela origem da sessão: (a)
  `session_id` que foi `sessao_equipe` de alguma sessão de teste: recusa; (b) `session_id`
  registrado em `sessao_teste_conta`: passa só se for a `sessao_atual` de uma sessão de teste
  vigente, com a conta ainda fictícia e a entidade não suspensa; (c) conta fictícia com sessão não
  registrada: recusa; (d) qualquer outra sessão: segue como hoje. Recusa = erro
  `sessao_teste_encerrada`. Passando, grava `liame.sessao_teste` na requisição. A mesma condição
  (`privado.sessao_permitida()`) entra numa política restritiva de `storage.objects` e nas funções
  de acesso (`perfil_vigente`, `entidades_acesso_pleno`, `unidades_monitoradas`, `e_equipe_liame`),
  como segunda barreira. Contas que não são fictícias não mudam em nada.
- Desativar a equipe, suspender a entidade ou desligar o recurso encerra as sessões de teste
  abertas (trigger), e a revogação das sessões do Supabase acontece na próxima chamada da função
  ou no encerramento explícito.

## 3. Fluxo

1. Menu do usuário → **Entrar como…**: lista das contas fictícias da entidade (nome, caixa, papel),
   por unidade. Um clique.
2. Ação do servidor (POST, proteção de origem do Next) chama a Edge Function `trocar-usuario`, a
   única com a chave de serviço:
   - confere o recurso ligado;
   - quem pede: equipe com aal2 (começa uma sessão de teste) **ou** conta fictícia cuja sessão do
     Supabase está registrada numa sessão de teste vigente (troca dentro dela);
   - confere o destino (seção 1);
   - confere que roda no projeto de homologação;
   - gera o link de uso único e o troca ela mesma por tokens, num cliente em memória (nada vai para
     cookie, URL, tela ou log);
   - numa transação: grava a conta assumida com o `session_id` do token novo, troca a
     `sessao_atual` e grava o registro administrativo ("<equipe> entrou como <conta> para teste");
   - falhou: encerra a sessão recém-criada e devolve erro genérico; nada chega ao navegador;
   - deu certo: devolve os tokens só ao servidor do Next, que grava os cookies;
   - apaga no Supabase só a sessão anterior (da equipe, ao começar; da conta anterior, nas trocas),
     pelo seu `session_id`, nunca todas as sessões do usuário; o banco já a recusa desde a
     transação.
3. Cookie da sessão de teste: só o identificador, `HttpOnly`, `Secure`, `SameSite=Strict`, sem
   poder nenhum sozinho (vale só junto com uma sessão registrada).
4. Faixa fixa: "Você está como <nome> · <entidade> · <caminho da caixa> · teste de <equipe>, termina
   em <tempo restante> · Trocar · Voltar para mim". Na lista do "Entrar como…", as contas usadas por
   último vêm primeiro, com busca por nome e sigla da caixa.
5. **Voltar para mim** ou **Sair**: encerra a sessão de teste, revoga as sessões assumidas e leva
   ao login da equipe com o e-mail preenchido; o segundo fator é pedido de novo.
6. **Vencimento:** na primeira ação depois de 8 horas, o banco já nega; a tela mostra "O teste
   terminou" e leva ao login da equipe.

## 4. Testes

- **Banco:** recurso ausente ou desligado; conta fora de `.liame.test`, não cadastrada, de outra
  entidade, da equipe ou inativa; começo sem aal2; troca dentro de sessão vencida, encerrada, de
  equipe desativada ou de entidade suspensa; token de sessão encerrada negado pelas funções de
  acesso; `vence_em` não muda com as trocas; duas sessões de teste simultâneas de pessoas
  diferentes, cada uma com a sua autoria; registro obrigatório (falha desfaz a troca).
- **Banco (v3):** sessão de conta fictícia não registrada recusada pela checagem central; sessão
  anterior recusada logo depois da troca, com o token ainda válido; conta com perfil em outra
  entidade não é marcada; perfil novo em outra entidade recusado; desmarcar a conta ou suspender a
  entidade recusa a requisição seguinte; leitura direta de `perfil` (política com `auth.uid()`)
  recusada para sessão encerrada; Storage recusado para sessão encerrada; duas pessoas da equipe na
  mesma conta fictícia, cada ação em `acao_teste` com a sessão de teste certa; teste de inventário
  das políticas com `auth.uid()`.
- **Banco (v4):** conta desmarcada durante o teste: a sessão assumida continua recusada (não volta a
  ser comum); sessão da equipe recusada depois de começar, mesmo com o token válido e mesmo depois
  do fim do teste; "Não é processo" e salvar minuta numa sessão de teste geram `acao_teste` com a
  sessão certa; inventário do gatilho genérico; duas pessoas na mesma conta fictícia, uma volta para
  si e a outra continua; a limpeza apaga só a sessão daquela troca.
- **Edge Function (unidade):** falha ao gravar encerra a sessão criada e não devolve tokens;
  projeto diferente do de homologação recusa.
- **E2E (local):** equipe entra como protocolo, inicia processo, troca para a área, encaminha,
  troca para a diretoria, responde; "Voltar para mim" pede o segundo fator; sessão de teste
  vencida (relógio do banco adiantado no teste) leva ao login.

## 5. Implantação

- O recurso fica desligado no banco; ligar na homologação e publicar a função lá só depois do
  merge e com OK do Rafael. Nunca em produção.
- Ordem: entrada simulada primeiro (cria `privado.configuracao`, já na `main` e aplicada na
  homologação), troca depois.
- Antes de implementar, confirmo no Supabase local que `pgrst.db_pre_request` funciona com o
  `session_id` do token; se não funcionar como descrito, paro e trago a alternativa antes de seguir.
- Entrega: um PR próprio, rascunho, auditado pelo Codex.
