# Caixa das Ideias do Liame

Tudo o que ainda queremos fazer, num lugar só, separado por tipo. Uma ideia entra aqui assim que
aparece, mesmo sem detalhes. Quando vira fase, ganha plano próprio em [PLANO.md](PLANO.md), passa
pela revisão do Codex e sai daqui com o número da fase. A ordem é decisão do Rafael.

Situação: 💡 ideia · 📝 planejar · 🔨 em andamento · ⏳ pendente (não agora) · ⏸️ suspensa

**Ordem proposta das próximas fases** (recomendação do Codex; decisão do Rafael): 2.5a estrutura e
Ambiente Liame → 2.5b usuários e convites → 2.5c ver como → segurança e endurecimento → 2.3.2
desempenho → homologação e produção separadas → 2.4 caminho da resposta → tempo real → PDF → 3 IA
→ 4 Monitor e diretoria → 5 ML → 6 E-mail.

## 🔒 Segurança

| Ideia | Situação | Observações |
|---|---|---|
| Login com segundo fator (MFA) | 🔨 Fase 2.5a (equipe Liame) | Decisão do Rafael (20/12/2026): autenticador obrigatório só para a equipe Liame. Usuários das entidades entram no dia a dia com e-mail e senha; a autenticação adicional para assinar documentos fica para a fase de assinatura eletrônica. |
| Nome diferente para cada autenticador no QR code | 💡 | Encontrado pelo Rafael na homologação (21/12/2026): no cadastro do fator de contingência, o aplicativo autenticador achou que era o mesmo do principal (os dois QR codes saem com o mesmo nome: Liame + e-mail) e ofereceu substituir, o que apagaria os códigos do primeiro. Proposta: incluir o nome do fator no QR code (ex.: "Liame · reserva") e mostrar na tela a dica "não substitua; adicione como nova conta ou digite a chave com outro nome". |
| Login único com o sistema da entidade (SSO) | 💡 | Se as entidades pedirem. |
| Revisão de segurança por terceiros | 💡 | Antes de clientes reais. |
| Prontidão para escala | 💡 | Recomendação do Codex (auditoria do PR #9). Antes de vender em larga escala: testes de carga com muitos usuários ao mesmo tempo, monitoramento de desempenho, plano de recuperação de desastres e backup com restauração comprovada. Junta com a 2.3.2 e com o ambiente de produção. |
| **Monitoramento de erros e diagnóstico por usuário** | 💡 | Pergunta do Rafael (20/12/2026): hoje **não existe** um registro de erros da aplicação. O que há: o registro administrativo (2.5a, mudanças de estrutura, perfis e estados), o andamento de cada processo e os logs crus da Netlify e do Supabase, que não se consultam por usuário. Proposta: cada erro ganha um código curto que aparece para a pessoa ("Algo deu errado · código A7K2"), sem detalhes técnicos; na equipe Liame, uma tela "Ocorrências" busca por usuário, entidade, data ou código e mostra o que aconteceu (tela, ação, mensagem técnica, versão). Nunca guardar conteúdo de processos, documentos ou senhas; retenção curta (ex.: 90 dias); acesso só da equipe, com registro. Pode usar um serviço de fora (ex.: Sentry), mas isso envia dados para fora: decisão do Rafael. Junta com o "Fale com o Liame": o problema informado já leva o código. |
| Ambiente de produção | ⏳ | Decisão do Rafael (20/12/2026): por enquanto só homologação. Depois: Supabase próprio em plano pago, backup diário com restauração testada, migrações passando antes pela homologação. |
| Testes de desempenho (Fase 2.3.2) | 📝 | Recomendação do Codex. Volume fictício (30+ unidades, milhares de usuários), tempos do Início, Controle, Pesquisa e encaminhamento, planos de consulta e índices. |
| Aprendizado entre entidades com segurança | 💡 aprovado em princípio | Decisão do Rafael (20/12/2026). Contrato com cada entidade (revogável), anonimização antes de sair da entidade, base compartilhada separada, só padrões de classificação (nunca documentos), avaliação de LGPD. Até a fase ser aprovada, vale o isolamento total. |
| Nível de acesso sigiloso | 💡 | Adiado da 2.2. |
| Separar as funções da equipe Liame | 💡 | Sugestão do Codex (2ª auditoria da 2.5). Na 2.5 há um papel único de equipe. Quando a equipe crescer: Proprietário (administração geral), Implantação (entidades e estrutura), Suporte (consultas supervisionadas), Comercial (cadastro e acompanhamento comercial), Monitor (acompanhamento das unidades). |
| Retenção do registro administrativo | 💡 | Proposta de 5 anos, a confirmar juridicamente na fase de produção. |

## 🧭 Usabilidade

| Ideia | Situação | Observações |
|---|---|---|
| Tempo real: a tela reage sem F5 | 💡 | Supabase Realtime, canais privados por área, sem conteúdo nas notificações. Metas: confirmar encaminhamento ≤1,5 s; aparecer no destinatário ≤2 s; contadores ≤3 s; responsável ≤2 s; reconexão ≤5 s. Sem consulta periódica da página inteira; nunca apagar minuta em edição. Inclui o sino interno de notificações. Detalhes no PLANO.md. |
| Tirar `?como=` do endereço (cookie) | 💡 | Adiado da 2.3; muda uma correção do PR #5. |
| Áreas frequentes no envio | 💡 | Adiado da 2.3. |
| Menu no nome do usuário (canto superior direito) | 🔨 Fase 2.5a (troca de área e Sair; "Ver como" na 2.5c) | Pedido do Rafael (20/12/2026). Clicar em "Juliana Costa · Área técnica" abre um menu com: as áreas/perfis da pessoa (trocar a "Área em que estou" de qualquer tela, como a troca de unidade no SEI), "Sair" e, só para a equipe Liame, "Ver como outro usuário". |
| **Melhorar o número do processo** | 📝 Decidido; fica para a fase da IA de leitura do PDF | Pergunta do Rafael (20/12/2026). **Decisão do Rafael (21/12/2026): seguir a mesma lógica do SEI do ente público**, para que o processo tenha o mesmo número lá e aqui e a comunicação fique mais fácil. Exemplo do cabeçalho do documento do SEI: "Referência: Processo nº 202600010082138" (número do processo) e "SEI 96497122" (número do documento). O número será **captado do próprio PDF** quando entrar a IA de leitura do PDF, que também identifica o local de envio; a pessoa confere antes de gravar (a IA nunca grava sozinha). Até lá, segue o NUP do Liame com o número do ofício como referência. Ainda a planejar com o Codex: processo sem SEI de origem, aviso "já existe processo para este número", número próprio dos documentos internos e copiar com um clique. Muda dados centrais. |
| "NUP" claro para quem não conhece | 💡 | Pergunta do Rafael (20/12/2026). NUP = Número Único de Protocolo, o número do processo. Explicar na tela (dica ao passar o mouse) ou trocar o rótulo por "Nº do processo"; o "nº do ofício" é outro número. |
| **Modo escuro e "Meu Liame" (personalização)** | 💡 | Pedido do Rafael (20/12/2026). Modo escuro (claro · escuro · seguir o sistema) e personalização do próprio Liame: cor de destaque, densidade da lista (confortável/compacta), tamanho da letra. Preferência por pessoa, guardada na conta. Cuidado: os prazos (vencido, ≤3 dias) precisam continuar legíveis em qualquer tema (contraste AA). Mais adiante, a entidade poderia ter a própria marca (logo e cor) no ambiente dela. |
| Domínio próprio | 💡 | Ex.: liame.com.br apontando para a hospedagem. Servidor próprio só com motivo concreto. Conta criada pelo Rafael. |

## ✨ Novas funcionalidades

| Ideia | Situação | Observações |
|---|---|---|
| **Ambiente Liame + ambiente do cliente (na homologação)** | 🔨 Fase 2.5a em andamento (plano no PR #8 aprovado com ajustes; banco pronto, interface em construção) | Pedido do Rafael (20/12/2026). A homologação é o Supabase e a Netlify de demonstração de hoje. **Ambiente Liame** (dono do sistema): a equipe Liame cria a entidade e configura cada unidade. **Ambiente do cliente**: perfis da entidade editam o organograma, criam áreas, fazem vínculos e criam usuários. Muda o modelo de dados central e as regras de acesso: plano + revisão do Codex + aprovação. Decisão pendente: como criar usuários (convite por e-mail envia para fora; alternativa é senha inicial). |
| "Minhas lotações" no menu | 📝 Registrada no plano da 2.5b (3ª auditoria do PR #9) | Trocar "Minhas áreas" por "Minhas lotações", agrupadas por unidade; a lotação em uso sempre visível no cabeçalho; lotação padrão ao entrar; manter a lotação escolhida ao navegar pelo menu lateral. O Codex sugere fazer na 2.5a, antes do merge. |
| "Ver como" outro usuário (homologação) | 💡 | Pedido do Rafael (20/12/2026). No ambiente Liame, a equipe escolhe um usuário e vê o Liame como ele vê, para conferir a experiência. Proposta: só leitura (sem agir em nome de ninguém), cada uso registrado, faixa visível "Vendo como Fulano"; em produção, só com autorização da entidade. Entrada pelo menu no nome do usuário. Planejar junto com o ambiente Liame. |
| Linha do tempo da implantação da entidade | 💡 | Sugestão do Codex (2ª auditoria da 2.5). No painel da entidade: "10/01 Implantação iniciada · 12/01 Estrutura configurada · 13/01 Administrador ativado · 15/01 Entidade ativada", montada a partir do registro administrativo. |
| Especialidades + organograma | 📝 | Catálogo fechado mantido pelo Liame (Financeiro, Jurídico, Glosas, Residência, Investimento, Assistencial...). Cada área recebe uma; novas são pedidas ao Liame. Organograma: "ligada diretamente a" (ex.: Gerência de Planejamento · Financeiro · ligada à Superintendência de Planejamento). Classificação manual primeiro, para juntar exemplos para o ML. Planejar junto com o item anterior. |
| Fase 2.4 · Caminho da resposta | 💡 | Elaborar → aprovar → registrar envio → comprovar envio → confirmar recebimento; barra de etapas; processo de origem no Estado/SEI. |
| PDF do ofício | 💡 | Anexar o arquivo (dados pessoais e de saúde), texto/OCR, registro de cada acesso. Antes da IA. |
| Fase 3 · IA de leitura | ⏸️ | Extrai dados do ofício e sugere área, com revisão humana. Depende do PDF, da escolha do provedor e da LGPD. Ação registrada como "Liame (IA)"; nada sai sem clique humano. |
| Fase 4 · Monitor e diretoria | 💡 | Huddle (vencidos, ≤3 dias, parados 4+), pauta, cobranças, painel, PDF. |
| Fase 5 · Aprendizado (ML) | 💡 | Sugestão de área e de resposta, aprendizado contínuo só com decisões humanas, taxa de acerto por especialidade visível. Rafael fornece exemplos sem dados sensíveis. |
| Fase 6 · E-mail | 💡 | Endereço por entidade; o ofício cai numa primeira caixa e vai para a caixa sugerida, sempre com confirmação humana. |
| **Minhas tarefas em Kanban** | 💡 | Pedido do Rafael (20/12/2026). Quadro pessoal com colunas (ex.: A fazer · Fazendo · Feito), cartões que se arrastam e podem ou não apontar para um processo. Pessoal: só a própria pessoa vê. **Mover uma tarefa para "Feito" nunca conclui o processo formal** (observação do Codex). |
| **Minhas anotações** | 💡 | Pedido do Rafael (20/12/2026). Bloco pessoal de notas, separado da anotação da área (Fase 2.2), que é da área inteira. Pode ter dados pessoais: mesmas regras de LGPD. |
| **Meu calendário integrado ao e-mail** | 💡 | Pedido do Rafael (20/12/2026). Agenda com prazos dos processos e compromissos, sincronizada com Outlook/Microsoft 365 ou Google. **Troca dados com serviço de fora:** decisão própria do Rafael (provedor, o que sai, LGPD) antes de planejar. Substitui o item "agenda" de "Chat, agenda, integrações". O Codex recomenda deixar a integração externa para uma etapa posterior. |
| Assinatura eletrônica (gov.br, DocuSign, Clicksign) | 💡 | Adiado da 2.2. Depois da Fase 3; envia documentos para fora. |
| **Li, a assistente de suporte** | 💡 | Pedido do Rafael (20/12/2026). Um bot de suporte com rostinho (a "Li", de Liame) que tira dúvidas sobre como usar o Liame ("como encaminho para duas áreas?"), mostra o caminho na tela e abre um "Fale com o Liame" quando não souber. Responde com base no manual do Liame, nunca com dados de processos de outra entidade; cada resposta marcada como "Li (IA)" e nada é feito sem clique humano. Usa um provedor de IA: mesma decisão de provedor e LGPD da Fase 3. Identidade visual: rosto simples e amigável nas cores do Liame. |
| **Dias ativos (constância, estilo Duolingo)** | 💡 | Pedido do Rafael (20/12/2026). **Divertido, nunca punitivo (Rafael, 21/12/2026):** a ideia é dar vontade de entrar para ir acumulando, não dar medo de perder. Contador de dias ativos, **só dias úteis** (fins de semana e feriados da entidade não contam), com **modo férias** (e afastamentos) que pausa sem perder. "Ativo" = entrou e tratou ao menos uma pendência, não só abriu. O que acumula fica guardado (conquistas, marcos como 10, 30 e 100 dias, total de pendências tratadas); um dia sem uso não apaga nada nem mostra aviso de cobrança, só convida a voltar. Visível só para a própria pessoa por padrão; ranking ou exibição para a chefia só se a entidade decidir, com cuidado para não virar vigilância. |
| **"Fale com o Liame": sugestões e problemas** | 💡 | Pedido do Rafael (20/12/2026). Botão no menu do usuário com duas opções: **Dar uma sugestão** e **Informar um problema**. O Liame anexa sozinho a tela, a hora e a versão (nunca o conteúdo de processos ou documentos); a pessoa pode anexar uma captura de tela, avisada de que não deve mostrar dados pessoais. Cada envio vai para uma caixa da equipe Liame (no ambiente Liame), com situação (recebido · em análise · virou ideia · resolvido) visível para quem enviou. As sugestões aprovadas entram nesta Caixa das Ideias. |
| Chat com monitores, integrações (SGH, RH, Financeiro) | 💡 | Só arquitetura preparada, por enquanto. |

## 🐞 Bugs

| Bug | Situação | Observações |
|---|---|---|
| Nenhum aberto | | Bug encontrado entra aqui com: onde aconteceu, o que era esperado, o que aconteceu e um print (sem dados reais). |

## 🔧 Melhorias das funcionalidades atuais

| Ideia | Situação | Observações |
|---|---|---|
| Envio "para conhecimento" no painel de envio | 💡 | Adiado da 2.3; altera `tramitar`. |
| Anexar processos, sobrestar, blocos internos, operações em lote | 💡 | Adiado da 2.2. |

## ✅ Feito

| Fase | O que entregou |
|---|---|
| 1 · Base | Login, perfis, entidades/unidades/áreas, regras de acesso no banco, CI. |
| 2 · Tramitação | Iniciar processo, caixa da área, documentos, despacho, encaminhar, concluir, responder, histórico, prazos com feriados. |
| 2.1 · Lógica do SEI | Área em que estou, Controle de Processos, Pesquisa, retorno programado. |
| 2.2 · Ferramentas da área | Perfil em uso no banco, modelos, marcadores, anotação, relacionar processos, acompanhamento especial. |
| 2.3 · Usabilidade do dia a dia | Pendências da área no Início, assumir processo, próxima ação, busca por número, prazos lado a lado, Controle em lista. PR #6 (mergeado em 20/12/2026). |
