# Comparativo SEI × Liame

Pedido do Rafael (21/12/2026), junto com a "Diretriz fundamental" do `AGENTS.md`: comparar a
lógica do SEI com o que o Liame já faz, apontar diferenças e burocracias a mais e recomendar o que
fazer com cada uma. **É só análise:** nada aqui muda código ou banco. As recomendações viram
decisões do Rafael e, quando aprovadas, entram no plano da fase correspondente.

## Fontes e limites

- **SEI:** *Manual do Usuário do SEI*, versão 2.5.1 (PEN), enviado pelo Rafael em 19/12/2026. As
  seções citadas (§) são as desse manual. O resumo usado na Fase 2.1 está em
  `docs/sei-referencia.md`.
- **Manual online** (https://manuais.processoeletronico.gov.br/pt-br/latest/SEI/index.html): o site
  recusou a leitura automatizada (HTTP 403 do próprio site) em 21/12/2026.
  - Pendência: conferir as seções citadas na versão atual e as funções que não existiam na 2.5.1,
    como os marcadores.
  - Quando precisar, o Rafael cola o trecho.
- **Liame:** `main` em 5ce8afd (Fase 2.5a incorporada): migrações em `supabase/migrations/`, telas
  em `src/app/` e decisões no `docs/PLANO.md`.
- No Liame, a **unidade** do SEI é a **área** (caixa). A unidade do Liame (hospital) não tem
  equivalente direto no SEI.

## Resumo

| # | Funcionalidade | Situação | Recomendação |
|---|---|---|---|
| 1 | Controle de Processos | Igual ao SEI, **sem operações em lote** | Implementar lote no futuro |
| 2 | Recebidos e Gerados, recebimento | Igual | Manter |
| 3 | Troca de unidade (área) | Igual, com proteção de texto não salvo | Manter; simplificar com as lotações da 2.5 |
| 4 | Iniciar processo | Diferente por desenho (ofício externo) | Manter; avaliar excluir processo |
| 5 | Árvore de documentos | Parcial | Implementar no futuro (documento externo, PDF) |
| 6 | Criar, excluir e cancelar documento | Parcial (sem cancelar) | Implementar cancelamento no futuro |
| 7 | Enviar (tramitar) | Igual, com "conhecimento" a mais | Manter; rever o "conhecimento" (decisão) |
| 8 | Manter processo aberto | Igual | Manter |
| 9 | Atribuição | Igual; "Assumir" a mais (não bloqueia) | Manter |
| 10 | Retorno programado | Igual | Manter |
| 11 | Concluir | **Diferente:** a última área devolve à diretoria, que só encerra respondendo | Manter por desenho; rever a trava da diretoria (decisão) |
| 12 | Reabrir | **Mais restrito:** não reabre depois da resposta | Simplificar (decisão) |
| 13 | Ciência | **Diferente:** só na linha "para conhecimento" e encerra essa linha | Corrigir para a lógica do SEI (decisão) |
| 14 | Relacionar e anexar | Relacionar igual; anexar não existe | Manter; anexar no futuro |
| 15 | Anotações | Igual | Manter |
| 16 | Marcadores | Igual ao SEI atual (não está no manual 2.5.1) | Manter |
| 17 | Acompanhamento especial | Igual | Manter |
| 18 | Sobrestar | Não existe | Implementar no futuro, se houver demanda |
| 19 | Blocos (interno, reunião, assinatura) | Não existem | Fase de assinatura |
| 20 | Nível de acesso e conteúdo | **Mais restrito:** tudo é tratado como "restrito" | Manter (dados de saúde); registrar como divergência aprovada |
| 21 | Pesquisa | **Mais restrita:** área só acha o que passou por ela | Rever junto com a regra V da 2.5 (decisão) |
| 22 | Histórico e andamento | Igual (imutável) | Manter |
| 23 | Assinatura eletrônica | Não existe | Fase própria (requisitos legais) |
| 24 | Responder ao órgão | Só no Liame | Manter (diferencial); rever justificativa |

Divergências para decisão do Rafael: itens 7, 11, 12, 13, 21 e 24 (tabela C1 a C6 no fim).
Divergência já aprovada que precisa ficar registrada: item 20 (decisão (a) da Fase 2.1).

## Burocracias e bloqueios a mais no Liame hoje

Bloqueios, confirmações e justificativas que o SEI não tem. A coluna "Necessário?" aplica a
diretriz: bloqueio só para isolamento, integridade de documento definitivo, obrigação legal e
identidade na assinatura.

| Onde | O que o Liame exige | SEI | Necessário? | Recomendação |
|---|---|---|---|---|
| Diretoria conclui sem responder | Recusa: "A diretoria conclui o processo respondendo ao órgão" | Qualquer unidade conclui (§3.5) | Não: é regra de fluxo, não de segurança | Permitir "Concluir sem resposta ao órgão" (ex.: ofício só informativo), sem justificativa, com registro no andamento |
| Responder com providências ou retornos pendentes | Justificativa de 10 caracteres, que vira documento | Não existe "responder" | Parcial: registrar é útil, exigir texto é burocracia | Trocar por **alerta** com a lista de pendências e um campo **opcional** de observação; o andamento registra que havia pendências |
| Reabrir depois da resposta | Recusa ("Processo já concluído") | Reabre a qualquer momento onde tramitou (§3.6) | Não | Permitir reabrir depois da resposta, com registro (ex.: o órgão pede complemento) |
| Ciência só em "conhecimento" | Ciência só para a área que recebeu para conhecimento, e ela encerra a participação | Ciência no processo ou no documento, por qualquer usuário com acesso, sem encerrar nada (§4.6) | Não | Separar: "Dar ciência" (processo ou documento, qualquer área com acesso) e "Concluir na área" |
| Pesquisa da área | Área só encontra processos por onde passou | Pesquisa traz os processos e esconde o conteúdo restrito (§6.5, §2.8) | Em parte (dados de saúde) | Ver o item 21: decidir junto com a regra V |
| Equipe Liame: justificativa para criar entidade, mudar situação e emergência | 10 a 500 caracteres | Não se aplica | Sim: ato raro, administrativo e de alto impacto | Manter |
| Prorrogar ou cancelar retorno | Só data futura; sem justificativa | Igual (§4.4) | — | Manter |
| Atribuir antes de receber | Recusa | Igual (§4.2) | — | Manter |
| Enviar com retorno pendente | Recusa, salvo manter aberto | Igual (§4.4) | — | Manter |

Na leitura das funções do banco e dos planos não encontrei confirmação a mais em ação rotineira
(encaminhar, despacho, atribuir). As confirmações conhecidas protegem texto não salvo e a
substituição de texto por modelo. As telas não foram percorridas uma a uma para esta análise.

## Detalhe por funcionalidade

Em cada item: **SEI** (o manual), **Liame** (como funciona hoje), **Diferença**, **Recomendação** e
**Impacto** na segurança e na experiência.

### 1. Controle de Processos (§2.4, §4.1)
- **SEI:** processos abertos na unidade, em Recebidos e Gerados. Vermelho para não acessado, preto
  para acessado por alguém da unidade, azul para acessado pelo próprio usuário. Alertas de retorno,
  documento novo e anotação. Operações em lote: enviar, atualizar andamento, atribuir, incluir em
  bloco, sobrestar, concluir, anotar.
- **Liame:** Controle da área com Recebidos e Gerados, vermelho até alguém abrir, "Atribuídos a
  mim", alertas de prazo e de retorno, marcadores e anotações. Início com "Pendências da minha
  área" (2.3). **Sem operações em lote.**
- **Diferença:** falta o lote. O Início com pendências é melhoria do Liame.
- **Recomendação:** implementar no futuro o lote para atribuir, concluir, anotar, marcar e enviar
  (mesmo destino, como no SEI).
- **Impacto:** nenhum na segurança (cada item revalidado no banco). Grande ganho para quem
  movimenta dezenas de processos por dia.

### 2. Recebidos, Gerados e recebimento (§2.4, §4.1)
- **SEI:** o recebimento acontece quando alguém clica no processo em vermelho; o andamento grava
  hora, unidade e usuário.
- **Liame:** abrir o processo pelo Controle, Início, Pesquisa ou link direto com perfil operacional
  registra "Recebido por <nome>". Trocar de área, passar o mouse ou consultar sem área não registra.
- **Diferença:** nenhuma.
- **Recomendação:** manter.
- **Impacto:** nenhum.

### 3. Troca de unidade (§2.2)
- **SEI:** caixa de seleção no topo com as unidades para as quais o usuário tem permissão.
- **Liame:** "Área em que estou" no menu do nome (2.5a). Perfil em uso validado no banco a cada
  requisição. Aviso se houver texto não salvo; proteção contra contexto divergente em duas abas.
- **Diferença:** nenhuma na lógica. O aviso de texto não salvo é melhoria.
- **Recomendação:** manter. A 2.5 (plano v6) organiza o seletor em "Minhas lotações", "Áreas
  subordinadas" e "Outros acessos", com um clique.
- **Impacto:** positivo nos dois.

### 4. Iniciar processo (§3.2, §3.3, §3.7)
- **SEI:** tipo, especificação, interessados, observações, nível de acesso; número automático;
  atribuído a quem abriu. Excluir: só a unidade geradora, sem documentos e nunca enviado.
- **Liame:** "autuar" o ofício recebido: órgão, tipo, assunto, objeto, número e texto do ofício,
  data de recebimento, prazo do órgão, risco e áreas de destino (providências). Número
  `LIA-AAAA.NNNNNN`. Quem autua e continua com o processo fica atribuído. **Não há excluir
  processo.**
- **Diferença:** os campos refletem o caso de uso (ofício externo com prazo). Falta excluir
  processo aberto por engano.
- **Recomendação:** manter os campos. Implementar no futuro "Excluir processo" com as regras do
  §3.7 (unidade geradora, sem documentos além do ofício de origem, nunca enviado).
- **Impacto:** excluir só antes do envio preserva a integridade. Corrige erro de digitação sem
  deixar processo-lixo.

### 5. Árvore de documentos (§3.1, §7.1, §7.8)
- **SEI:** árvore com documentos gerados e externos (digitalizados), ordem alterável (§9.3), PDF do
  processo (§3.8).
- **Liame:** lista de documentos do processo (ofício de origem, despachos, ofício de resposta,
  justificativas). Sem documento externo (arquivo), sem PDF do processo.
- **Diferença:** parcial.
- **Recomendação:** já previsto: "Anexar o PDF do ofício" (fase própria, antes da IA) e PDF do
  processo (painel da diretoria).
- **Impacto:** arquivo com dados de saúde exige cuidado próprio (LGPD: acesso registrado, sem
  arquivo em log).

### 6. Criar, excluir e cancelar documento (§7.2, §7.4, §7.9, §7.10)
- **SEI:** documento não assinado é minuta: a unidade autora edita ou exclui. Assinado: exclui só
  até o primeiro acesso de outra unidade ou o envio. Já oficial: só cancela, com motivo; continua
  na lista sem conteúdo. Número não é reaproveitado.
- **Liame:** rascunho editável e excluível pela área autora (exclusão no histórico). Ao finalizar
  vira documento imutável. **Não há cancelamento.**
- **Diferença:** falta "cancelar documento". A exclusão do assinado "até o primeiro acesso" não se
  aplica, porque o Liame ainda não tem assinatura.
- **Recomendação:** implementar "Cancelar documento" (área autora, motivo, conteúdo inacessível,
  item continua na lista). Cabe na regra do projeto: "não editar nem apagar, só complementar".
- **Impacto:** integridade preservada (nada é apagado). Hoje um documento finalizado por engano
  fica sem saída.

### 7. Enviar processo (§4.3)
- **SEI:** uma ou várias unidades ao mesmo tempo, em paralelo. Enviar conclui na origem, salvo
  "manter aberto". Opções: remover anotação, e-mail de notificação, retorno programado. Lote só
  para os mesmos destinos.
- **Liame:** "Encaminhar para outra área": várias áreas, manter aberto, retorno programado. A
  autuação distingue **providências** de **conhecimento** (a diretoria e a GAS recebem "para
  conhecimento").
- **Diferença:** o SEI não tem papel "para conhecimento": quem recebe trabalha e conclui. No
  Liame, "conhecimento" é uma linha que se encerra com a ciência.
- **Recomendação (decisão do Rafael):**
  - (a) manter "conhecimento", que é útil para a diretoria acompanhar sem virar pendência; ou
  - (b) seguir o SEI: todos recebem igual, e a ciência fica separada (item 13).
  - Recomendo (a), com a ciência corrigida (item 13), porque a diretoria passa a ver a unidade
    toda pela regra V da 2.5.
- **Impacto:** (b) aumenta o volume no Controle das diretorias; (a) diverge do SEI de forma
  pequena e justificável.

### 8. Manter processo aberto (§4.3)
- **SEI e Liame:** iguais. **Recomendação:** manter.

### 9. Atribuição (§4.2, §3.6)
- **SEI:** atribuir a um usuário da unidade, sem impedir os outros. Processo em vermelho não pode
  ser atribuído. Reabrir atribui a quem reabriu.
- **Liame:** igual. Mais "Assumir processo" (2.3), que só vale sem responsável e trata a
  concorrência. A atribuição **não impede** os colegas de agir (`pode_comandar` confere só se o
  processo está aberto na área).
- **Diferença:** "Assumir" é atalho.
- **Recomendação:** manter.
- **Impacto:** positivo.

### 10. Retorno programado (§4.4)
- **SEI e Liame:** iguais.
  - Quem recebeu com prazo só devolve, ou envia a terceiros mantendo aberto (em cascata).
  - O prazo não trava o trabalho.
  - Telas "Para devolver" e "Aguardando retorno".
  - Prorrogar e cancelar por quem deu o prazo.
- **Recomendação:** manter.

### 11. Concluir (§3.5)
- **SEI:** concluir numa unidade não conclui nas outras; o processo termina quando a última
  unidade conclui.
- **Liame:** concluir na área. Se for a última com providências, o processo **vai para a diretoria
  da unidade**, que encerra **respondendo ao órgão**. A diretoria não consegue concluir sem
  responder. Sem diretoria ativa, recusa.
- **Diferença:** a volta automática à diretoria é desenho do Liame (o ofício externo precisa de
  resposta). A trava da diretoria é burocracia quando o ofício não pede resposta.
- **Recomendação (decisão do Rafael):** manter a volta automática à diretoria. Permitir à
  diretoria **"Concluir sem resposta"**, com o motivo escolhido numa lista curta (ex.: "só
  informativo", "respondido por outro meio"), registrado no andamento.
- **Impacto:** nenhum na segurança. Tira um beco sem saída.

### 12. Reabrir (§3.6)
- **SEI:** qualquer unidade por onde o processo passou reabre a qualquer momento, sem novo envio.
- **Liame:** igual enquanto o processo não foi respondido. Depois da resposta, recusa.
- **Diferença:** mais restrito.
- **Recomendação (decisão do Rafael):** permitir reabrir depois da resposta (o órgão pede
  complemento, reitera, contesta). A resposta registrada continua imutável.
- **Impacto:** nenhum na segurança. Evita abrir processo novo para o mesmo assunto.

### 13. Ciência (§4.6)
- **SEI:** ciência no processo ou no documento, por qualquer usuário com acesso. Não pode ser
  cancelada. Ciência no documento vale para o processo. Não encerra nada.
- **Liame:** "Registrar ciência" só existe para a área que recebeu **para conhecimento**, e
  registrar a ciência **encerra** a participação dela. Não há ciência em documento.
- **Diferença:** grande.
- **Recomendação (decisão do Rafael):**
  - "Dar ciência" no processo e no documento, para qualquer perfil operacional com acesso;
    irrevogável; lista de quem deu ciência.
  - Na linha "para conhecimento", a ciência registra e oferece "Concluir na área" ao lado, sem
    fazer as duas coisas num clique só.
- **Impacto:** nenhum na segurança. Aproxima do SEI e dá ao diretor a lista de quem viu o
  documento.

### 14. Relacionar e anexar (§5.2, §5.3)
- **SEI:** relacionar nos dois sentidos, sem hierarquia, desfazível. Anexar junta de forma
  permanente (o mais novo no mais antigo), com o anexado aberto só na unidade que anexa.
- **Liame:** relacionar igual (2.2). Anexar não existe (decisão do Rafael na 2.2: relacionar cobre
  a reiteração).
- **Recomendação:** manter. Anexar no futuro, junto com "excluir processo" (o §3.7 manda anexar
  quando já houve andamento).
- **Impacto:** nenhum agora.

### 15. Anotações (§4.5)
- **SEI e Liame:** iguais: recado da unidade, invisível para as outras, com prioridade.
- **Recomendação:** manter. Anotação em vários processos ao mesmo tempo entra com o lote (item 1).

### 16. Marcadores
- **SEI:** não aparece no manual 2.5.1 (função mais nova). Conferir no manual online.
- **Liame:** da área, paleta fixa, com histórico (2.2).
- **Recomendação:** manter; conferir a aderência quando houver o trecho do manual atual.

### 17. Acompanhamento especial (§6.3)
- **SEI e Liame:** iguais: a unidade continua vendo um processo que já passou por ela, com grupos
  e observação, visível só para ela.
- **Recomendação:** manter.

### 18. Sobrestar (§5.1)
- **SEI:** só com determinação formal e com o processo aberto só na unidade. Suspende a contagem e
  tira do Controle.
- **Liame:** não existe.
- **Recomendação:** implementar no futuro, se as entidades pedirem (ex.: aguardando decisão
  judicial). Avaliar o efeito no prazo do órgão, que é externo e não para.
- **Impacto:** risco de esconder processo com prazo externo correndo. Precisa de alerta.

### 19. Blocos internos, de reunião e de assinatura (§6.4, §8.2, §8.7)
- **SEI:** blocos para agrupar processos (interno), disponibilizar minutas para outras unidades
  (reunião) e coletar assinaturas.
- **Liame:** não existem.
- **Recomendação:** blocos de assinatura e de reunião na fase de assinatura. Bloco interno pode ser
  coberto por marcadores e acompanhamento.

### 20. Nível de acesso e conteúdo (§2.8, §3.4)
- **SEI:** público, restrito ou sigiloso por processo e documento, com hipótese legal. Restrito:
  conteúdo só para as unidades por onde tramitou. Sigiloso: credencial pessoal. O manual recomenda
  que a maioria dos tipos seja pública.
- **Liame:** todo processo é tratado como **restrito**: o texto dos documentos só sai para áreas
  por onde o processo passou, e cada leitura é registrada (decisão (a) da 2.1). Não há sigiloso.
- **Diferença:** mais restrito por padrão.
- **Recomendação:** manter, porque os ofícios trazem dados pessoais e de saúde (LGPD). Registrar
  como divergência aprovada (decisão (a) da Fase 2.1). Sigiloso com credencial fica para quando
  uma entidade pedir.
- **Impacto:** protege dados sensíveis sem custo para quem trabalha no processo.

### 21. Pesquisa (§6.5, §2.8)
- **SEI:** encontra processos e documentos. Em restrito, para as unidades por onde não tramitou,
  mostra o processo e em que documento está o termo, mas não o conteúdo.
- **Liame:** a área encontra só o que passou por ela (ou o que vê pela visibilidade). A
  administração e as diretorias veem a entidade ou a unidade. Busca por número normalizada (2.3).
- **Diferença:** mais restrita para as áreas: não acham processos de outras áreas nem para saber
  que existem.
- **Recomendação (decisão do Rafael), junto com a regra V da 2.5:**
  - (a) manter como está, com a regra V ampliando o que cada caixa vê; ou
  - (b) seguir o SEI: qualquer área acha qualquer processo da entidade por número e assunto, sem
    conteúdo.
  - Recomendo (a): assunto e objeto podem trazer dado de saúde, e (b) mostraria isso à entidade
    inteira.
- **Impacto:** (b) ajuda a evitar processos duplicados; (a) protege dados sensíveis.

### 22. Histórico e andamento (§6.1, §6.2)
- **SEI:** histórico resumido e completo; "atualizar andamento" acrescenta texto que não se edita.
- **Liame:** andamento imutável com quem, quando, área e o retrato do caminho (`ator_rotulo`).
  Correção por novo registro.
- **Recomendação:** manter. "Atualizar andamento" com texto livre entra com o lote (item 1).

### 23. Assinatura eletrônica (§8.3 a §8.7)
- **SEI:** assinatura por login e senha ou certificado, credenciais de assinatura, assinatura por
  outras unidades e em bloco.
- **Liame:** não existe. D7 (2.5): autenticação adicional para assinar fica para essa fase.
- **Recomendação:** fase própria, com requisitos legais (validade jurídica, CPF do signatário).

### 24. Responder ao órgão (só no Liame)
- **SEI:** não tem; o equivalente seria o documento assinado e enviado por e-mail ou protocolo.
- **Liame:** só a diretoria da unidade registra a resposta, que conclui o processo. Com
  pendências, pede justificativa (item da tabela de burocracias).
- **Recomendação:** manter como diferencial. Trocar a justificativa obrigatória por alerta com
  observação opcional.
- **Impacto:** o andamento continua registrando que havia pendências.

## Divergências que precisam de decisão do Rafael

| # | Pergunta | Recomendação |
|---|---|---|
| C1 | Manter o papel "para conhecimento" no envio (item 7)? | Manter |
| C2 | Diretoria pode "Concluir sem resposta" com motivo de lista (item 11)? | Sim |
| C3 | Reabrir depois da resposta ao órgão (item 12)? | Sim |
| C4 | Ciência como no SEI: processo e documento, separada de concluir (item 13)? | Sim |
| C5 | Pesquisa da área: manter restrita ou seguir o SEI (item 21)? | Manter restrita, com a regra V |
| C6 | Resposta com pendências: alerta com observação opcional no lugar da justificativa (item 24)? | Sim |

Cada "sim" vira item de plano (fase própria, depois da 2.5), com revisão do Codex. Nada muda antes
disso.
