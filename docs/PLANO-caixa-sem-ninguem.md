# Plano: caixa sem ninguém não recebe (decisão A do Rafael)

**Decisão (Rafael, 23/12/2026):** uma caixa (área) sem ninguém continua no organograma, mas **não recebe processos**. O que iria para ela vai para a área de cima. Quando entra a primeira pessoa, a caixa passa a receber sozinha. Sem etapa, confirmação ou campo novo.

**Hoje:** a caixa fica ativa desde a criação (inclusive a importada pela IA) e recebe processos mesmo vazia. `privado.validar_destinos` só confere se a área está ativa e é da entidade. O único cuidado é o aviso "Caixas sem ninguém", que não bloqueia, na liberação da entidade.

## 1. Regra única (banco)

**"Tem alguém"**: a área tem pelo menos um `perfil` ativo e vigente para operação (`privado.perfil_vigente(p, 'operacao')`). Convite pendente, pessoa em rascunho ou pessoa desligada não contam.

**`privado.caixa_que_recebe(p_area uuid) returns uuid`**: a caixa que efetivamente recebe.
1. A própria área, se tem alguém.
2. Senão, sobe pelo organograma (`ligada_a_id`) até a primeira área ativa com alguém.
3. Se a cadeia acaba sem ninguém, vai para a diretoria da unidade e depois para a Diretoria Executiva (Corporativo), se alguma tiver alguém.
4. Se ninguém da entidade tem perfil (entidade em implantação), devolve a própria área. Nada muda antes de haver usuários.

Proteção contra ciclo: limite de profundidade e conjunto de visitadas.

## 2. Onde a regra vale

| Ponto | Comportamento novo |
|---|---|
| Iniciar processo: providências escolhidas e tema (`destino_sugerido`) | Cada destino passa por `caixa_que_recebe`. A sugestão do tema já mostra a caixa que vai receber. |
| Tramitar: novos destinos | A lista de destinos na tela **não mostra** caixas sem ninguém. No servidor, um destino que ficou vazio entre abrir a tela e enviar é redirecionado, não recusado. |
| Devolver ao remetente / retorno | A área de origem sem ninguém é redirecionada pela mesma regra. |
| Ciência automática (`recebe_ciencia` e diretoria da unidade) | Área sem ninguém é redirecionada. Sem duplicar: se o destino já recebe o processo, não entra de novo. |
| `redistribuir_processos` | O destino escolhido precisa ter alguém (é ação deliberada de quem administra). |
| Testar (painel da implantação) | Mostra "vai para X (Y ainda não tem ninguém)". |

**Histórico** (que não se edita): cada redirecionamento fica registrado no próprio envio, por exemplo "Enviado para GEFIN porque GEMOD ainda não tem ninguém", com a autoria de quem enviou. Nenhum registro antigo muda.

## 3. Caixa que fica vazia depois

Quando a última pessoa sai (perfil desativado ou pessoa desligada), os processos **que já estão na caixa não se movem sozinhos**: mover é tramitar, e tramitar sem uma pessoa decidir iria contra "a IA/o sistema nunca envia nada sozinho". O que muda:
- o painel da administração passa a mostrar "N caixas sem ninguém com processos abertos", com o atalho para a redistribuição que já existe;
- **novos** envios para essa caixa seguem a regra da seção 1.

## 4. Interface

- Os seletores de destino (Iniciar processo, Tramitar, Devolver) listam só caixas com alguém. A caixa vazia continua no organograma e nas pesquisas, com o selo "sem ninguém".
- O aviso "Caixas sem ninguém" da liberação passa a dizer "N sem ninguém: o que for para elas vai para a área de cima". Continua sem bloquear.

## 5. Fora do escopo

- Notificação (e-mail ou WhatsApp) para a caixa de cima: depende de decisão do Rafael.
- Mover automaticamente processos já existentes (seção 3).

## 6. Testes previstos

- **Banco:**
  - `caixa_que_recebe`: própria área; subida de um e de vários níveis; diretoria; Diretoria Executiva; entidade sem ninguém; ciclo;
  - iniciar, tramitar, devolver e ciência com destino vazio, sem duplicidade;
  - texto do histórico;
  - redistribuição recusando destino vazio;
  - perfil suspenso ou fora da vigência conta como vazio.
- **E2E:**
  - destino vazio some da lista;
  - processo de tema configurado para caixa vazia chega na área de cima;
  - ao cadastrar a primeira pessoa, a caixa volta a receber.

## 7. Entrega

Um PR (migração aditiva + interface + testes), rascunho, auditado pelo Codex. Migrações já mergeadas não são editadas. A migração só é aplicada na homologação depois do merge e do ok do Rafael.
