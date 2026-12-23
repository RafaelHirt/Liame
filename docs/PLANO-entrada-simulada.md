# Plano: caixa de entrada simulada (v2)

Decisão do Rafael (23/12/2026): antes do e-mail real e da leitura por IA, testar a usabilidade
de ponta a ponta com uma **caixa de entrada simulada**: o documento "chega" como chegaria por
e-mail, o **protocolo central** confere, inicia o processo e o encaminha às áreas, e o fluxo segue
(encaminhamento, elaboração, resposta). Sem provedor de e-mail, sem IA e sem dados reais.

## v2: o que mudou desde a v1 (auditoria do Codex no PR #18 e decisão do Rafael)

| Ponto | Mudança |
|---|---|
| Quem confere (decisão do Rafael) | **Protocolo central** da entidade: uma caixa do Corporativo escolhida pela administração (padrão: Diretoria Executiva). Toda mensagem cai lá; o protocolo inicia o processo e escolhe as áreas. Até a IA encaminhar, é a única entrada. A sugestão do Codex (entradas por unidade além da central) fica para depois: o modelo comporta sem migração destrutiva |
| B1 monitora e conteúdo | monitora não vê a Entrada (nem metadados nem texto); a equipe Liame só simula, não vê a Entrada; o texto só sai por função do banco que registra o acesso na mesma transação; o link no processo segue as mesmas regras |
| B2 concorrência | iniciar e "não é processo" usam a mesma trava (`for update` na mensagem) e reconferem a situação; quem chega depois recebe `mensagem_ja_tratada`; três testes: iniciar × iniciar, iniciar × não é processo, não é processo × não é processo |
| B3 unidade | a unidade informada na simulação é só um dado original ("para": unidade ou "não informada"); quem decide a unidade do processo é o protocolo, na autuação, como hoje (ativa e da mesma entidade). A mensagem guarda o destino original |
| I1 imutabilidade | todos os dados originais imutáveis (seção 4); o documento de entrada do processo é criado **pelo banco** a partir da mensagem guardada |
| I2 produção | simulação desligada por padrão: sem a configuração do banco, envio, lista, contador, abertura e tratamento são recusados. A tela não decide |
| I3 leitura involuntária | links com `prefetch={false}`; o acesso é registrado só na abertura efetiva do texto |
| I4 autuação atual | `autuar` sem mensagem funciona igual (teste de regressão); falha na autuação desfaz tudo e a mensagem continua nova |
| I5 motivo | "Não é processo" abre as opções no próprio botão (Duplicada, Não pertence à entidade, Sem documento, Outro); um clique encerra, sem formulário nem confirmação |

### Conferência do Codex em 7fb91e4 (APROVAR) e confirmação do Rafael

- **Um protocolo só (Rafael):** um protocolo central por entidade, sem protocolo por unidade ou por
  área: a ferramenta precisa ser simples. O que o protocolo envia para uma área fica na área até
  ser atribuído a alguém (regra atual da caixa).
- **Administração:** pode ver a Entrada, mas para iniciar processo vale a regra atual do perfil
  atuante (precisa estar numa área do Corporativo que autue).
- **Data de recebimento:** o banco usa a data da mensagem para o recebimento e o prazo, seja qual
  for o dia em que o protocolo iniciar o processo.
- **Troca da caixa do protocolo:** as mensagens não ficam presas a uma caixa; quem confere é
  calculado na hora, então as novas passam ao novo protocolo (teste).
- **Dependência do PR #17:** a implementação parte da branch do PR #17 (caixa sem ninguém) e só é
  mergeada depois dele.

## 1. O que é e o que não é

- **É:** um formulário de teste em que alguém faz o papel do órgão e "envia" uma mensagem
  fictícia para a entidade, e uma tela **Entrada** onde a mensagem aparece para ser conferida.
- **Não é:** recebimento de e-mail real, encaminhamento de caixa pessoal, leitura por IA,
  anexo de arquivo (o arquivo original é da Fase 3, suspensa: o texto do ofício vai no corpo da
  mensagem, como hoje em "Iniciar processo").
- Só existe onde o banco tem a simulação ligada (`privado.configuracao`, chave `entrada_simulada`,
  ligada na homologação e no ambiente local pela migração do seed, **desligada quando ausente**). Sem
  ela, todas as funções da Entrada recusam (`simulacao_desligada`) e o menu não aparece. A variável
  do navegador só esconde a tela; não autoriza nada.

## 2. Fluxo

1. **Simular envio do órgão** (`/entrada/simular`): entidade (a do usuário; para a equipe Liame,
   a escolhida), "para" (uma unidade ou "não informada", só como dado original), órgão de origem (lista dos
   órgãos cadastrados), nome e e-mail fictícios do remetente, assunto, número do documento
   (opcional), texto do ofício. Aviso fixo, sem caixa de confirmação: "Simulação: use só dados
   fictícios. Nada é enviado por e-mail."
2. A mensagem chega na **Entrada do protocolo** (menu, com o número de novas). Lista: recebida em,
   órgão, remetente, assunto, "para", situação.
3. O protocolo abre a mensagem (acesso registrado) e escolhe uma de duas ações:
   - **Iniciar processo**: abre o "Iniciar processo" atual **já preenchido** (unidade = a do "para",
     se houver; órgão, número do documento, assunto, recebido em = data da mensagem). O texto do
     ofício aparece só para leitura: o banco copia o da mensagem. A pessoa confere, escolhe
     unidade, tema e áreas como hoje e inicia. Nenhum campo ou etapa nova.
   - **Não é processo ▾**: Duplicada · Não pertence à entidade · Sem documento · Outro. Um clique
     encerra. A mensagem sai das novas e fica consultável.
4. Depois de iniciado, o processo segue o fluxo normal (encaminhar, elaborar minuta, responder,
   concluir). O processo mostra "Iniciado a partir da mensagem de <remetente> recebida em
   <data>", com link para a mensagem; a mensagem mostra o NUP.

## 3. Quem faz o quê

| Ação | Quem |
|---|---|
| Escolher a caixa do protocolo | administração da entidade (equipe Liame na implantação), como a caixa máxima: uma caixa ativa do Corporativo; vazio = Diretoria Executiva |
| Simular envio | administração da entidade e equipe Liame (homologação). A equipe não vê a Entrada nem as mensagens depois de enviadas |
| Ver a Entrada, abrir, iniciar, "não é processo" | quem está habilitado na caixa do protocolo (perfil vigente nela) e a administração da entidade. Caixa do protocolo sem usuários habilitados: vale a regra da caixa sem ninguém (sobe pela ligação até a Diretoria Executiva e, depois, à caixa máxima do Corporativo) |
| Monitora | não vê a Entrada |

Iniciar processo exige um perfil que autue para qualquer unidade (perfil do Corporativo, regra atual
de `autuar`); por isso a caixa do protocolo é do Corporativo.

## 4. Banco (migração aditiva)

- `privado.configuracao (chave text primary key, valor jsonb)`: `entrada_simulada = true` só no
  seed local e, com OK do Rafael, na homologação. Ausente = desligada.
- `entidade.caixa_protocolo_id` (nula = Diretoria Executiva), alterada só por
  `definir_caixa_protocolo` (mesmas regras da caixa máxima: situação da entidade, trava, registro,
  trigger contra alteração direta).
- `mensagem_entrada`: `id`, `entidade_id`, `para_unidade_id` (nula = não informada), `orgao_id`,
  `remetente_nome`, `remetente_email`, `assunto`, `numero_documento`, `texto`, `recebida_em`,
  `simulada` (sempre `true`), `criado_por`; tratamento: `situacao` (`nova`, `iniciada`,
  `nao_processo`), `processo_id`, `motivo`, `tratada_por`, `tratada_em`.
- **Imutável:** todos os campos originais (entidade, "para", órgão, remetente, e-mail, número,
  assunto, texto, data, quem simulou, `simulada`) nunca mudam nem são apagados (trigger + sem
  grant de update/delete). Só os campos de tratamento mudam, uma vez, por função.
- Sem `select` direto na tabela para `authenticated`. Funções (`security definer`, `revoke` de
  `public` e `anon`, `grant` a `authenticated`, todas recusando com a simulação desligada):
  - `simular_mensagem(...)`;
  - `entrada(perfil, situacao, pagina)`: lista e contador, só metadados, para quem pode conferir;
  - `abrir_mensagem(perfil, mensagem)`: devolve o texto e grava `acesso_documento` na mesma
    transação;
  - `marcar_nao_processo(perfil, mensagem, motivo)`;
  - `autuar(..., p_mensagem uuid default null)`: com mensagem, trava (`for update`), confere
    `nova`, mesma entidade e permissão de conferir; cria o processo com o documento de entrada
    copiado da mensagem (o texto enviado pela tela é ignorado), marca `iniciada` e grava o vínculo,
    tudo na mesma transação. Sem mensagem, igual a hoje.
  - Iniciar e "não é processo" usam a mesma trava; o segundo recebe `mensagem_ja_tratada`.
- RLS e funções: dados de uma entidade nunca aparecem para outra.
- Retenção: segue a D18; mensagens simuladas saem junto com a base de homologação.

## 5. Interface

- Menu **Entrada** (com contador de novas) para quem confere; botão **Simular envio do órgão**
  no topo da Entrada (e no painel da equipe Liame), só com a simulação ligada, com faixa "Simulação".
- Seletor "Caixa do protocolo" no organograma (ao lado da caixa máxima) e no funil.
- Links da lista e do processo para a mensagem com `prefetch={false}`.
- Lista com filtro por situação (Novas / Iniciadas / Não é processo) e por unidade.
- Mensagem aberta: cabeçalho de e-mail (de, para, data, assunto), texto, e os dois botões.
- "Iniciar processo" leva a `/processos/novo?mensagem=<id>`, com os campos preenchidos e um
  quadro "A partir da mensagem de … recebida em …".

## 6. Testes

- **Banco:** tudo recusado com a configuração ausente ou desligada; quem confere (protocolo,
  administração, caixa do protocolo vazia sobe), quem não (outra área, monitora, equipe Liame,
  outra entidade); todos os campos originais imutáveis; transição única; `autuar` com mensagem
  (vínculo, documento copiado do banco, data de recebimento) e sem mensagem (regressão); falha na
  autuação deixa a mensagem nova; `abrir_mensagem` registra o acesso; três testes de concorrência
  com duas sessões (iniciar × iniciar, iniciar × não é processo, não é processo × não é processo);
  `definir_caixa_protocolo` com as regras da caixa máxima.
- **Unidade:** preenchimento do formulário a partir da mensagem; textos.
- **E2E (jornada completa):** simular → aparece na Entrada do protocolo → iniciar processo com
  unidade, tema e áreas → a área recebe e encaminha → elabora minuta → diretoria responde e
  conclui; "não é processo" com um clique; nenhum registro de acesso só por passar o mouse.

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
