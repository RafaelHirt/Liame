# Documentos: incluir, editar, assinar e enviar (mega pacote)

Base: plano de documentos e protótipo enviados pelo Rafael (dez/2026), no molde do SEI. Decisões do
Rafael: "Aceito as 4" (P1 a P4).

## Decisões

- **P1.** O envio só é liberado quando todos assinam (bloco de assinatura).
- **P2.** Qualquer área escreve o ofício; quem assina ofício ao ente é a diretoria (ou alguém que ela
  autorizar).
- **P3.** A "orientação" do encaminhamento vira anotação; despacho só pelo editor.
- **P4.** Assinar pede a senha de novo. A validade jurídica será conferida com o jurídico.

## Como funciona (entregue)

1. **Incluir documento** (barra do processo): escolhe o tipo (Ofício ou Despacho) e por onde começar
   (folha em branco já no item 1, modelo da área, ou arquivo do Word `.docx`, lido só no navegador).
2. **Editor em tela cheia**: Para e Assunto na própria folha; número do processo no rodapé (igual ao
   SEI); numeração 1. / 1.1. / 1.1.1., alíneas a), seção, tabela (pergunta linhas e colunas),
   negrito, itálico, sublinhado, alinhamento (esquerda, centro, direita, justificado), desfazer e
   refazer; salvamento automático a cada 2 segundos e Ctrl+S; "Consultar processo" abre os
   documentos ao lado. Conexão instável não perde texto; outra aba não é sobrescrita.
3. **Para**: no ofício, os setores do organograma do ente vinculado à Unidade (agrupados); no
   despacho, as áreas da entidade.
4. **Assinar**: "Eu assino agora" (com a senha), "Outra pessoa da minha caixa" ou "Colocar no bloco
   de assinatura" (até 10 pessoas). Quem é chamado vê em **Para assinar** e assina com a senha.
   Editar depois de assinado cancela as assinaturas (com aviso).
5. **Enviar** (só assinado): o ofício entra nos autos com número; o despacho entra nos autos e
   encaminha o processo às áreas do Para (fecha na área, a menos que marque "Manter aberto").
6. **Concluir processo**: ato separado do envio; com pendências, pede justificativa (fica nos autos).
7. Tudo fica no andamento (pedido de assinatura, assinatura, cancelamento, envio, conclusão).
   Minuta não é documento dos autos: só a área vê, até ser enviada.

## Auditoria do PR #35 (correções nos bastidores)

Sem etapa, confirmação ou campo novo para quem usa:

- **Assinatura de uso único (B1):** a senha continua digitada uma vez. O servidor confere a senha
  e troca por um código que vale uma vez, por 5 minutos, só para aquela pessoa, perfil, minuta e
  versão. Repetir o pedido, trocar a minuta ou a versão no meio é recusado.
- **Lotação atual (B2):** quem saiu da caixa (ou do perfil) não assina mais o pedido antigo; o pedido
  some de "Para assinar". Assinaturas já feitas ficam valendo.
- **Salvamento automático (B3):** a recuperação de uma gravação perdida compara texto, assunto, Para
  (setor) e áreas, para não confundir versões.
- **Excluir (B4):** só minuta que não está em assinatura.
- **O que foi assinado é o que sai (I1):** a assinatura guarda o assunto e o destino; o envio recusa
  se mudaram ou se o destino deixou de valer no cadastro (o setor do ente foi desativado, por
  exemplo).
- **Sessão da senha (I2):** a sessão temporária aberta para conferir a senha é encerrada logo depois;
  se o encerramento falhar, o banco fecha a sessão e o erro vai para o log sem nenhum segredo.
- **Concorrência (I4):** salvar e assinar ao mesmo tempo seguem a mesma ordem de travas (processo e
  depois a minuta); teste com duas conexões.
- **Listas grandes (I5):** setores do ente e pessoas para assinar passam de 1.000 e a tela avisa
  quando a lista não pôde ser carregada (em vez de mostrar vazia).
- **Assunto inteiro (S3):** o assunto (até 200 caracteres) fica inteiro no documento e no título; só a
  lista da tela corta a exibição.
- **Medição das contagens (S1):** `scripts/medir-contagens.mjs` (só no Supabase local, com processos
  fictícios que ele mesmo cria e apaga). Resultado na máquina de testes, para uma área com N processos:

  | Processos | Caso | Média (ms) | p95 (ms) |
  |---|---|---|---|
  | 1.000 | banco, sem marcador | 2.977 | 3.206 |
  | 1.000 | banco, com marcador | 5.660 | 6.268 |
  | 1.000 | banco, 2 áreas ao mesmo tempo | 3.717 | 5.654 |
  | 1.000 | página, sem marcador | 3.788 | 4.598 |
  | 1.000 | página, com marcador | 6.237 | 6.515 |
  | 10.000 | banco, sem marcador | 28.498 | 29.828 |
  | 10.000 | banco, com marcador | 59.010 | 62.289 |
  | 10.000 | banco, 2 áreas ao mesmo tempo | 37.803 | 56.211 |
  | 10.000 | página (sem e com marcador) | ~9.800 | — |

  Com 10.000 processos a página para em ~9,8 s porque o banco corta a consulta no limite de 8 s
  (`statement_timeout`): as contagens não aparecem. O tempo cresce em linha com o número de processos.
  A causa já existia antes deste PR: a regra de acesso (`privado.pode_ver_processo`, que chama
  `privado.perfil_em_uso()`) roda **linha a linha**, duas vezes por processo (~0,3 ms cada). Corrigir
  isso mexe nas políticas de acesso (RLS) do processo e das tabelas ligadas; fica como próximo PR,
  com auditoria própria. Este PR não mudou essas funções.

## Ainda não entregue

- Anexos (arquivos junto do documento, com armazenamento).
- P3 completo: a orientação do encaminhamento ainda cria um despacho; virar anotação fica para a
  próxima etapa.
- Travar no banco os caminhos antigos que criam documento sem assinatura (pendência técnica,
  fica para a etapa seguinte, junto com a P3). Inventário completo (auditoria do PR #35, I6):

  | Função antiga | O que cria sem assinatura | A tela usa? |
  | --- | --- | --- |
  | `public.responder` | ofício de resposta (e conclui o processo) | não |
  | `public.tramitar` com `p_orientacao` | despacho com a orientação do encaminhamento | sim: o campo "Orientação" do Enviar processo (P3 transforma em anotação) |
  | `public.despachar` | despacho direto nos autos | não |
  | `public.finalizar_despacho` | despacho a partir da minuta (chama `despachar`) | não |

  Não entram na lista porque não são documentos escritos pela área: `autuar` e `juntar_mensagem`
  (ofício recebido do órgão) e a justificativa de conclusão com pendências de `concluir_processo`
  (texto obrigatório do próprio ato, como já era na resposta). Os testes de banco antigos ainda
  usam essas funções.
- Atualização em tempo real da caixa.
- Outros recursos do SEI (ciência em documento, documento externo, versões comparadas).
