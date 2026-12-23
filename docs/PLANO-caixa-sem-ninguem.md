# Plano v2: caixa sem ninguém não recebe (decisão A do Rafael)

**Decisão (Rafael, 23/12/2026):** uma caixa (área) sem ninguém habilitado continua no organograma, mas **não recebe processos**. O que iria para ela vai para a área de cima. Quando entra a primeira pessoa habilitada, a caixa passa a receber sozinha. Sem etapa, confirmação ou campo novo: **a pessoa escolhe o destino e o Liame cuida do encaminhamento.**

**Hoje:** a caixa fica ativa desde a criação (inclusive a importada pela IA) e recebe processos mesmo vazia. `privado.validar_destinos` só confere se a área está ativa e é da entidade. O único cuidado é o aviso "Caixas sem ninguém", que não bloqueia, na liberação da entidade.

v2: incorpora a auditoria do Codex em db6930e (B1, B2, I1–I8, S1–S3) e as decisões do Rafael sobre a **caixa máxima** (seção 9), que substituem D1 e D2.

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
2. Senão, sobe pelo organograma (`ligada_a_id`) até a primeira área ativa com alguém. A subida respeita a hierarquia; nunca vai para uma área irmã.
3. Fim da cadeia da unidade: a diretoria da unidade, se tiver alguém.
4. Diretoria vazia: a **caixa máxima** da unidade (seção 9), se tiver alguém.
5. Caixa máxima também vazia: o processo **fica na origem**, o Liame informa que não há quem receba e o painel da administração sinaliza. Nunca vai para outra área só porque ela tem pessoas (I2).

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

| Caixa sem ninguém | Processos abertos | Retornos aguardados | Retornos vencidos |
|---|---|---|---|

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
  - só quem configura o organograma escolhe a caixa máxima; ela precisa ser da mesma entidade, ativa e não ser a própria diretoria da unidade;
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

Hoje qualquer área com o processo aberto escreve e assina **despacho**. Só a diretoria da unidade escreve o **ofício de resposta ao órgão**, o documento final que conclui o processo (`responder` e `salvar_rascunho` com o tipo `oficio_resposta`).

- **Configuração:** na aba Organograma de cada unidade (e do Corporativo) há a opção "Caixa máxima: recebe quando a diretoria está sem ninguém". Ela vem com a **Diretoria Executiva** e pode ser trocada. Não é campo obrigatório nem etapa nova. Quem escolhe é quem configura o organograma (equipe Liame na implantação, administração da entidade depois). A caixa precisa ser ativa, da mesma entidade e diferente da própria diretoria da unidade. A troca fica no registro de alterações.
- **Recebimento:** é o último degrau da resolução (seção 2, regra 4).
- **Resposta ao órgão:** enquanto a diretoria da unidade não tiver ninguém habilitado, a caixa máxima pode escrever e assinar o ofício de resposta dos processos daquela unidade, com o órgão, a unidade e os prazos originais. O histórico registra, por exemplo, "Respondido pela DEX porque a Diretoria do HEAL estava sem ninguém". Quando a diretoria recebe alguém, a permissão volta a ser só dela.
- **Caixa máxima vazia:** o processo fica na origem e o painel avisa (seção 2, regra 5).
- **Banco:** a coluna é aditiva, nula significa a Diretoria Executiva, e a verificação da permissão de resposta é feita no banco.

## 10. Fora do escopo e entrega

- Fora do escopo: notificação (e-mail ou WhatsApp), que depende de decisão do Rafael, e mover processos já existentes (seção 6).
- Entrega: um PR (migração aditiva + interface + testes), rascunho, auditado pelo Codex. Migrações mergeadas não são editadas. A migração só vai para a homologação depois do merge e do ok do Rafael.
