# Plano: caixa de entrada simulada (v1)

Decisão do Rafael (23/12/2026): antes do e-mail real e da leitura por IA, testar a usabilidade
de ponta a ponta com uma **caixa de entrada simulada**: o documento "chega" como chegaria por
e-mail, alguém confere e inicia o processo à mão, e o fluxo segue (encaminhamento, elaboração,
resposta). Sem provedor de e-mail, sem IA e sem dados reais.

## 1. O que é e o que não é

- **É:** um formulário de teste em que alguém faz o papel do órgão e "envia" uma mensagem
  fictícia para a entidade, e uma tela **Entrada** onde a mensagem aparece para ser conferida.
- **Não é:** recebimento de e-mail real, encaminhamento de caixa pessoal, leitura por IA,
  anexo de arquivo (o arquivo original é da Fase 3, suspensa: o texto do ofício vai no corpo da
  mensagem, como hoje em "Iniciar processo").
- Só existe na **homologação** (`NEXT_PUBLIC_LIAME_AMBIENTE=homologacao`) e no ambiente local. Em
  produção, a rota do simulador não existe e a função do banco recusa (`simulacao_desligada`).

## 2. Fluxo

1. **Simular envio do órgão** (`/entrada/simular`): entidade (a do usuário), unidade de destino
   (opcional: "não sei", como num e-mail que chega na caixa geral), órgão de origem (lista dos
   órgãos cadastrados), nome e e-mail fictícios do remetente, assunto, número do documento
   (opcional), texto do ofício. Aviso fixo, sem caixa de confirmação: "Simulação: use só dados
   fictícios. Nada é enviado por e-mail."
2. A mensagem chega em **Entrada** (menu, com o número de novas). Lista: recebida em, órgão,
   remetente, assunto, unidade (ou "a definir"), situação.
3. Quem confere abre a mensagem (acesso registrado) e escolhe uma de duas ações:
   - **Iniciar processo**: abre o "Iniciar processo" atual **já preenchido** (unidade, órgão,
     tipo, número do documento, assunto, texto, recebido em = data da mensagem). A pessoa confere,
     escolhe tema e áreas como hoje e inicia. Nenhum campo ou etapa nova.
   - **Não é processo**: com um motivo curto da lista (duplicada, não é da entidade, sem
     documento, outro). A mensagem sai da lista de novas e fica consultável.
4. Depois de iniciado, o processo segue o fluxo normal (encaminhar, elaborar minuta, responder,
   concluir). O processo mostra "Iniciado a partir da mensagem de <remetente> recebida em
   <data>", com link para a mensagem; a mensagem mostra o NUP.

## 3. Quem faz o quê

| Ação | Quem |
|---|---|
| Simular envio | administração da entidade (homologação). A equipe Liame também, para preparar testes, sem ver a Entrada |
| Ver a Entrada e conferir | administração da entidade e quem pode iniciar processo (perfis `admin_entidade`, `diretor`, `area`) **da unidade de destino**; mensagem "a definir" só a administração e a diretoria executiva |
| Iniciar processo | quem já pode autuar (regra atual de `autuar`) |
| Marcar "não é processo" | os mesmos que podem iniciar |
| Monitora | vê a Entrada das unidades que acompanha, sem agir |

Pergunta aberta ao Rafael: na prática, quem confere a entrada é a diretoria, um protocolo
central ou cada unidade? O padrão acima (unidade de destino; "a definir" na administração) pode
mudar sem mexer no modelo.

## 4. Banco (migração aditiva)

- `mensagem_entrada`: `id`, `entidade_id`, `unidade_id` (nulo = a definir), `orgao_id`,
  `remetente_nome`, `remetente_email`, `assunto`, `numero_documento`, `texto`, `recebida_em`,
  `simulada` (sempre `true` nesta fase), `criado_por`, `situacao` (`nova`, `iniciada`,
  `nao_processo`), `processo_id`, `motivo`, `tratada_por`, `tratada_em`.
- **Imutável no conteúdo:** remetente, assunto, texto e datas nunca mudam nem são apagados
  (trigger, como em `documento`). Só a situação muda, uma vez: `nova` → `iniciada` ou
  `nao_processo`, com registro de quem e quando.
- Funções (`security definer`, `revoke` de `public` e `anon`, `grant` a `authenticated`):
  `simular_mensagem(...)` (recusa fora da homologação por configuração do banco, não só pela
  tela), `marcar_nao_processo(perfil, mensagem, motivo)`, e `autuar` ganha o parâmetro opcional
  `p_mensagem` (padrão nulo): na mesma transação trava a mensagem (`for update`), confere que está
  `nova` e é da mesma entidade e unidade, inicia o processo e marca `iniciada`. Duas pessoas
  iniciando ao mesmo tempo: a segunda recebe `mensagem_ja_tratada`.
- RLS por entidade (dados de uma entidade nunca aparecem para outra) e pela regra da seção 3.
- `acesso_documento`: abrir a mensagem registra o acesso (mesma regra dos documentos).
- O texto da mensagem vira o documento de entrada do processo (cópia, como hoje); a mensagem
  continua guardada como chegou.
- Retenção: segue a D18; mensagens simuladas podem ser descartadas junto com a base de
  homologação.

## 5. Interface

- Menu **Entrada** (com contador de novas) para quem confere; botão **Simular envio do órgão**
  no topo da Entrada, só na homologação, com faixa "Simulação".
- Lista com filtro por situação (Novas / Iniciadas / Não é processo) e por unidade.
- Mensagem aberta: cabeçalho de e-mail (de, para, data, assunto), texto, e os dois botões.
- "Iniciar processo" leva a `/processos/novo?mensagem=<id>`, com os campos preenchidos e um
  quadro "A partir da mensagem de … recebida em …".

## 6. Testes

- **Banco:** simulação recusada fora da homologação; RLS (outra entidade, outra unidade, monitora
  só lê, equipe Liame não vê a Entrada); conteúdo imutável; transição única; `autuar` com
  mensagem (vínculo, data de recebimento, documento); duas sessões iniciando a mesma mensagem;
  registro de acesso.
- **Unidade:** preenchimento do formulário a partir da mensagem; textos.
- **E2E (jornada completa):** simular → aparece em Entrada → iniciar processo com tema → a área
  recebe e encaminha → elabora minuta → diretoria responde e conclui; e "não é processo".

## 7. Fora do escopo e próximos passos

- E-mail real (endereço institucional dedicado ou endereço do Liame informado ao órgão, filtro
  por remetentes cadastrados, triagem): depende de decisão do Rafael, provedor, base legal e
  contrato (D20).
- Leitura do tema por IA na entrada: depois deste teste de usabilidade, com decisão própria.
- Número do processo igual ao do órgão: plano separado (modelo de dados central). Inclui a
  pergunta "segundo ofício do mesmo processo do órgão: junta ao existente ou abre outro?" e, com
  ela, um possível "Juntar a processo existente" na Entrada.
- Entrega: um PR (migração aditiva + telas + testes), rascunho, auditado pelo Codex. Migração no
  Supabase hospedado só depois do merge e do OK do Rafael.
