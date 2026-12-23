# Fase 2.5i · Importação do organograma e dos cargos com IA (PLANO v4, implementado no PR A)

v1 auditado pelo Codex em 006c22f: PEDIR MUDANÇAS (B1–B3, I1–I6, S1–S3). v2 (085629e) reauditada:
APROVAR COM AJUSTES (I1–I4, S1–S2), com autorização para implementar o PR A. A v3 registra como os
ajustes entraram no código (seção "Reauditoria da v2" logo abaixo) e os dois desvios da v2. As
seções seguintes continuam valendo onde não foram substituídas. A v4 registra a auditoria do PR #13
(15660a7, PEDIR MUDANÇAS) e a reauditoria (bdeca8e, PEDIR MUDANÇAS) nas seções logo abaixo; onde
elas divergem do resto do plano, elas valem.

## Homologação: ajustes depois do PR #13 (PR #14)

| Pedido ou ponto | O que mudou | Testes |
|---|---|---|
| Documento com página de assinaturas era recusado inteiro (organograma da OSSHMTJ: a última página é o protocolo de assinaturas, com nome, CPF e e-mail) | O **navegador** confere cada página e tira as que têm dados pessoais antes do envio (`src/lib/retirar-paginas.ts`). O original com os dados nunca sai da máquina. Sem etapa nem confirmação nova. Recusa continua quando todas as páginas têm dados ou quando o sinal só aparece somando páginas. O servidor confere de novo os bytes armazenados, como antes. | unidade e E2E abaixo |
| **B1 da auditoria do PR #14**: `removePage` deixava o conteúdo da página retirada dentro do arquivo | O PDF enviado é um **documento novo** (`PDFDocument.create` + `copyPages`) só com as páginas aprovadas; cada página fica só com tamanho, rotação, conteúdo e recursos (sem anotações, links, metadados); dos recursos ficam só os nomes que o conteúdo da página usa (um dicionário compartilhado não leva o formulário da página retirada). O arquivo final é conferido antes do envio: nenhum CPF, e-mail, telefone ou palavra exclusiva das páginas retiradas nos bytes nem nos fluxos descomprimidos, número de páginas certo, texto sem sinal. Se não der para garantir, o envio para com mensagem clara. | unidade com PDFs fictícios reais sem compressão: protocolo some dos bytes, objetos e metadados; recurso compartilhado com formulário de CPF não vai junto e o formulário da página mantida fica; página em imagem preservada na ordem. Nos dois PDFs públicos da homologação (local, sem versionar), o texto do protocolo não está mais nos bytes |
| **B1 da reauditoria (bb863c6)**: formulário mantido carregava, nos próprios recursos, o formulário do protocolo; o texto em hexadecimal escapava da conferência | Poda **recursiva**: um analisador de verdade lê o conteúdo (strings literais e hexadecimais, nomes com `#xx`, arrays, dicionários, imagens embutidas) e, por operador (`Do`, `Tf`, `gs`, `sh`, `cs`, `scn`, `BDC`), guarda só o recurso usado; formulários, padrões, máscaras (`SMask`/`G`) e fontes Type3 têm os próprios recursos podados do mesmo jeito; formulário sem recursos próprios passa os nomes para o pai. Conferência do arquivo novo, que interrompe o envio se falhar: (a) refazer a poda não tira nada e não sobra formulário, imagem ou padrão que nenhuma página desenhe; (b) nada exclusivo das páginas retiradas nos bytes, fluxos descomprimidos e strings (latin1, UTF-16, hexadecimal), CPF e telefone também só com dígitos; (c) aparência igual (abaixo); (d) texto sem sinal. | unidade: o cenário da reauditoria (formulário aninhado + hexadecimal) e a variante comprimida (Flate) com UTF-16, com renderização igual pixel a pixel; testes do analisador. Nos dois PDFs públicos da homologação (local): todas as páginas mantidas idênticas pixel a pixel |
| **B1 da reauditoria em dd701f6**: XMP (UTF-16) preso a formulário mantido levava o e-mail do signatário | Antes da montagem, as chaves de metadados (`Metadata`, `PieceInfo`, `LastModified`, `AF`, `OPI`, `StructParent(s)`) saem de todos os objetos, inclusive formulários, imagens e dicionários embutidos; os fluxos de metadados ficam inalcançáveis e não entram no arquivo novo. A conferência recusa o arquivo se sobrar alguma dessas chaves ou fluxo de metadados ou arquivo embutido, e passa a ler todo fluxo também em UTF-16 (as duas ordens de bytes e os dois alinhamentos). | unidade: XMP em UTF-16BE no formulário e UTF-16LE na imagem, mais `PieceInfo`; e-mail e nome ausentes em latin1 e nas duas ordens de UTF-16; aparência igual pixel a pixel. Sem a remoção, a conferência já barra o envio (duas camadas) |
| **I1 da reauditoria em dd701f6**: leitura concluída podia aparecer como interrompida | "Leitura interrompida" só depois que o servidor confirma: ao chegar o prazo, ou ao voltar para a aba, uma última consulta agrupada; se terminou, a página atualiza; o prazo devolvido pelo servidor substitui o carregado. | E2E: aba oculta, leitura termina e prazo vence; ao voltar, mostra "Pronta para conferir" |
| **Homologação (depois do PR #14)**: organograma do CRER recusado com "não consegui retirar com segurança" | Falso alarme da conferência: a palavra "Document" da página de assinaturas batia em "documentation", na licença embutida numa fonte da página mantida. Palavras passam a ser procuradas inteiras; CPF, e-mail, telefone e dígitos continuam em qualquer posição. A mensagem de recusa agora diz qual página tem dados pessoais. | unidade: fonte com licença ("documentation") passa; a mesma palavra inteira num fluxo mantido continua barrando. PDFs reais (CRER, AGIR, OSSHMTJ, HEAL): página de assinaturas retirada, páginas mantidas idênticas pixel a pixel |
| **I1 da auditoria do PR #15**: a regra de palavra inteira valia só na conferência; ao escolher as palavras exclusivas, "Valente" (sobrenome) era descartado por estar dentro de "equivalente" na página mantida | A escolha das palavras exclusivas usa a mesma regra (`aparece`): palavra só conta como presente nas páginas mantidas se estiver inteira. CPF, e-mail, telefone e dígitos sem mudança. | unidade: sobrenome inteiro num recurso interno recusa; só dentro de outra palavra passa; palavra inteira também na página mantida passa; CPF só com dígitos no meio de outra sequência recusa. Sem a correção, o teste falha |
| **I1 da reauditoria em fb187f2**: resposta atrasada (consulta dos 4 s chegando aos 5,2 s) interrompia leitura que terminou no meio | Quem decide o vencimento é o **servidor**: `vencida` só vem verdadeira se a leitura continuava pendente numa consulta iniciada depois do prazo (+2 s de margem para relógios). O navegador nunca declara "interrompida" pelo próprio relógio; resposta antiga não sobrepõe uma mais nova. Regras em `src/lib/acompanhar-leituras.ts`. | unidade (relógio simulado): o cenário do Codex; interrupção só com confirmação; conclusão normal; aba oculta e volta |
| **I2 da reauditoria em fb187f2**: resposta vazia depois do prazo gerava 11 consultas em 10 s | Falha (erro, lista vazia ou incompleta) volta como `ok: false`, diferente de resultado; a tela mantém o último estado e espera cada vez mais (4, 8, 16, 32 s, até 60 s); uma consulta por vez; continua agrupada e parada com a aba oculta. | unidade: falhas e respostas vazias depois do prazo (no máximo 2 consultas em 10 s, intervalo mínimo de 8 s e máximo de 60 s); consulta lenta não gera consulta simultânea; volta ao ritmo normal após resposta válida |
| **I1 da reauditoria**: imagem com nome codificado (`/Im#201`) sumia e a página ficava em branco | Nomes decodificados (`#xx`) e comparados com o nome decodificado do recurso. Conferência de aparência antes do envio: cada página mantida tem de gerar a **mesma lista de operações de desenho** do pdf.js que a original e o mesmo texto; senão o envio para. | unidade: página com `/Im#201` renderizada antes e depois (pdf.js + canvas, só nos testes) sem nenhum pixel diferente |
| **I2 da reauditoria**: lista de unidades consultava sem fim uma leitura interrompida | Uma consulta para todas as leituras em andamento (`situacaoImportacoes`, com o prazo da tentativa); nada com a aba oculta (consulta ao voltar); quando o prazo vence, a consulta para e a linha mostra "Leitura interrompida". | E2E: destino fixo pela linha de uma unidade que já existe; a linha muda sozinha de "Lendo…" para "Pronta para conferir"; com o prazo vencido mostra "Leitura interrompida" e não faz mais consultas |
| **S1/S2 da reauditoria** | "Caber na tela" considera largura e altura e centraliza a árvore (ao abrir, não diminui abaixo de 60%). E2E de Ctrl + roda e de arrastar o fundo sem mudar caixa de lugar. | E2E |
| **I1**: protocolo de assinaturas sem CPF (só nome e e-mail) ou com CPF mascarado passava | Sinal novo `assinaturas`: contexto de assinatura eletrônica (protocolo de assinaturas, assinado eletronicamente/digitalmente, signatário, certificado de assinatura, trilha de auditoria…) junto com e-mail, CPF (mesmo mascarado) ou endereço IP. CPF mascarado ("CPF ***.153.462-**") também é sinal. Rodapé "assinado eletronicamente pela Diretoria" sem identificador não conta. O banco aceita o sinal novo na verificação do servidor. | unidade: protocolo só com nome e e-mail sai; CPF mascarado sai; rodapé sem identificador fica. Banco: `assinaturas` descarta a importação como os outros sinais. No PDF do HEAL, a página 4 (protocolo com e-mail) agora sai |
| **I2**: cargo hospitalar composto tirava a página | O nome de pessoa é procurado nos pedaços entre palavras de cargo e de área (vocabulário hospitalar ampliado: segurança do paciente, tecnologia da informação, terapia intensiva, centro cirúrgico…). Retirada automática só para sinais de alta confiança; **remuneração individual** não some em silêncio: o arquivo volta com o número da página, para enviar sem ela. | unidade: plano de cargos hospitalar com 5 cargos compostos fica inteiro; salário de pessoa identificada recusa com a página |
| **S1**: páginas retiradas só no nome do arquivo | Colunas `paginas_originais` e `paginas_retiradas` (migração `20261231120000`), gravadas por `adicionar_arquivo` com validação; a conferência mostra "Página 6 retirada automaticamente por conter dados pessoais. 5 de 6 páginas usadas na leitura." logo acima do documento. O nome do arquivo fica como o original. | banco: páginas repetidas, fora do total, sem sobrar página ou sem total são recusadas; E2E: linha na conferência e colunas gravadas |
| Envio confuso ("Onde" numa janela separada) | **Importar documento na própria linha** do Corporativo e de cada unidade: a janela já abre com "Para: Corporativo" (ou a unidade), sem escolher de novo. Unidade nova a partir de documento fica no painel ao lado. A conferência mostra o destino abaixo do título. | E2E: botão da linha do Corporativo abre com "Para: Corporativo"; painel abre "Para: Unidade nova" |
| Espaço mal usado | Conteúdo do painel até 100rem de largura (antes 72rem); a linha da unidade se reorganiza (contagem e botões descem quando falta espaço) e o nome não é mais cortado com reticências. | E2E e capturas |
| Organograma difícil de ampliar, abrir e mudar | Barra de visão no organograma: diminuir/ampliar, "Caber na tela" (abre já ajustado à largura), 100% e **tela cheia** (com o painel da caixa ao lado; Esc sai). Ctrl + roda do mouse amplia; arrastar o fundo navega. Nome da caixa em até duas linhas, com o nome completo ao passar o mouse. Na conferência, o documento original também abre em tela cheia e a coluna dele ficou mais larga. | E2E: ampliar muda o zoom; tela cheia com o painel; Esc sai; documento da conferência em tela cheia |
| Linha "Importação · … Lendo…" parada na lista de unidades | A lista acompanha a leitura e atualiza sozinha quando ela termina (só a situação é consultada). Na homologação, as duas leituras feitas terminaram em cerca de 40 s (US$ 0,13 e 0,14). | manual |

## Reauditoria do PR #13 (bdeca8e): o que mudou

| Ponto | Correção | Testes |
|---|---|---|
| B1 PDF parcialmente digitalizado | Texto conferido **página a página** (`src/lib/verificacao-pdf.ts`): uma página com menos de 20 caracteres marca o arquivo como sem texto, e páginas com muito texto não compensam. Em produção, `iniciar_leitura` recusa (`importacao_sem_texto`) antes de reservar e antes de qualquer transmissão. Homologação segue igual. | unidade com PDF real pelo extrator: misto (1 página de texto + 2 digitalizadas) = sem texto; banco: sem texto em produção recusado |
| I1 remuneração individual | **Uma** ocorrência basta: valor em dinheiro logo depois de um nome de pessoa de alta confiança (3+ palavras, conectivo como "da/de/dos" ou prenome comum), também em MAIÚSCULAS e com tudo na mesma linha. Salário por cargo continua passando (lista de palavras de cargo, caixa e tabela). | unidade com PDFs fictícios reais: uma e duas ocorrências, na mesma linha, em maiúsculas; plano de cargos em linhas e numa linha só passa |
| I2 sucesso parcial no lote | A limpeza confronta os caminhos pedidos com os objetos que o Storage devolveu como removidos; os que faltam são conferidos um a um (listagem da pasta) e só os comprovadamente ausentes saem do banco. O resto fica pendente, com falha na execução. Formato da resposta do Storage conferido no Supabase local. | unidade: lote de 100 com 98 devolvidos, 1 ausente confirmado e 1 ainda presente |
| I3 nova leitura sem original | `iniciar_leitura` exige o conjunto completo no armazenamento antes de reservar (`importacao_expirada`); `arquivos_removidos` encerra (descartada) a importação com erro ou enviada que perdeu o original; a tela pede envio novo. | banco: erro + original apagado não cria tentativa nem consome cota |
| S1 acesso simultâneo | Trava por pessoa e arquivo antes da conferência dos 5 minutos. O registro representa uma **janela de acesso autorizado de 5 minutos**: aberturas dentro dela aparecem como um acesso. | concorrência: duas aberturas simultâneas, um registro |
| S2 documentação | Máximo da reserva com imagens (US$ 2,17) e `count_tokens` transmitindo o documento, na migração, na Edge Function e aqui. | — |

### Conferência final (251b52d, APROVAR COM AJUSTES): o que mudou

| Ponto | Correção | Testes |
|---|---|---|
| I1 cargo antes do nome | Quando a sequência começa por cargo, caixa ou tabela, essas palavras são puladas e o nome é procurado no resto ("Gerente Administrativo Maria da Silva", "Enfermeira Ana Paula Costa"). Vocabulário de cargo ampliado (enfermagem, plantão, noturno…); só cargo continua passando. | unidade com PDFs fictícios reais: os dois casos do Codex e um em maiúsculas numa linha só; plano de cargos com "Tecnico de Enfermagem Plantao Noturno" e "Coordenador de Unidade Assistencial" passa |
| I2 remoção imediata do recusado | A mesma garantia da limpeza diária, num código só (`armazenamento` + `removerConfirmado` em `_shared/limpeza.ts`): o arquivo recusado só é marcado como removido se o Storage o devolver ou se a ausência for conferida; senão fica pendente para a limpeza diária. | unidade: resposta vazia sem erro com o arquivo ainda lá não confirma; arquivo que saiu confirma pela conferência; conferência com erro não confirma. Conferido também contra o Storage do Supabase local |

### Requisito antes de clientes reais: OCR (decisão do Rafael)

Organogramas costumam chegar como imagem. Hoje, em produção, imagem e PDF com página digitalizada
são recusados (a verificação de dados pessoais precisa do texto). **Antes de liberar a importação
para clientes reais**, entra uma verificação por OCR em segundo plano, sem etapa nova na tela. Não
foi implementada nesta rodada: depende de decisão do Rafael (serviço, custo e onde o texto
extraído passa).

Caso para o teste do OCR (sugestão da conferência final): página digitalizada com cabeçalho ou
rodapé em texto acima de 20 caracteres. Hoje ela conta como página com texto; o OCR deve conferir
o conteúdo em imagem da página inteira.

### Medir na homologação (antes de produção)

| Cenário | Medir |
|---|---|
| Organograma em imagem | tempo até começar a leitura |
| PDF de 10 páginas | tempo da verificação no servidor |
| PDF de 60 páginas | tempo e memória da função da Netlify |
| 5 arquivos somando 32 MB | limites da função (tempo, memória, corpo) |
| Opus × Sonnet | precisão, tempo e custo (tabela S2) |

## Auditoria do PR #13 (15660a7): o que mudou

| Ponto | Correção | Testes |
|---|---|---|
| B1 leitura direta do Storage | Sem política de leitura para usuários no bucket `importacao` (`pode_ler_arquivo` removida). Único caminho: a rota do servidor `…/importacao/[importacao]/arquivo/[arquivo]` chama `registrar_acesso_arquivo` com a sessão de quem pede (confere usuário, entidade e arquivo e grava o acesso) e só então busca os bytes com a chave de serviço. Sem registro, sem documento (403). Sem cache. | banco: administrador legítimo não lê `storage.objects`; função grava antes de devolver; recusa registrada; arquivo removido; E2E: um registro por documento aberto |
| B2 barreira só no navegador | Verificação independente no **servidor do Liame** (ação do Next, Node, sem o limite de CPU da Edge Function) antes de fechar o envio: baixa os bytes armazenados, confere tamanho, tipo pelos bytes, SHA-256, páginas, texto e sinais de dados pessoais (agora com **remuneração individual**: linha com valor em dinheiro e nome de pessoa; contracheque/holerite/folha com valores). `registrar_verificacao` (só chave de serviço). Com sinal: importação descartada, arquivo apagado na hora, registro só com o tipo do sinal. `confirmar_envio` e `iniciar_leitura` exigem verificação sem sinal e com hash igual ao declarado. **Política de digitalizados:** imagem ou PDF sem texto verificável vai para a leitura só em homologação (documentos fictícios ou públicos, D20); em produção é recusado até existir verificação por OCR. **D20 no banco:** em produção nada vai para a IA enquanto `plataforma_config.ia_dados_reais` for falso (o Rafael liga por SQL depois de conferir base legal, contrato, acordo com a Anthropic e retenção). Texto do aviso corrigido: o original fica guardado, com acesso registrado, até os prazos de retenção. Sem caixa de confirmação. | unidade: remuneração individual barra, salário por cargo passa; banco: só serviço verifica, sinal descarta, hash diferente, D20 e sem texto em produção; E2E: arquivo lido verificado no servidor |
| I1 ambientes | Limpeza no ambiente próprio `supabase-limpeza` (sem aprovação, só `main`), com credencial própria `LIMPEZA_TOKEN` (só chama a função; sem acesso ao banco nem ao Storage). Publicação continua no `supabase`, com aprovação do Rafael. | CI: limpeza recusa outra credencial (401) e roda com o token |
| I2 limpeza | `retencao_importacoes` encerra leituras vencidas abandonadas. `arquivos_para_remover` em lotes por cursor, sem limite fixo; a função percorre tudo até acabar ou até o tempo; confere cada erro; lote que falha não é marcado e volta na próxima execução; resposta 500 e registro `importacao.limpeza` em qualquer falha (a execução do GitHub falha). `arquivos_removidos` só registra o que mudou agora (repetir é seguro). **Fim de contrato (D18):** `encerrar_retencao_entidade` (equipe, segundo fator, justificativa) marca os originais das importações aplicadas para sair na próxima limpeza; o registro fica. | banco: tentativa abandonada expira; 1.105 arquivos por cursor; fim de contrato; repetição; unidade: falha parcial do Storage, mais de 1.000 arquivos, tempo esgotado |
| I3 reserva | Até **60 páginas por importação** (soma dos PDFs, conferida no servidor). Reserva calculada pelo conjunto: 10 mil tokens fixos + 4 mil por página + 6 mil por imagem + 32 mil de saída, a US$ 5/25 por milhão (só PDFs: até US$ 2,05; 60 páginas de PDF + 4 imagens: até US$ 2,17, o máximo). Antes de enviar, a Edge Function conta os tokens exatos (`count_tokens`) e não envia se puder passar da reserva. A contagem não é cobrada, mas **também transmite o documento à Anthropic**: por isso ela vem depois da verificação de dados pessoais e da D20. | banco: reserva de 60 páginas = 2,05; concorrência: duas importações disputando o restante do teto, só uma reserva |
| I4 autorização depois das travas | `aplicar_importacao` confere de novo permissão e suspensão depois das travas (importação, estrutura e linha da entidade em `for share`). | concorrência com duas sessões: suspensão gravada durante a espera; conta da equipe desativada durante a espera |
| I5 caixas na conferência | Caixas só do destino, filtradas no banco, todas as páginas, ordem `sigla, id`; unidades também paginadas (`src/lib/importacao-dados.ts`). | unidade: 1.105 caixas com teto de 1.000 por pedido |
| I6 registros na atualização | Enquanto lê, a tela consulta só a situação e recarrega uma vez no fim. O documento só carrega com a conferência visível; o acesso é registrado na entrega efetiva dos bytes, um por pessoa e arquivo a cada 5 minutos (o navegador pode buscar de novo na mesma visita). | banco: nova busca sem registro duplicado; E2E: exatamente um registro |
| S1 reaproveitamento | O hash usado para oferecer a leitura anterior só vale depois de conferido no servidor (`sha256_verificado = sha256`, exigido em `confirmar_envio`). | banco: hash diferente não confirma |
| S2 retorno de `confirmarEnvio` | Recusa na verificação ou no fechamento aparece na hora, na janela, com os arquivos mantidos. Se a leitura não começar depois do envio, a tela da importação mostra o motivo e oferece ler de novo. | E2E: mais de 60 páginas somadas mostra o motivo e mantém os arquivos |
| S3 importação pela administração | Pendente, na ordem das fases: hoje a importação fica no Ambiente Liame (equipe, `obterSessaoLiame`). A tela para a administração do cliente entra com a área do cliente, sem mudar o banco (as funções já aceitam quem configura a entidade). | — |

## Reauditoria da v2: o que mudou na implementação

| Ponto | Como ficou | Teste de regressão |
|---|---|---|
| I1 versão da estrutura | `area` e `cargo` não têm `atualizado_em`: tabela `privado.estrutura_versao` (uma linha por entidade), somada por gatilhos em `area`, `unidade` e `cargo`. A importação guarda a versão da leitura e a tela avisa quando mudou. **A versão não bloqueia:** `aplicar_importacao` pega `privado.trava_estrutura`, revalida tudo linha a linha e só recusa as linhas afetadas | `importacao.test.ts` › "I3: caixa criada por outra pessoa…" (conflito só na linha; caixa sem relação não impede) |
| I2 cota × reserva | Falha técnica **devolve a cota diária**, mas a **reserva financeira fica** enquanto a cobrança for incerta (`custo_incerto`). Reserva por tentativa: US$ 2,05 (250 mil tokens de entrada + 32 mil de saída na tabela mais cara, a do modelo de reserva). Custo real substitui a reserva quando a resposta chega, inclusive atrasada | "I2: teto mensal mantém a reserva…" (teto 4,10); "cota diária por entidade (falha técnica não conta)" |
| I3 retenção | Proposta, conferência e nome dos arquivos são apagados 7 dias depois de encerrada (aplicada, descartada ou com erro); arquivo enviado sai do armazenamento 7 dias depois de descartada/erro. Ficam só metadados de auditoria (tamanho, tipo, SHA-256, datas, tokens, custo). Resposta bruta da IA e mensagens técnicas nunca são gravadas | "retenção" (2 testes) |
| I4 ordem em `iniciar_leitura` | Uma transação: autoriza → trava a importação → encerra tentativa vencida → regulariza a situação → valida → reserva cota e orçamento (trava global de orçamento) → abre a tentativa | "I4: tentativa vencida…", "I4: leitura interrompida…", concorrência "duas leituras da mesma importação" e "última cota do dia" |
| S1 reaproveitar | Pelo conjunto inteiro: SHA-256 de (papel:sha256 ordenados + destino), só na mesma entidade | "mesmo conjunto de arquivos e destino oferece a leitura anterior; outro conjunto, não" |
| S2 Opus × Sonnet | Tabela abaixo, preenchida na homologação com os mesmos documentos fictícios/públicos | — |

**Desvios da v2 (registrados para a auditoria):**
1. A barreira de dados pessoais roda **no navegador, antes do envio** (texto do PDF via `unpdf`):
   a Edge Function tem 2 s de CPU, pouco para extrair texto de PDF grande, e assim o arquivo
   recusado nem sai da máquina. Imagens não têm texto: valem o aviso fixo na tela e a D20.
2. A limpeza diária roda por um workflow agendado do GitHub que chama `limpar-importacoes` com a
   chave de serviço (não por `pg_cron`, que exigiria guardar a chave no banco).
3. Abrir o documento original na conferência grava `importacao.ver_documento` no registro
   administrativo antes de gerar a URL assinada (5 minutos).

### S2: comparação Opus 5.6 × Sonnet 5.6 (preencher na homologação)

Mesmos documentos, mesma conferência. Muda o modelo em `plataforma_config.ia_modelo`.

| Documento | Modelo | Caixas corretas | Ligações corretas | Cargos corretos | Caixas inventadas | Correções manuais | Tempo | Custo (US$) |
|---|---|---|---|---|---|---|---|---|
| | claude-opus-5-6 | | | | | | | |
| | claude-sonnet-5-6 | | | | | | | |

Pedido do Rafael (22/12/2026): "Vamos colocar a IA para ler. [...] Vamos fazer direto tudo correto,
porque se não dá retrabalho depois. [...] Quero deixar pronta essa parte do fluxo do cadastro da
entidade + unidade para depois focar na área do cliente."

Já decidido pelo Rafael:
- a IA lê organogramas e planos de cargos (envio para fora autorizado: API da Claude);
- o fluxo é: cria a entidade e então sobe os arquivos;
- versão definitiva, sem solução provisória.

Não muda nada da 2.5b1 (funil de 7 etapas, regras de recebimento, permissões). A 2.5b2 continua
parada. Quem não tem documento continua cadastrando à mão, exatamente como hoje.

## O que o site da transparência oferece (verificado em 22/12/2026)

- A página do Estado só lista links para o portal de cada organização social, e cada portal é
  diferente (HMTJ: Fluig na porta 8443; Agir: lista carregada por script).
- Organogramas são imagens ou PDFs; planos de cargos, PDF ou imagem.
- **Conclusão:** buscar pelo link é frágil. A equipe baixa o arquivo e o envia no Liame. O link do
  portal pode ser guardado na entidade como referência (campo opcional), sem busca automática.

## Fluxo para quem usa (sem etapa nova no funil)

**Escolher onde → enviar arquivos → conferir → aplicar.**

1. Etapa 1 · Entidade: igual. Campo opcional novo: **Portal da transparência** (só referência).
2. Etapa 2 · Unidades: botão **Importar de documento** (no topo da etapa e em cada unidade).
   - Onde: **Corporativo**, uma unidade existente ou "criar a unidade a partir do documento".
   - Arquivos: **organograma**, **plano de cargos** ou os dois (S3). PDF, PNG, JPG ou WEBP. Até 5
     arquivos por importação.
   - Aviso fixo, sem caixa de confirmação: "Envie só documentos institucionais (organograma, plano
     de cargos). Não envie documentos com dados de pacientes, CPF, telefones ou salários
     individuais." (B1)
3. A IA lê em segundo plano. A tela mostra "Lendo…" e o funil continua livre.
4. **Conferência** (I4, S1):
   - à esquerda, o documento original com zoom; à direita, a árvore proposta, editável;
   - cada caixa: incluir (marcado), nome, sigla sugerida, ligada a;
   - a IA **sugere** qual caixa é a Diretoria (da unidade) ou a Diretoria Executiva (Corporativo);
     quem confere pode trocar com um clique;
   - linhas pontilhadas ou consultivas não viram "ligada a": aparecem como observação;
   - ligações e caixas com leitura duvidosa vêm destacadas com "conferir" (sem bloquear);
   - **Adicionar caixa** na própria árvore, para o que a IA não viu;
   - sigla igual à de uma caixa existente: a linha fica destacada com duas escolhas, **usar a
     existente** ou **criar com outra sigla**. Nada altera uma caixa existente;
   - cargos com as mesmas caixas de marcar da etapa 3 (entidade toda / Corporativo / unidades).
5. **Aplicar:** um clique grava tudo de uma vez. Se algo mudou na estrutura enquanto a conferência
   estava aberta, nada é gravado e só as linhas em conflito ficam destacadas para corrigir; a
   leitura não se repete (I3). A conferência em andamento fica salva no servidor (volta igual se a
   página for recarregada).
6. **Pessoas:** por **planilha** (CSV ou XLSX, modelo para baixar), sem IA (I6).

A IA nunca grava sozinha. O registro mostra a leitura como "Liame (IA)" e a aplicação com o nome de
quem aplicou.

## LGPD e o que vai para a IA (B1)

- **O arquivo inteiro vai para a Anthropic.** Pedir à IA que ignore nomes não impede que ela os
  receba; o Liame não promete que nenhum dado pessoal chega à IA.
- **Documentos aceitos:** só documentos institucionais de estrutura (organograma e plano de
  cargos). Não aceitos: listas de pessoas, folhas de pagamento, documentos com dados de saúde.
- **Barreira automática antes do envio** (dentro da função, antes de chamar a API): em PDF com
  texto, se encontrar CPF, e-mail pessoal, telefone ou padrão de remuneração individual (nome +
  valor em R$), a leitura é recusada com "O documento parece ter dados pessoais (CPF/telefone).
  Envie a versão institucional." Imagens não têm texto para conferir: valem o aviso e a
  conferência de quem envia.
- **Nomes de diretores** em organogramas de transparência são dados pessoais. Minimização: o
  esquema da resposta não tem campo para nome de pessoa e o Liame não guarda nomes; o arquivo fica
  pelo prazo da tabela de retenção.
- **Planilha de pessoas nunca vai para a IA:** é lida só pelo Liame (código sem chamada externa).
- **Antes de usar com entidade real (D20):** base legal (execução do contrato com a entidade),
  cláusula no contrato sobre o uso de IA e a transferência internacional (Anthropic, EUA), acordo de
  tratamento de dados com a Anthropic e a política de retenção da conta conferida. Até lá, só
  homologação com documentos públicos institucionais ou fictícios.
- **Retenção na Anthropic:** `claude-opus-5-6` exige retenção de 30 dias, salvo contrato de
  retenção zero; conferir na conta contratada (D20).

## Arquitetura

| Opção | Por que não / por que sim |
|---|---|
| Server action na Netlify | Execução síncrona até 60 s e corpo de requisição de 6 MB: um PDF de cargos em base64 passa disso. A chave ficaria numa variável que, no plano gratuito, não é marcada como secreta (pendência do PR #11). |
| Função em segundo plano da Netlify | 15 minutos, mas a chave continua no mesmo problema de variável não secreta. |
| **Edge Function do Supabase** | Chave nos **Secrets** do Supabase (cifrados); arquivo lido direto do Storage; 150 s (gratuito) ou 400 s (pago) por execução; 256 MB de memória; 2 s de CPU por worker (espera de rede não conta). |

Medidas para caber nos limites da Edge Function: até 20 MB por arquivo e 32 MB por importação; o
hash e o base64 são feitos uma vez por arquivo; teste de memória e CPU com 32 MB antes do merge.

### Envio do arquivo (B2)

1. `criar_importacao(entidade, unidade | null, criar_unidade jsonb | null)` → id da importação.
2. Para cada arquivo, `adicionar_arquivo(importacao, papel, nome, tipo, bytes, sha256)`:
   o navegador calcula o SHA-256 (WebCrypto) e o banco devolve o **caminho definido pelo banco**
   (`entidade/importacao/arquivo_id`). O banco recusa tipo, tamanho ou total acima do limite.
3. O navegador sobe o arquivo para o Storage (bucket privado `importacao`). Política: inserir só
   no caminho registrado em `importacao_arquivo`, só uma vez (sem `update` nem `upsert`), só para
   quem `pode_configurar` a entidade. Leitura pelo navegador só por URL assinada de 5 minutos, para
   a conferência.

### Leitura (B2, B3)

1. O navegador chama a função `ler-importacao` **só com o id da importação** e o token da sessão.
2. A função chama `iniciar_leitura(importacao)` **com o token do usuário**. Essa função, numa
   transação:
   - confere permissão (`pode_configurar`), entidade não suspensa e situação (`enviado`, `erro`,
     `proposta` para nova leitura);
   - se há tentativa em andamento com prazo vencido, marca como `expirada`;
   - recusa se há tentativa em andamento no prazo;
   - **reserva a cota** (diária da entidade e teto mensal global, I1) com bloqueio de linha;
   - cria a tentativa (`id`, `iniciada_em`, `prazo` = início + 7 min, `origem`: `primeira` ou
     `nova_leitura`) e a marca como a tentativa atual da importação;
   - devolve os arquivos com caminho, bytes e hash registrados.
3. A função responde 202 e continua em segundo plano (`EdgeRuntime.waitUntil`):
   - baixa cada arquivo pelo caminho devolvido pelo banco (chave de serviço, só para o Storage);
   - confere bytes, SHA-256 e tipo pelos primeiros bytes; divergência = falha `arquivo_alterado`;
   - aplica a barreira de dados pessoais (B1);
   - chama a API da Claude;
   - grava com `registrar_resultado_leitura(tentativa, ...)`.
4. `registrar_resultado_leitura` é uma RPC no schema `public` com `execute` **só para
   `service_role`** (revogada de `public`, `anon` e `authenticated`). Ela só aceita o resultado se a
   tentativa ainda é a atual e não venceu; resposta atrasada de tentativa antiga é ignorada e
   registrada como `descartada`.
5. Tentativa sem resultado depois do prazo aparece para quem usa como "A leitura foi
   interrompida" com **Ler de novo**. Não precisa de rotina agendada: o vencimento é conferido
   pelo prazo na leitura da situação e em `iniciar_leitura`.
6. Tipos de falha registrados: `tecnica` (rede, API indisponível, tempo), `arquivo_alterado`,
   `dados_pessoais`, `recusa` (IA recusou), `esquema` (resposta fora do formato). Falha `tecnica`
   **devolve a cota** reservada; as outras não.

### Chamada à API da Claude

- SDK oficial `@anthropic-ai/sdk` (Deno: `npm:@anthropic-ai/sdk`); retentativas automáticas do SDK
  (2) para erros de rede e 5xx.
- **Modelo (D14):** `claude-opus-5-6` na homologação; comparação com `claude-sonnet-5-6` nos mesmos
  documentos (custo pela metade) antes da escolha definitiva. O modelo fica numa constante de
  configuração.
- `thinking: { type: "adaptive" }`, `output_config.effort: "high"`, streaming com
  `finalMessage()`.
- **Saída estruturada:** `output_config.format` com esquema JSON (zod no código, validado de novo ao
  receber). Só `stop_reason = end_turn` com JSON válido vira proposta.
- **Recusa:** `fallbacks: "default"` com o beta `server-side-fallback-2026-07-01`.
- **Uma chamada por importação**, com todos os arquivos (organograma e cargos juntos), para uma
  conferência e uma aplicação únicas (I5).
- **Instruções dentro do documento** são conteúdo: o prompt de sistema diz isso, a saída só passa
  pelo esquema e nada é aplicado sem conferência.
- O prompt leva só os arquivos e as siglas já usadas na unidade escolhida. Nada de outras
  entidades.

Esquema da proposta (resumo):

```text
unidade?: { nome, sigla_sugerida }                  -- quando "criar a partir do documento"
caixas: [{ ref, nome, sigla_sugerida, ligada_a_ref | null, e_diretoria_sugerida, conferir, motivo? }]
ligacoes_consultivas: [{ de_ref, para_ref }]        -- pontilhadas: só observação
cargos: [{ nome, caixa_ref?, conferir }]
observacoes: [texto]
```

### Custo (I1)

Estimativa da Anthropic: 1.500 a 3.000 tokens de entrada por página de PDF. Com 5.000 tokens de
saída, em `claude-opus-5-6` (US$ 4 / US$ 20 por milhão):

| Documento | Custo por leitura |
|---|---|
| imagem de organograma | ~US$ 0,11 |
| PDF de 5 páginas | US$ 0,13–0,16 |
| PDF de 30 páginas | US$ 0,28–0,46 |
| PDF de 60 páginas | US$ 0,46–0,82 |

Controles:
- cota de **20 leituras por entidade por dia** (D19) e **teto mensal global** em US$
  (`plataforma_config`, padrão US$ 20 na homologação), reservados de forma atômica;
- cada tentativa grava tokens de entrada e saída e custo estimado;
- mesmo arquivo (mesmo SHA-256) já lido na entidade, com proposta disponível: a tela oferece
  **usar a leitura anterior** ou **ler de novo** (S2);
- limite de gastos também no Console da Anthropic (passo do Rafael).

## Banco (migração aditiva nova)

- `entidade.portal_transparencia text` (opcional, só `https://`, até 300 caracteres).
- `importacao`: `id`, `entidade_id`, `unidade_id` (nulo = Corporativo), `criar_unidade jsonb`,
  `situacao` (`enviando`, `enviado`, `lendo`, `proposta`, `aplicada`, `descartada`, `erro`),
  `tentativa_atual`, `proposta jsonb`, `conferencia jsonb`, `estrutura_versao` (ver I3), `criado_por`,
  `criado_em`, `aplicado_por`, `aplicado_em`, `descartado_em`.
- `importacao_arquivo`: `id`, `importacao_id`, `papel` (`organograma` | `cargos`), `caminho`,
  `nome`, `tipo`, `bytes`, `sha256`, `enviado_em`, `removido_em`.
- `importacao_tentativa`: `id`, `importacao_id`, `origem`, `iniciada_em`, `prazo`, `situacao`
  (`lendo`, `concluida`, `falhou`, `expirada`, `descartada`), `falha_tipo`, `falha_mensagem`,
  `modelo`, `tokens_entrada`, `tokens_saida`, `custo_estimado`.
- `ia_cota_diaria` (entidade, dia, leituras) e `ia_consumo_mensal` (mês, custo).
- RLS: leitura para equipe Liame e para quem `pode_configurar(entidade)`; escrita só por funções.
- Funções (security definer, `search_path = ''`, grants explícitos):
  - `criar_importacao`, `adicionar_arquivo`, `confirmar_envio`, `iniciar_leitura`,
    `salvar_conferencia`, `aplicar_importacao`, `descartar_importacao`: `authenticated`, com
    `pode_configurar` e entidade não suspensa conferidos **em cada chamada**;
  - `registrar_resultado_leitura`: só `service_role`;
  - `aplicar_importacao(importacao, itens jsonb)`: transação única com bloqueio da importação
    (`for update`); recusa se não está em `proposta`; revalida permissão, situação da entidade,
    existência e situação de cada caixa referida, siglas, ciclos de ligação, Diretoria existente e
    escopo dos cargos. Conflito = nada gravado e resposta `{ ok: false, conflitos: [{ ref, motivo }] }`.
    Sem conflito: cria a unidade (se pedido), as caixas na ordem das ligações, reaproveita as
    marcadas como existentes, cria os cargos com a regra de `criar_cargo` e marca `aplicada`.
- Registro administrativo: leitura como "Liame (IA)" (modelo, hashes, contagens, custo; sem
  conteúdo); aplicação e descarte com o autor humano.

### I3: mudança na estrutura durante a conferência

`importacao.estrutura_versao` guarda, na geração da proposta, o maior `atualizado_em` das caixas e
cargos da unidade. Na aplicação, a revalidação acima é sempre completa; a versão só serve para a
tela avisar "a estrutura mudou desde a leitura" e destacar as linhas afetadas.

## Retenção dos arquivos (I2, D18)

| Situação | Arquivo no Storage | Linha e hash no banco |
|---|---|---|
| Aplicada | até o fim do contrato da entidade (política contratual, D18) | mantidos |
| Descartada | 7 dias | mantidos |
| Erro de leitura | 7 dias | mantidos |
| Proposta não aplicada nem descartada | 30 dias | mantidos |
| Envio incompleto | 1 dia | mantidos |

Remoção automática: função `limpar-importacoes` (Edge Function, remove pelo Storage API, nunca por
SQL no `storage.objects`), chamada uma vez por dia por `pg_cron` + `pg_net`. Marca `removido_em` e
registra no registro administrativo. Esses arquivos são insumos de configuração, não documentos de
processo: a regra "documentos enviados não são apagados" continua valendo para os processos. Os
prazos são propostas para validação jurídica.

## Planilha de pessoas (I6, PR B)

- CSV ou XLSX lidos no servidor do Liame (sem IA). Fórmulas e macros não são executadas: só os
  valores das células.
- CPF lido como texto (zeros à esquerda preservados); aceita com ou sem máscara.
- Colunas: nome, e-mail, CPF, cargo, caixa (sigla), unidade (sigla, vazia = Corporativo).
- Validação: CPF e e-mail repetidos na planilha e já cadastrados; cargo e caixa da entidade e da
  unidade certas; cargo do Corporativo só em caixa do Corporativo. Erros com **linha e coluna**.
- **Não concede** administração nem monitoria (fica para a tela, com as regras de sempre) e **não
  emite convites** (a etapa 7 continua sendo o lugar).
- Linha sem CPF ou sem cargo entra como **incompleta** (rascunho, D10).
- `importar_pessoas(entidade, linhas jsonb)`: até 3.000 linhas, transação única; com qualquer erro,
  nada é gravado e a resposta lista as linhas.

## Modo simulado (CI e local)

- Com `LIAME_IA_SIMULADA=1`, a função devolve uma proposta fixa sem chamar a API.
- A função **recusa** o modo simulado quando `plataforma_config.ambiente = 'producao'`, e o modo
  simulado não existe no workflow de publicação (só no ambiente local e no CI).

## Testes

- **Unidade:** esquema da proposta; conversão proposta → itens; ciclos e siglas; barreira de dados
  pessoais (CPF, telefone, e-mail, nome + R$); planilha (CSV, XLSX, fórmulas, zeros do CPF,
  repetidos, linha e coluna do erro).
- **Banco:**

| Cenário | Esperado |
|---|---|
| Usuário de outra entidade abre ou lê a importação | recusado |
| Permissão retirada durante a leitura | aplicação recusada |
| Entidade suspensa durante a conferência | aplicação recusada |
| Arquivo com hash diferente do registrado | `arquivo_alterado`, nada lido |
| Segundo upload no mesmo caminho | recusado pela política |
| Tentativa vencida | nova leitura liberada; resultado atrasado ignorado |
| Duas `iniciar_leitura` ao mesmo tempo | só uma vira tentativa |
| Duas disputando a última cota do dia ou o teto mensal | só uma consome |
| Falha técnica | cota devolvida |
| Duas aplicações ao mesmo tempo | só uma grava |
| Cargo inválido no último item | nada gravado |
| Caixa criada por outra pessoa durante a conferência | conflito só naquela linha |
| Organograma com duas caixas no topo | ajuste da hierarquia aceito |
| `registrar_resultado_leitura` chamada por `authenticated` | recusado |
| `importar_pessoas` com 3.000 linhas e com uma inválida | grava tudo / nada |
| Registro administrativo da leitura e da aplicação | completo |

- **E2E (CI, IA simulada):** criar entidade → importar organograma e cargos → trocar a Diretoria
  sugerida → adicionar uma caixa → resolver sigla repetida → aplicar → ver no organograma; serviço
  de IA indisponível → cadastro manual segue funcionando; importar planilha de pessoas.
- **Documento com instruções para a IA** (fixture): a saída continua sendo só a estrutura.
- **Leitura real (homologação, antes do merge):** organograma do HEAL e dois documentos públicos de
  outras organizações, em Opus 5.6 e Sonnet 5.6. O Rafael confere caixa por caixa; anotamos
  acertos, erros, tempo e custo de cada modelo. O CI nunca chama a API real.

## Entrega

- **PR A · Leitura com IA:** banco, Storage, Edge Functions (`ler-importacao`,
  `limpar-importacoes`), tela de envio e conferência, workflow de publicação, testes.
- **PR B · Planilha de pessoas.**
- Cada PR em rascunho, com auditoria do Codex. Merges e configuração externa são do Rafael.

## Decisões do Rafael

| # | Decisão | Proposta (v2, com a auditoria) |
|---|---|---|
| D14 | Modelo | Opus 5.6 na homologação; comparar com Sonnet 5.6 nos mesmos documentos antes de fixar |
| D15 | Onde fica a chave | Secrets do Supabase |
| D16 | Quem importa | Equipe Liame e quem configura a entidade, respeitando estados e permissões |
| D17 | Publicação | Workflow manual, só da `main`, com ambiente do GitHub que exige aprovação do Rafael |
| D18 | Arquivos enviados | Retenção por situação (tabela acima); aplicados até o fim do contrato |
| D19 | Limites | 20 leituras por entidade por dia + teto mensal global (US$ 20 na homologação) |
| D20 | Uso com entidade real | Só depois de base legal, cláusula contratual, acordo com a Anthropic e retenção conferidos |

## Configuração externa (passos do Rafael, depois da aprovação)

1. Console da Anthropic: créditos (já tem US$ 5), recarga automática desligada, limite de gastos
   mensal e uma chave de API ("Em outro lugar" → Criar chave). A chave vai direto para o Supabase,
   nunca para o chat.
2. Supabase › Edge Functions › Secrets: `ANTHROPIC_API_KEY` e `LIMPEZA_TOKEN` (texto aleatório de
   32+ caracteres, gerado por você; o mesmo vai no passo 4).
3. GitHub › Settings › Environments: ambiente `supabase` com aprovação do Rafael (Required
   reviewers) e só a branch `main`; segredo `SUPABASE_ACCESS_TOKEN` (token pessoal do Supabase,
   para publicar) e variável `SUPABASE_PROJECT_REF`. Se o segredo `SUPABASE_SECRET_KEY` foi criado
   nele, pode apagar: a limpeza não usa mais.
4. GitHub › Settings › Environments: ambiente **`supabase-limpeza`** sem aprovação, só a branch
   `main`; segredo `LIMPEZA_TOKEN` (o mesmo do passo 2) e variável `SUPABASE_PROJECT_REF`.
5. Netlify › variáveis do site: `SUPABASE_SECRET_KEY` (chave secreta do projeto, só servidor). A
   verificação dos arquivos e a abertura do documento usam; sem ela, a importação avisa que a
   verificação não está configurada.
6. Migração no SQL Editor (arquivo com `begin`/`commit`) e Actions › "Publicar Edge Functions".
7. Produção: a leitura fica desligada (`ia_dados_reais = false`) até a D20 ser conferida.

## Auditoria do Codex: onde cada ponto foi tratado

| Ponto | Onde |
|---|---|
| B1 dados pessoais | "LGPD e o que vai para a IA"; aviso no envio; barreira automática; D20 |
| B2 função privilegiada e arquivos | "Envio do arquivo"; "Leitura" itens 1–4; revalidação em `aplicar_importacao` |
| B3 "Lendo…" eterno | tentativas com prazo, vencimento, resultado atrasado ignorado, tipos de falha |
| I1 custo | tabela de custo, cota diária + teto mensal atômicos, consumo gravado, comparação Sonnet |
| I2 retenção | "Retenção dos arquivos" e D18 |
| I3 concorrência na conferência | revalidação completa, conflitos por linha, conferência salva |
| I4 leitura incorreta | Diretoria sugerida e trocável, pontilhadas como observação, adicionar caixa, sigla sem alteração automática |
| I5 limites e vários arquivos | números atualizados; `importacao_arquivo`; uma chamada por importação |
| I6 planilha | "Planilha de pessoas" |
| S1 original ao lado | conferência com o documento e zoom |
| S2 não pagar duas vezes | reaproveitar leitura pelo SHA-256 |
| S3 só cargos, imagens | três possibilidades; imagens aceitas para cargos |
| Testes pedidos | tabela de testes de banco e E2E |
| Modo simulado em produção | "Modo simulado" |
