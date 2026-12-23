# Plano: trocar de usuário na homologação (v2)

Pedido do Rafael (23/12/2026): na homologação, clicar no próprio nome e passar para outro usuário
de teste, sem sair e entrar de novo a cada vez, para testar o fluxo entre áreas (protocolo →
área → diretoria) com rapidez.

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
  fictícia para aquela entidade; perfil ativo na entidade da sessão de teste; não é da equipe
  Liame; entidade não suspensa; recurso ligado.
- **Quem começa:** a equipe Liame, ativa, com segundo fator (aal2). Começar cria a sessão de teste
  (uma entidade, 8 horas). Durante ela, a troca entre contas fictícias da mesma entidade é um clique.

## 2. Banco

- `privado.conta_ficticia (user_id, entidade_id, marcada_por, marcada_em)`, alterada só por
  `marcar_conta_ficticia` / `desmarcar_conta_ficticia` (equipe com aal2, conta `.liame.test`, com
  registro). Sem acesso direto.
- `privado.sessao_teste (id, equipe_user_id, entidade_id, iniciada_em, vence_em, encerrada_em,
  motivo_encerramento)`; `vence_em = iniciada_em + 8 horas`, imutável.
- `privado.sessao_teste_conta (sessao_teste_id, user_id, auth_session_id, em)`: cada sessão do
  Supabase criada por troca.
- `privado.sessao_teste_vigente(id)`: não encerrada, não vencida, equipe ativa, entidade não
  suspensa, recurso ligado.
- **Bloqueio no banco:** as funções de acesso (`perfil_vigente`, `entidades_acesso_pleno`,
  `unidades_monitoradas`, `e_equipe_liame`) negam quando o `session_id` do token pertence a uma
  sessão de teste que não está vigente. Assim, o token que ainda não expirou não serve para nada.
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
   - numa transação: registra a conta assumida e o registro administrativo ("<equipe> entrou como
     <conta> para teste"); falhou, nada acontece;
   - gera o link de uso único e devolve só o código ao servidor do Next, que troca a sessão na hora
     (nada vai para a URL, o histórico do navegador, a tela ou o log; erros genéricos);
   - revoga a sessão anterior (da equipe, ao começar; da conta anterior, nas trocas).
3. Cookie da sessão de teste: só o identificador, `HttpOnly`, `Secure`, `SameSite=Strict`, sem
   poder nenhum sozinho (vale só junto com uma sessão registrada).
4. Faixa fixa: "Você está como <nome> (<caixa>) · teste de <equipe> até <hora> · Trocar · Voltar para
   mim".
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
- **E2E (local):** equipe entra como protocolo, inicia processo, troca para a área, encaminha,
  troca para a diretoria, responde; "Voltar para mim" pede o segundo fator; sessão de teste
  vencida (relógio do banco adiantado no teste) leva ao login.

## 5. Implantação

- O recurso fica desligado no banco; ligar na homologação e publicar a função lá só depois do
  merge e com OK do Rafael. Nunca em produção.
- Ordem: entrada simulada primeiro (cria `privado.configuracao`), troca depois.
- Entrega: um PR próprio, rascunho, auditado pelo Codex.
