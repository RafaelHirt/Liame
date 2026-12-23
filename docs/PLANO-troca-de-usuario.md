# Plano: trocar de usuário na homologação (v1)

Pedido do Rafael (23/12/2026): na homologação, clicar no próprio nome e passar para outro usuário
de teste, sem sair e entrar de novo a cada vez, para testar o fluxo entre áreas (protocolo →
área → diretoria) com rapidez.

## 1. Regra

- **Onde:** só onde o banco tem a troca ligada (`privado.configuracao`, chave
  `troca_de_usuario`, a mesma tabela da entrada simulada). **Ausente = desligada.** Em produção
  não existe. A variável do navegador só esconde o menu.
- **Para quem se pode trocar:** só contas fictícias, com e-mail terminado em `.liame.test`
  (domínio que não recebe e-mail), com perfil ativo numa entidade. Nunca uma conta real, nunca a
  equipe Liame, nunca para fora da entidade escolhida.
- **Quem pode começar:** a equipe Liame com segundo fator ativo (aal2). Depois de trocar, a pessoa
  pode passar de uma conta de teste para outra da mesma entidade sem repetir o segundo fator, até
  o bilhete vencer.
- **Registro:** cada troca vai para o registro administrativo ("<equipe> entrou como <conta de
  teste> para teste", com hora). O que for feito como a conta de teste fica no histórico como a
  conta de teste, e a troca mostra quem estava por trás.

## 2. Como funciona

1. No menu do usuário (o nome no canto), um item **Entrar como…**, com a lista das contas de
   teste da entidade (nome, caixa, papel), agrupadas por unidade. Um clique troca.
2. Uma Edge Function `trocar-usuario` (única peça com a chave de serviço, que nunca vai para o
   navegador nem para o Next):
   - confere a configuração ligada;
   - confere quem pede: equipe Liame com aal2, **ou** um bilhete de troca válido;
   - confere o destino (`.liame.test`, perfil ativo, mesma entidade do bilhete);
   - gera um link de entrada de uso único para o destino e o servidor do Next troca a sessão na
     hora (o link nunca aparece na tela nem em e-mail);
   - grava o registro administrativo;
   - devolve um **bilhete de troca** assinado (quem é da equipe, entidade, validade de 8 horas)
     num cookie `httpOnly`.
3. Faixa fixa no topo enquanto durar: "Você está como <nome> (<caixa>) · teste da equipe Liame ·
   Trocar · Voltar para mim".
4. **Voltar para mim:** encerra a sessão de teste e leva ao login da equipe, já com o e-mail
   preenchido; o segundo fator é pedido de novo (a equipe nunca volta sem ele).

## 3. Segurança

- Sem a configuração no banco, a função recusa antes de qualquer coisa.
- O bilhete é assinado com um segredo só da Edge Function; vence em 8 horas; vale para uma
  entidade.
- Nenhuma senha é lida, guardada ou trocada. As contas de teste continuam com as próprias senhas.
- Contas reais (fora de `.liame.test`) nunca são destino, mesmo na homologação.

## 4. Testes

- **Banco/função:** recusa com a configuração ausente; recusa sem aal2 e sem bilhete; recusa
  destino real, da equipe, inativo ou de outra entidade; bilhete vencido ou adulterado; registro
  gravado.
- **E2E (local):** equipe entra como protocolo, inicia um processo, troca para a área, encaminha,
  troca para a diretoria, responde; "Voltar para mim" pede o segundo fator.

## 5. Implantação

- O segredo do bilhete é criado nas variáveis da Edge Function no Supabase pelo Rafael (nunca no
  repositório ou no chat).
- Ligar `troca_de_usuario` e publicar a função na homologação só depois do merge e com OK do
  Rafael.
- Entrega: um PR próprio, rascunho, auditado pelo Codex, independente da entrada simulada.
