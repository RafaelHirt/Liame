# Referência: lógica de tramitação do SEI

Resumo das regras do SEI usado como base da Fase 2.1. Fonte: *Manual do Usuário do SEI*, versão
2.5.1 (PEN), enviado pelo Rafael em 19/12/2026. As seções citadas são as do manual. A versão é
antiga, mas a lógica de tramitação é a mesma das atuais. Recursos mais novos (marcadores, por
exemplo) não aparecem nele.

Só lógica. O visual do Liame tem padrão próprio.

## 1. Tudo acontece dentro de uma unidade (2.2, 2.4)

- O usuário entra numa unidade e troca pela caixa de seleção no topo. Tudo o que faz fica
  registrado em nome dela.
- No Liame, a unidade do SEI é a **área** (ex.: HMTJ/HEAL/GEMOD).

## 2. Controle de Processos (2.4, 4.1)

- Mostra "todos os processos que estão abertos na unidade", em dois grupos: **Recebidos** (vieram
  de outra unidade) e **Gerados** (criados pela própria unidade).
- O número em vermelho indica um processo remetido à unidade e ainda não acessado. O preto indica
  que alguém da unidade já acessou. O azul indica que o próprio usuário acessou ou agiu na sessão.
- **Recebimento:** ocorre quando alguém clica no processo em vermelho. O SEI grava no andamento
  a hora, a unidade e o login de quem recebeu.
- Alertas na lista: retorno programado a vencer ou vencido, documento novo ou assinado, anotação.
- Operações em lote: enviar, atualizar andamento, atribuir, incluir em bloco, sobrestar, concluir
  e anotar.

## 3. Iniciar processo (3.2, 3.3, 3.7)

- Campos: tipo, especificação (até 50 caracteres), interessados, observações da unidade e nível
  de acesso (obrigatório). O número é automático.
- O processo novo vai para **Gerados** e é **atribuído automaticamente a quem o abriu**.
- O cadastro só pode ser alterado se o processo estiver aberto na unidade.
- **Excluir o processo** só é possível pela unidade geradora, sem documentos e sem nunca ter sido
  enviado, mesmo que não tenha havido acesso no destino. Depois disso, o caminho é anexar a outro
  processo.

## 4. Atribuição (4.2)

- O processo é atribuído a **um** usuário da unidade. Isso não impede outro usuário da unidade de
  trabalhar nele.
- Filtro "Ver processos atribuídos a mim". Ao clicar no login de alguém, aparecem os processos
  dessa pessoa, que podem ser redistribuídos.
- **Processo em vermelho não pode ser atribuído:** primeiro alguém da unidade o recebe.
- Reabrir atribui automaticamente a quem reabriu (3.6).

## 5. Enviar processo (4.3, 3.5)

- Pode ir para uma ou várias unidades ao mesmo tempo, que trabalham em paralelo.
- **Enviar equivale a concluir na unidade de origem**, a não ser que se marque "Manter processo
  aberto na unidade atual".
- Opções no envio: remover a anotação, e-mail de notificação e **retorno programado**.
- Envio em lote só é possível quando todos os processos vão para os mesmos destinos.
- A tela do processo mostra em quais unidades ele está aberto.

## 6. Retorno programado, o controle de prazos (4.4)

- É o prazo que quem envia dá ao destino para devolver o processo. O manual cita como exemplo os
  prazos definidos pelo Ministério Público e pelo Judiciário.
- O ícone muda de cor conforme o prazo se aproxima. O prazo **não tira o acesso nem trava o
  trabalho**.
- **Regra:** a unidade que recebeu com prazo **não pode concluir nem enviar a terceiros**. Ela só
  pode:
  - devolver para quem pediu; ou
  - enviar a terceiros **mantendo o processo aberto em si**. Nesse caso pode dar o seu próprio
    retorno programado a eles ("em cascata").
- A tela "Retorno Programado" tem um calendário e dois quadros:
  - **Processos para devolver**;
  - **Processos aguardando retorno de outras unidades**. Aqui quem deu o prazo pode excluí-lo ou
    prorrogá-lo.

## 7. Concluir e reabrir (3.5, 3.6)

- Concluir numa unidade não conclui nas outras. O processo termina quando a última unidade em que
  está aberto o conclui.
- Processo aberto sem necessidade conta como "em andamento" nas estatísticas. Boa prática: enviar
  ou concluir assim que a etapa da unidade terminar.
- Qualquer unidade por onde o processo passou pode reabri-lo, sem pedir novo envio. Ao reabrir, as
  anotações dela voltam.

## 8. Registros que não se editam (6.1, 6.2, 4.6)

- O histórico tem uma versão resumida e uma completa (data, unidade, usuário e descrição).
- "Atualizar andamento" acrescenta um texto livre que **não pode ser editado depois de salvo**:
  corrige-se com outro registro. O que for essencial ao processo deve virar documento.
- **Ciência** no processo ou no documento substitui um documento só para dizer "vi". Não pode ser
  cancelada. A ciência num documento vale também para o processo.

## 9. Documentos: excluir e cancelar (7.9, 7.10)

- **Excluir** serve para o que "ainda não se estabilizou como oficial". A exclusão fica registrada
  no andamento.
  - Documento não assinado é minuta. A unidade que o fez pode excluí-lo, mesmo que outras unidades
    o tenham visto num bloco de reunião.
  - Documento assinado pode ser excluído só até o primeiro acesso de outra unidade ou até o
    processo ser enviado (enquanto a caneta está amarela).
  - O número sequencial de um documento excluído não é reaproveitado.
- **Cancelar** serve para documento já oficial, por ato formal e com motivo, e só a unidade que o
  gerou pode cancelar. O documento continua na lista, mas o conteúdo fica inacessível.

## 10. Quem vê o quê (2.8, 6.5)

- Nível de acesso por processo e por documento: público, restrito ou sigiloso. O processo segue o
  nível mais restrito entre os seus documentos.
- Processo **restrito** aparece na Pesquisa para todos, mas o conteúdo dos documentos fica
  inacessível para as unidades por onde ele **não tramitou**. Quem não tem acesso vê só o número e
  a descrição dos documentos.
- Processo **sigiloso** não aparece na Pesquisa. O acesso é por credencial pessoal.
- A Pesquisa traz também processos concluídos em todas as unidades. As "observações desta unidade"
  só aparecem na pesquisa da unidade que as escreveu.

## 11. Outras ferramentas da unidade (4.5, 5.x, 6.3, 6.4)

- **Anotação:** recado interno, fora dos autos. Só a unidade que escreveu vê, e pode ter
  prioridade.
- **Sobrestar:** só com determinação formal e só se o processo estiver aberto apenas nesta
  unidade. Suspende a contagem de tempo e tira o processo do Controle de Processos.
- **Relacionar:** liga dois processos nos dois sentidos, sem hierarquia, e pode ser desfeito.
- **Anexar:** junta permanentemente (o mais novo entra no mais antigo). O processo anexado só pode
  estar aberto na unidade que anexa.
- **Acompanhamento especial:** a unidade continua vendo um processo que já saiu dela. Não fica no
  histórico do processo.
- **Blocos internos:** agrupam processos, visíveis só para a unidade.

## 12. Interface do SEI 4 (manuais lidos em 24/12/2026)

Fontes: *Manual Básico do Usuário Interno* da Fiocruz (SEI 4, com prints de telas), *Guia Rápido
SEI 4.0* da Previc e *Novidades das versões 4.0 e 4.1* da UFC. Só estrutura e fluxo.

- **Tela do processo:** árvore à esquerda (número do processo e documentos em ordem de inclusão,
  pastas automáticas a cada 20 itens, sempre mostrando os últimos; abaixo, Consultar Andamento e
  Processos Relacionados). Barra de ícones no topo da direita e o conteúdo selecionado embaixo.
  No 4.1 as ferramentas continuam visíveis com um documento selecionado, e "Incluir Documento"
  aparece também nas ações do documento. Protocolos já lidos ficam marcados em azul.
- **Árvore:** cada nó mostra "Tipo + número + nome na árvore"; a unidade geradora aparece em
  destaque ao lado. Filtro "Linha direta" mostra só documentos de unidades que trocaram o processo
  diretamente com a atual. Botão para copiar o número do processo ou do documento.
- **Gerar documento:** 1) escolher o tipo (os mais usados em destaque, os demais por um ícone);
  2) Texto inicial (Documento modelo, Texto padrão ou Nenhum), Descrição, Nome na árvore,
  Interessados, Destinatário, Classificação, Observações, Nível de acesso. Salvar insere na árvore
  e abre para edição e assinatura.
- **Editor:** só a unidade geradora edita. Estilos pré-definidos, imagens, links, autotextos.
- **Minuta:** documento não assinado é minuta (só a unidade vê, edita e exclui). Assinado e ainda
  não visto por outra unidade continua minuta ("caneta amarela"). Visto por outra unidade ou
  processo enviado: deixa de ser minuta, não se edita nem exclui, só se cancela com motivo.
- **Documento externo:** tipo, data, número, nome na árvore, formato (nato-digital ou
  digitalizado, com tipo de conferência), remetente, interessados, nível de acesso e arquivo
  (PDF preferencial, abre no navegador).
- **Enviar processo:** campo Unidades com busca e "Mostrar unidades por onde tramitou"; Manter
  processo aberto na unidade atual; Remover anotação; Enviar e-mail de notificação; Retorno
  programado em data certa ou prazo em dias (úteis ou corridos). No 4.0 há também reabertura
  programada ao enviar ou concluir.
- **Controle de Processos:** Recebidos à esquerda e Gerados à direita; vermelho = não acessado,
  preto = acessado pela unidade, azul = acessado na minha sessão; atribuição entre parênteses;
  ícones de retorno programado, anotação, marcador e controle de prazo; ações em lote. Filtros por
  marcador e por tipo de processo. O 4.1 tem um Painel de Controle em cartões, configurável.
