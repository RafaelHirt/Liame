# Caixa das Ideias do Liame

Tudo o que ainda queremos fazer, num lugar só. Uma ideia entra aqui assim que aparece, mesmo sem
detalhes. Quando vira fase, ganha plano próprio em [PLANO.md](PLANO.md), passa pela revisão do
Codex e sai daqui com o número da fase. A ordem é decisão do Rafael.

Situação: 💡 ideia · 📝 planejar · 🔨 em andamento · ✅ feito (fica registrado no fim)

## Próximas (ordem proposta)

| # | Ideia | Situação | Observações |
|---|---|---|---|
| 1 | **Especialidades + organograma** | 📝 | Catálogo fechado mantido pelo Liame (Financeiro, Jurídico, Glosas, Residência, Investimento, Assistencial...). Cada área recebe uma especialidade; novas são pedidas ao Liame. Organograma: "ligada diretamente a" (ex.: Gerência de Planejamento · Financeiro · ligada à Superintendência de Planejamento). Classificação manual primeiro, para juntar exemplos para o ML. Muda o modelo de dados central: precisa de aprovação. |
| 2 | **Console do Liame** (ambiente do criador) | 📝 | Área só da equipe Liame: criar entidades, unidades, organograma, manter especialidades, acompanhar implantação. Papel novo acima das entidades, com acesso auditado. Planejar junto com o item 1. |
| 3 | **Fase 2.3.2 · Testes de desempenho** | 📝 | Recomendação do Codex. Volume fictício (30+ unidades, milhares de usuários), tempos do Início, Controle, Pesquisa e encaminhamento, planos de consulta e índices. |
| 4 | **Homologação e produção** | 💡 | Dois projetos Supabase (homologação com dados fictícios; produção em plano pago com backup diário e restauração testada). Migrações passam primeiro pela homologação. |
| 5 | **Domínio próprio** | 💡 | Ex.: liame.com.br apontando para a hospedagem. Servidor próprio só com motivo concreto (contrato, exigência do cliente, custo). Conta criada pelo Rafael. |
| 6 | **Fase 2.4 · Caminho da resposta** | 💡 | Elaborar → aprovar → registrar envio → comprovar envio → confirmar recebimento; barra de etapas; processo de origem no Estado/SEI. |
| 7 | **Tempo real** (a tela reage sem F5) | 💡 | Supabase Realtime, canais privados por área, sem conteúdo nas notificações. Metas: confirmar encaminhamento ≤1,5 s; aparecer no destinatário ≤2 s; contadores ≤3 s; responsável ≤2 s; reconexão ≤5 s. Sem consulta periódica da página inteira; nunca apagar minuta em edição. Detalhes no PLANO.md. |
| 8 | **PDF do ofício** | 💡 | Anexar o arquivo (dados pessoais e de saúde), texto/OCR, registro de cada acesso. Antes da IA. |
| 9 | **Fase 3 · IA de leitura** | ⏸️ suspensa | Extrai dados do ofício e sugere área, com revisão humana. Depende do PDF, da escolha do provedor e da LGPD. Ação registrada como "Liame (IA)"; nada sai sem clique humano. |
| 10 | **Fase 4 · Monitor e diretoria** | 💡 | Huddle (vencidos, ≤3 dias, parados 4+), pauta, cobranças, painel, PDF. |
| 11 | **Fase 5 · Aprendizado (ML)** | 💡 | Sugestão de área e de resposta, aprendizado contínuo só com decisões humanas, taxa de acerto por especialidade visível. Rafael fornece exemplos sem dados sensíveis. |
| 12 | **Aprendizado entre entidades** | 💡 aprovado em princípio | Decisão do Rafael (20/12/2026): sim, com segurança. Contrato com cada entidade (revogável), anonimização antes de sair da entidade, base compartilhada separada, só padrões de classificação (nunca documentos), avaliação de LGPD. Até a fase ser aprovada, vale o isolamento total. |
| 13 | **Fase 6 · E-mail** | 💡 | Endereço por entidade; o ofício cai numa primeira caixa e vai para a caixa sugerida, sempre com confirmação humana. |

## Segurança e escala (antes da expansão comercial)

| Ideia | Situação | Observações |
|---|---|---|
| Login com segundo fator (MFA) | 💡 | |
| Login único com o sistema da entidade (SSO) | 💡 | Se as entidades pedirem. |
| Revisão de segurança por terceiros | 💡 | Antes de clientes reais. |
| Monitoramento de erros | 💡 | Sem dados pessoais nos registros. |
| Backup com restauração testada | 💡 | Junto com o item 4. |

## Melhorias adiadas das fases já feitas

| Ideia | Origem | Observações |
|---|---|---|
| Tirar `?como=` do endereço (cookie) | 2.3 | Muda uma correção do PR #5. |
| Envio "para conhecimento" no painel de envio | 2.3 | Altera `tramitar`. |
| Áreas frequentes no envio | 2.3 | |
| Notificações (sino interno) | 2.3 | Vira parte do item 7 (tempo real). E-mail é envio para fora: decisão própria. |
| Anexar processos, sobrestar, blocos internos, operações em lote, nível de acesso sigiloso | 2.2 | |
| Assinatura eletrônica (gov.br, DocuSign, Clicksign) | 2.2 | Depois da Fase 3; envia documentos para fora. |

## Depois (só arquitetura preparada)

- Chat com monitores.
- Agenda.
- Integrações com SGH, RH e Financeiro.

## Feito

| Fase | O que entregou |
|---|---|
| 1 · Base | Login, perfis, entidades/unidades/áreas, regras de acesso no banco, CI. |
| 2 · Tramitação | Iniciar processo, caixa da área, documentos, despacho, encaminhar, concluir, responder, histórico, prazos com feriados. |
| 2.1 · Lógica do SEI | Área em que estou, Controle de Processos, Pesquisa, retorno programado. |
| 2.2 · Ferramentas da área | Perfil em uso no banco, modelos, marcadores, anotação, relacionar processos, acompanhamento especial. |
| 2.3 · Usabilidade do dia a dia | Aprovada pelo Codex (3ª auditoria); aguarda merge do PR #6. |
