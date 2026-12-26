# Plano — Pacote Cliente (a partir do protótipo do Figma)

Referência: branch `figma/liame-ux-prototipo`, pasta `docs/figma-ux/` (README + demo Vite em `.demo`).
A demo foi rodada localmente (`tsc` e `build` sem erro) e o roteiro do README foi seguido nas telas Painel, Caixa, Processo, Encaminhar, Incluir documento e Responder ao ente.
Pontos de origem: aba "Feedback 25-12" da planilha de cronograma (itens 1–17 da homologação e notas 1–10 do Figma).

O protótipo é **referência de tela**, não código a copiar. Ele não tem banco, autorização, auditoria nem imutabilidade (o próprio README diz isso). Tudo abaixo segue as regras do CLAUDE.md: histórico só complementado, registro de acesso, dados de uma entidade nunca usados em outra, IA nunca envia nada sozinha.

## Etapa 1 — só tela, sem mudar regra (aprovada pelo Rafael em 26/12/2026)

| # | O que muda | Origem | Onde |
|---|---|---|---|
| 1.1 | Caixa com abas **Entrada · Gerados · Encaminhados · Todos**, nessa ordem, com contagem. "Criados pela área" vira "Gerados". Entrada = recebidos que estão com a área; Gerados = iniciados pela área e ainda com ela; Encaminhados = saíram da área (recebidos ou gerados). Endereço guarda a aba (`?caixa=`). | 1, 3, 9, 12; Figma 9 | `processos/page.tsx`, `lib/processos.ts` (consulta já tem os dados de área aberta/fechada) |
| 1.2 | Filtros rápidos na caixa: Vencidos · Até 3 dias · Mais de 3 dias · Atribuídos a mim · Com retorno, com contagem. | protótipo §1–2 | idem |
| 1.3 | Linha da caixa sem a própria área; mostra só "Recebido de SES/COFIN · …" ou "Criado em GEMOD". | 7; Figma 7 | idem |
| 1.4 | Tirar frases de explicação das telas do cliente (cabeçalhos limpos). | 11 | telas de `(app)` |
| 1.5 | **Iniciar processo** só como botão no topo da caixa; sai do menu; formulário sem o bloco "contexto". | 9; Figma 1, 2 | menu, `processos/novo` |
| 1.6 | Tirar o despacho rápido; a orientação do encaminhamento continua gerando despacho (já gera hoje). | 6 | `processos/[id]/acoes.tsx` |
| 1.7 | Árvore: cada documento mostra a caixa que criou (GEMOD) ou o órgão (SES/COFIN); a raiz mostra o NUP e "Recebido de"/"Criado em". | Figma 10 | `arvore.tsx`, `pasta-arvore.tsx` |
| 1.8 | Botão **Compartilhar** (diálogo): Copiar link + WhatsApp (`wa.me` com o link, nunca com conteúdo). Some o "copiar link" solto. | 17; Figma 4 | `copiar-link.tsx` |
| 1.9 | **Modo escuro**: botão no topo, preferência no navegador (como no protótipo). Tokens escuros no `@theme`. | 10 | layout, `globals.css` |
| 1.10 | Início igual para todos os perfis (mesmo layout de indicadores do protótipo); só o conteúdo muda conforme a área. | "telas diferentes" | `(app)/page.tsx` |
| 1.11 | Ofício ao ente: campos **área destinatária do órgão** e **processo no ente** ("Incluir no processo nº …" / "Novo processo"), só como texto do documento. | Figma 5, 6 | formulário de resposta |

Testes: unidade para as regras de aba (1.1) e filtros (1.2); E2E para abas, iniciar processo, compartilhar, modo escuro e árvore. Prints antes do commit, como combinado.

### Como ficou (PR da etapa 1)

- **Banco:** uma visão de leitura nova, `vw_caixa_area` (migração `20270104120000_caixa_da_area.sql`), para a aba Encaminhados. Nenhuma tabela, coluna, função de escrita ou permissão de escrita muda. Encaminhado = o ato que fechou a linha da área foi o envio dela mesma, sem "manter aberto" (concluir na área, linha fechada por outra área e envio de um ciclo anterior não contam). Testes em `tests/db/caixa-da-area.test.ts`.
- **1.1/1.2:** regras puras em `src/lib/caixa-abas.ts` (testes de unidade); endereços antigos (`?prazo=vencidos|vence_hoje|proximos`, `?ver=meus`, combináveis) mostram exatamente o que mostravam: recebidos e gerados juntos, com o critério de prazo antigo e só os atribuídos à pessoa com `?ver=meus`. Contagens das abas sem filtro; contagens dos filtros dentro da aba. Marcador só na Entrada e em Gerados (marcadores são da caixa).
- **1.5:** "Iniciar processo" já não estava no menu desde o pacote UX; ficou o botão no topo da caixa. O formulário perdeu a frase de cabeçalho; a orientação de LGPD (não pôr dados pessoais no assunto) continua.
- **1.6:** o Liame não tem "despacho rápido" (era do protótipo antigo do Figma). "Elaborar despacho" é o despacho normal e continua; a orientação do encaminhamento já vira despacho.
- **1.7:** cada documento já mostrava a caixa que criou; a raiz agora mostra "Recebido de …" ou "Gerado em …".
- **1.11:** os campos vão para o topo do texto do ofício (o que se vê é o que fica registrado), sem campo novo no banco.

Decisão sobre 1.1 (Rafael): sem "Manter aberto na minha área", o processo sai da Entrada/Gerados e vai para Encaminhados; com a opção marcada, continua só na Entrada/Gerados (não aparece em Encaminhados).

## Etapa 2 — precisa da sua decisão (o protótipo indica o caminho, mas muda banco ou regra)

| # | Decisão | O que o protótipo mostra | Impacto |
|---|---|---|---|
| D1 | **Numeração automática** por caixa emissora, tipo e ano (`DESPACHO Nº 012/2026/HMTJ/HEAL/GEMOD`). A orientação do encaminhamento consome a mesma sequência do despacho. | Ofício aceita ajuste manual do número; despacho não. | Tabela nova de sequência + função no banco (número gerado no servidor, nunca no navegador). Migração nova. |
| D2 | **Editar até assinar**: "Finalizar" deixa de travar; trava ao assinar. Cada versão fica no histórico. | Finalizar ≠ assinar; botão Editar some só quando assinado. | Muda a regra "documento não se edita". Proposta: versões imutáveis (cada edição cria versão nova; a anterior nunca é apagada). Assinatura entra depois (Fase I item 5). |
| D3 | **Editor como o do SEI**: estilos de parágrafo (numerado 1/1.1, alínea, inciso, marcadores, título centralizado), negrito/itálico/sublinhado, recuo, zoom, desfazer; folha com cabeçalho e rodapé. | Implementado com `contentEditable` simples. | Adotar biblioteca de editor (proposta: Tiptap, MIT) e guardar HTML sanitizado no servidor. |
| D4 | **Anexos** (PDF/imagem) incluídos como documento da árvore. | Botão Anexo no Incluir documento. | Storage do Supabase com RLS por entidade, limite de tamanho e tipo, registro de cada acesso (dados pessoais e de saúde). |
| D5 | **Processo que começa interno** (sem órgão de origem, sem prazo do órgão). | Iniciar processo pede só o assunto. | `processo.orgao_id`, `prazo`, `recebido_em` hoje são obrigatórios → migração para torná-los opcionais quando a origem é interna. |
| D6 | **Envio do ofício por e-mail** ao protocolo do ente, de dentro do Liame. | "Simular envio" só registra a movimentação. | Envia dados para fora. Depende do Postmark (Fase I item 2). Até lá: só registrar "enviado por e-mail em…" sem disparo. |

## Ordem sugerida

1. Etapa 1 num PR em rascunho (`claude/pacote-cliente-1`), com prints antes do commit.
2. Suas respostas D1–D6 → plano detalhado da etapa 2 (migrações) → auditoria do Codex → PRs separados: numeração + ofício (D1), versões (D2) + editor (D3), anexos (D4), origem interna (D5). D6 fica com o Postmark.

## Fora deste pacote

Cadastro de entidades e unidades (o README diz que não está no protótipo), assinatura, envio real de e-mail, OCR/IA.
