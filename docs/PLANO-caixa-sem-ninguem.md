# Plano v3: caixa sem ninguém não recebe (decisão A do Rafael)

**Decisão (Rafael, 23/12/2026):** uma caixa (área) sem ninguém habilitado continua no organograma, mas **não recebe processos**. O que iria para ela vai para a área de cima. Quando entra a primeira pessoa habilitada, a caixa passa a receber sozinha. Sem etapa, confirmação ou campo novo: **a pessoa escolhe o destino e o Liame cuida do encaminhamento.**

**Hoje:** a caixa fica ativa desde a criação (inclusive a importada pela IA) e recebe processos mesmo vazia. `privado.validar_destinos` só confere se a área está ativa e é da entidade. O único cuidado é o aviso "Caixas sem ninguém", que não bloqueia, na liberação da entidade.

v2: incorpora a auditoria do Codex em db6930e (B1, B2, I1–I8, S1–S3) e a decisão do Rafael sobre a **caixa máxima** (seção 9), no lugar de D1 e D2. v3: incorpora a reauditoria em 7c68feb (B1, B2, I1–I7, S1–S3). Aprovado pelo Codex em 7b80083, com dois ajustes para a implementação (I1 e S1, abaixo).

## 1. Quem conta como "alguém" (I1)

A área tem pelo menos um **perfil operacional lotado nela**, ativo e vigente. Estar conectado ou não no momento não importa.

| Situação | Conta? |
|---|---|
| Servidor, diretor ou administrador com perfil operacional lotado na área | Sim |
| Habilitado, mas desconectado | Sim |
| Administrador sem lotação na área, monitora Liame, equipe Liame | Não |
| Pessoa em rascunho, convite pendente, pessoa desligada | Não |
| Lotado só numa área superior | Não |
| Perfil só de consulta, suspenso ou fora da vigência | Não |

A disponibilidade é **calculada na hora**, a partir dos perfis. Não existe um campo "disponível" gravado à parte, que poderia ficar desatualizado (S3).

**Durante a implantação (I3):** `perfil_vigente(p, 'operacao')` exige entidade ativa, então antes da ativação todas as caixas estariam vazias. Por isso:
- a regra de encaminhamento só vale com a entidade **ativa**;
- antes disso (implantação), o painel e o Testar mostram duas situações distintas: "com pessoas cadastradas" e "com pessoas habilitadas". O Testar simula o encaminhamento após a ativação e aponta quem ainda depende de aceite do convite;
- entidade suspensa: continuam as restrições atuais.

## 2. Regra única de resolução

**`privado.caixas_que_recebem(p_entidade, p_areas uuid[])`** → para cada área pretendida, devolve a área efetiva e o motivo. A consulta é agrupada, nunca uma por caixa (S3).
1. A própria área, se tem alguém.
2. Senão, sobe pelo organograma (`ligada_a_id`) até a primeira área ativa com alguém, **parando na diretoria da unidade**. A subida respeita a hierarquia: nunca vai para uma área irmã e nunca passa da diretoria (B1 da v2).
3. Diretoria da unidade: recebe se tiver alguém.
4. Diretoria vazia: a **caixa máxima** da unidade (seção 9). Ela tem prioridade sobre continuar subindo e é o **último degrau**. A caixa máxima nunca é trocada em silêncio: se a escolhida estiver vazia ou desativada, vale a regra 5, e não a Diretoria Executiva.
5. Caixa máxima também vazia: o processo **fica na origem**, o Liame informa que não há quem receba e o painel sinaliza. Nunca vai para outra área só porque ela tem pessoas (I2).

**Corporativo (I4 da v2):** área corporativa sem pessoas sobe pela cadeia corporativa até a Diretoria Executiva e depois vai para a caixa máxima do Corporativo. O **destino técnico** segue a estrutura da caixa responsável pelo tema. A **competência de resposta** segue sempre a unidade do processo (seção 9). Assim, uma gerência corporativa analisa um processo do HEAL sem passar a responder pelo HEAL. A simulação do funil usa a mesma resolução.

**Vários destinos com disponibilidade parcial (I7 da v2):** os destinos disponíveis recebem normalmente. O indisponível não recebe, a participação da origem continua aberta e o histórico registra quem recebeu e quem não pôde. Não há retorno programado para quem não recebeu. A informação aparece depois do envio, sem confirmação.

Proteção contra ciclo: conjunto de visitadas e limite de profundidade. Área de outra entidade ou inativa: recusa, como hoje.

## 3. Onde a regra vale

| Ponto | Comportamento |
|---|---|
| **Iniciar processo por tema (I5)** | Primeiro a regra atual escolhe a caixa configurada: tema na unidade, depois tema no Corporativo, depois a diretoria da unidade. Só então aplica a subida. O Testar e a autuação usam a mesma função. |
| Iniciar processo: providências escolhidas | Cada destino passa pela resolução. Sem destino disponível: o processo fica na área que o iniciou (regra 5). |
| Tramitar | Resolução no servidor; destino vazio é redirecionado, não recusado. Sem destino disponível: fica na origem e o Liame informa (regra 5). |
| **Devolver / retorno programado (B2)** | Ficam separados: a área que pediu o retorno, a área que efetivamente recebe e o identificador do retorno cumprido. Na mesma transação: encerra o retorno original, entrega na caixa efetiva e registra. Se a caixa efetiva for a própria área que devolve, o retorno é cumprido sem nova passagem nem autocobrança. Sem confirmação nova. |
| **Conclusão da última providência (B1)** | `public.concluir_na_area` abre hoje o processo na diretoria da unidade. Passa pela mesma resolução. Órgão, unidade e prazos originais são preservados. A caixa máxima que conclui não recebe de novo o mesmo processo (sem ciclo). Diretoria vazia: o processo vai para a caixa máxima, que pode responder ao órgão (seção 9). |
| Ciência automática | Resolvida também. Sem destinatário disponível, a ciência registra a indisponibilidade e não impede a autuação (I2). |
| `redistribuir_processos` | O destino escolhido precisa ter alguém (ação deliberada de quem administra). |

**Duplicidade (I4):** as duplicidades são retiradas **depois** da resolução.
- Várias áreas escolhidas que convergem para a mesma caixa geram uma única passagem e no máximo um retorno programado.
- Providências prevalecem sobre ciência, e uma ciência não reduz uma providência já aberta.
- Um redirecionamento que cai na própria área de origem não fecha a última participação dela.
- Uma área que já tem providências abertas não recebe outra passagem.
- A verificação de retorno circular usa os destinos efetivos.

## 4. Concorrência (I6)

- A disponibilidade do destino é **revalidada dentro da transação de escrita**.
- Encaminhamento e mudança de lotação seguem uma ordem fixa de travas, nas linhas das áreas envolvidas e não na entidade inteira, para não travar todo mundo com o volume futuro.
- O resultado segue a ordem em que as operações forem efetivadas, sem a pessoa precisar recarregar a tela.
- A mesma coordenação vale para a competência de resposta (seção 9) e para a troca de caixa máxima.
- Teste com duas sessões independentes do PostgreSQL.

## 5. Histórico (I8)

O histórico não se edita. Cada redirecionamento grava **dados estruturados** no próprio envio:
- área pretendida e área efetiva (identificador, nome e caminho **no momento do envio**);
- motivo;
- tipo de participação (providência ou ciência);
- autor, data e hora;
- referência ao retorno, quando houver.

O texto exibido sai desses dados, por exemplo:
- "Enviado para GEFIN porque GEMOD ainda não tem ninguém";
- "GEFIN devolveu o processo pedido pela GEMOD; recebido pela Diretoria do HEAL, pois a GEMOD estava sem pessoas habilitadas".

Mudanças posteriores no organograma não alteram a leitura do histórico antigo. Na sugestão por tema, o servidor recebe o destino **original** e faz a resolução ele mesmo, para não perder o redirecionamento.

## 6. Caixa que fica vazia depois (I7)

Os processos que já estão na caixa **não se movem sozinhos** (mover é tramitar, e o sistema não tramita sem uma pessoa decidir). Uma caixa pode ficar vazia por desligamento, desativação do perfil, transferência do último servidor, remoção da lotação ou troca de função. O painel da administração (e o das monitoras, nas unidades que acompanham) mostra:

| Caixa sem ninguém | Abertos | Aguardando retorno | Para devolver | Vencidos |
|---|---|---|---|---|

Também aparecem:
- os envios que não puderam ser entregues por cadeia toda vazia, mesmo com o processo numa origem ocupada;
- os processos que a caixa máxima recebeu e que aguardam ir para a diretoria que voltou a funcionar (seção 9).

A monitora vê os indicadores das unidades que acompanha. Redistribuir continua sendo só da administração.

Cada linha leva à redistribuição, que já existe. Os **novos** envios seguem a regra da seção 2.

## 7. Interface (S1, S2)

- **Busca de destino:** a caixa vazia **aparece** na busca, com o selo "Sem pessoas habilitadas" e a linha "↳ Vai para: Diretoria do HEAL". Ao escolher, o Liame encaminha para a caixa efetiva, sem janela nem pergunta. Assim ninguém pensa que a área não existe.
- O aviso "Caixas sem ninguém" da liberação **continua sem bloquear** (S2). Ele passa a separar "cadastradas" de "habilitadas".

## 8. Testes

- **Banco:**
  - resolução: própria área; subida de um e de vários níveis; diretoria; caixa máxima; cadeia toda vazia, inclusive a caixa máxima (fica na origem); ciclo; outra entidade (recusa); entidade suspensa (recusa); entidade em implantação (simulação);
  - quem conta (seção 1): administrador sem lotação e monitora não contam; transferência do último servidor esvazia; a entrada do primeiro habilitado vale na hora;
  - duas caixas vazias com o mesmo superior: uma única entrega;
  - ciência e providência na mesma caixa: prevalece a providência;
  - superior igual ao remetente: não fecha a última participação;
  - conclusão da última providência com a diretoria vazia: vai para a caixa máxima; nenhum processo abandonado;
  - caixa máxima: padrão Diretoria Executiva; troca pela configuração; responde ao órgão só enquanto a diretoria estiver vazia, com registro; volta a não poder quando a diretoria recebe alguém; caixa máxima vazia mantém o processo na origem;
  - só quem configura o organograma escolhe a caixa máxima: Corporativo ou a própria unidade, ativa, diferente da diretoria, sem ciclo; caixa de outra unidade é recusada;
  - diretoria vazia, superior corporativo ocupado e caixa máxima personalizada: prevalece a caixa máxima;
  - caixa máxima desativada depois: nenhum redirecionamento silencioso (fica na origem);
  - a diretoria recebe alguém durante a elaboração da resposta: a caixa máxima perde a competência;
  - troca de caixa máxima durante a elaboração: a permissão anterior é revogada;
  - minuta salva pela caixa máxima autorizada: permitido; caixa máxima só com ciência: recusado; caixa máxima sem participação: recusado;
  - minuta anterior com a competência perdida: preservada, finalização recusada;
  - a caixa máxima conclui a última providência: sem ciclo e sem abandono;
  - tema corporativo em processo de unidade: a competência de resposta continua na unidade;
  - vários destinos, um indisponível: as entregas possíveis acontecem, sem retorno para quem não recebeu;
  - lotação e resposta simultâneas: resultado transacional consistente;
  - a monitora vê os indicadores e não redistribui;
  - a diretoria volta a funcionar: novos processos vão para ela, os antigos ficam onde estão e aparecem no painel;
  - a Diretoria Executiva substitui duas unidades ao mesmo tempo e tem processos próprios: o painel separa por unidade; a lista filtrada não inclui os próprios;
  - a competência volta para uma unidade sem afetar a outra;
  - resposta pela caixa máxima com pendências abertas: exige a justificativa excepcional atual; sem pendências, não pede justificativa;
  - retorno para uma caixa que esvaziou: o retorno original é cumprido;
  - retorno que geraria autocobrança: sem ciclo nem cobrança;
  - histórico estruturado e intacto depois de mudar o organograma;
  - caixa vazia com retornos aguardados e sem processo aberto aparece no painel;
  - concorrência com duas sessões;
  - consulta agrupada com muitas áreas.
- **E2E:**
  - a busca mostra a caixa vazia com "Vai para";
  - um processo de tema configurado para caixa vazia chega na área de cima;
  - ao cadastrar e habilitar a primeira pessoa, a caixa volta a receber;
  - o painel lista as caixas vazias com processos e retornos.

## 9. Caixa máxima (decisão do Rafael, 23/12/2026, no lugar de D1 e D2)

Hoje qualquer área com o processo aberto escreve e finaliza **despacho**. Só a diretoria da unidade elabora e finaliza o **ofício de resposta ao órgão**, o documento final que conclui o processo (`responder` e `salvar_rascunho` com o tipo `oficio_resposta`). A assinatura eletrônica é de uma fase posterior; hoje o banco registra autoria e finalização (S3).

**Configuração**
- Na aba Organograma de cada unidade (e do Corporativo) há a opção "Caixa máxima: recebe quando a diretoria está sem ninguém". Vem com a **Diretoria Executiva** e pode ser trocada. Não é campo obrigatório nem etapa nova.
- **Quem escolhe:** quem configura o organograma (equipe Liame na implantação, administração da entidade depois). A troca entra no registro de alterações.
- **Quais caixas podem (I3 da v2):** uma caixa ativa **do Corporativo** ou **da própria unidade**, diferente da diretoria da unidade e sem formar ciclo. Caixa de outra unidade não pode. Se o Rafael quiser liberar isso no futuro, será uma decisão documentada à parte.
- No organograma, a caixa escolhida leva um selo discreto: "Caixa máxima · N unidades" (S1).

**Competência de resposta: regra central no banco (B2 da v2)**
- `privado.caixa_que_responde(p_processo)` devolve a diretoria da unidade, se ela tiver alguém habilitado; senão, a caixa máxima da unidade, se ela tiver alguém; senão, nenhuma.
- A mesma regra é usada:
  - ao salvar a minuta de resposta;
  - ao finalizar a resposta;
  - na conclusão da última providência;
  - nas consultas que decidem os botões da tela.
- É **revalidada na transação de gravação**, coordenada com as mudanças de lotação e de caixa máxima (seção 4).
- Continuam valendo todas as exigências atuais: perfil operacional válido, entidade ativa, processo da mesma entidade, providências abertas na caixa que responde, versão da minuta e pendências. A caixa máxima **não** ganha autorização geral sobre todos os processos da unidade: ela só responde aos processos abertos nela para providências.
- Uma resposta só com ciência, ou de uma caixa máxima sem participação no processo, é recusada.

**Quando a diretoria volta a ter alguém (I1 da v2)**
- A competência volta para a diretoria imediatamente.
- Os processos que estão na caixa máxima **ficam onde estão** (sem movimentação automática).
- A caixa máxima continua podendo encaminhá-los. A tela destaca "Encaminhar para a Diretoria do HEAL", sem etapa nova, e o painel lista esses processos (seção 6).
- **Atalho do painel (I1 da conferência em 7b80083):** leva à **lista filtrada** só dos processos recebidos em substituição àquela unidade, com o encaminhamento individual que já existe. **Não** usa `redistribuir_processos`, que move tudo o que está aberto na caixa (inclusive os processos próprios da Diretoria Executiva e os de outras unidades). A redistribuição integral continua para a sua finalidade original. Sem operação em lote nesta fase.
- Novos processos voltam a ir para a diretoria.

**Minutas existentes (I5 da v2)**
- A minuta da caixa que perdeu a competência não é apagada, não muda de autoria e não passa para outra caixa.
- A finalização por quem perdeu a competência é recusada. A caixa autora pode consultá-la e descartá-la, como já pode hoje.
- A caixa que passou a ser competente elabora a sua própria minuta, sem conflito nem duplicação.

**Interface (I2 da v2)**
- A tela do processo, a próxima ação recomendada e as pendências da resposta usam a competência devolvida pelo banco, não a comparação direta com a diretoria (`page.tsx`, `proxima-acao.ts`).
- Quando a resposta é feita pela caixa máxima, aparece a indicação discreta "Respondendo pelo HEAL · Diretoria da unidade sem pessoas habilitadas", sem justificativa nem confirmação.
- **Justificativa (S1 da conferência em 7b80083):** a substituição em si não pede justificativa. A regra atual continua igual: responder com providências ou retornos pendentes exige a justificativa excepcional, seja quem for a caixa que responde.

**Histórico estruturado (S2)**
A resposta registra: a unidade representada, a diretoria originalmente competente, a caixa máxima usada, o autor, o motivo, a data e a hora. Exemplo de texto: "Ofício nº 127/2026 elaborado pela Diretoria Executiva em substituição à Diretoria do HEAL, que estava sem pessoas habilitadas".

**Banco:** coluna aditiva da caixa máxima por unidade (nula = Diretoria Executiva). Para o Corporativo, a configuração fica na entidade.

## 9a. Ajustes depois da auditoria do PR #17 (decisões do Rafael, 23/12/2026)

- **Nome:** "Caixas sem usuários habilitados" (menu e painel); selo "Sem usuários habilitados".
- **Escolher caixa vazia é bloqueado:** na busca de destino e no "Iniciar processo", a caixa sem usuários habilitados aparece apagada, não pode ser marcada e mostra quem recebe por ela. A devolução de um retorno continua possível. A resolução automática fica só onde ninguém escolhe à mão: sugestão por tema (marca a caixa que recebe por ela), ciência automática e a volta à diretoria ou à caixa máxima ao concluir. O banco continua resolvendo, como rede de segurança (corrida entre a tela e a gravação).
- **Quem define a caixa máxima:** implantação, a equipe Liame (no organograma do funil); entidade ativa, só a administração da entidade; suspensa, ninguém. A situação é relida com trava e a coluna só muda pela função (B2).
- **Painel:** só administração e monitoras (a equipe Liame não vê processos); filtro por unidade e 50 por página no banco; providências e ciência contadas separadas; envios não entregues acompanhados por processo e destino (B1, I2, I3, S1).
- **Reauditoria (82a51fd):** a sugestão por tema marca na tela quem recebe pela caixa vazia, mas envia ao servidor a caixa original, para registrar a substituição (se a pessoa mexer na caixa marcada, vale a escolha dela) (B3); só passagem para providências resolve uma providência não entregue (I2); o filtro por unidade do painel vale para as duas listas e inclui unidades só com envios não entregues (I3); segunda devolução no lugar da mesma caixa mantém a marca (I4).
- **Outros:** autuação parcial mantém a área que iniciou aberta (I1); a marca de substituição zera a cada passagem nova (I4); a minuta de quem perdeu a competência fica só para leitura, com exclusão (I5); caixa máxima desativada continua visível no seletor (I6); o Testar usa a contagem do banco (I7); mensagens com o caminho completo (S2).

## 10. Fora do escopo e entrega

- Fora do escopo: notificação (e-mail ou WhatsApp), que depende de decisão do Rafael, e mover processos já existentes (seção 6).
- Entrega: um PR (migração aditiva + interface + testes), rascunho, auditado pelo Codex. Migrações mergeadas não são editadas. A migração só vai para a homologação depois do merge e do ok do Rafael.
