# Fase 2.5i · Importação do organograma e dos cargos com IA (PLANO v1, para auditoria do Codex)

Pedido do Rafael (22/12/2026): "Vamos colocar a IA para ler. [...] Vamos fazer direto tudo correto,
porque se não dá retrabalho depois. [...] Quero deixar pronta essa parte do fluxo do cadastro da
entidade + unidade para depois focar na área do cliente."

Decisões já tomadas pelo Rafael nesta conversa:
- a IA lê os organogramas e os planos de cargos (envio para fora autorizado: API da Claude);
- o fluxo é: cria a entidade e então sobe os arquivos;
- fazer a versão definitiva, sem solução provisória.

Não muda nada da 2.5b1 já em produção na homologação (funil de 7 etapas, regras de recebimento,
permissões). A 2.5b2 (lado do cliente) continua parada.

## O que o site da transparência oferece (verificado em 22/12/2026)

- A página do Estado
  (`goias.gov.br/saude/selecionar-acesso-as-informacoes-das-organizacoes-sociais/`) só lista
  links para o portal de cada organização social. Cada portal é diferente:
  - HMTJ: Fluig na porta 8443 (não acessível do ambiente de desenvolvimento);
  - Agir: lista de documentos carregada por script depois que a página abre.
- Os organogramas são imagens ou PDFs; os planos de cargos, em geral, PDF.
- **Conclusão:** buscar pelo link é frágil (cada portal muda sem aviso). A equipe baixa o arquivo
  do portal e o envia no Liame. O link do portal pode ser guardado na entidade como referência
  (campo opcional), sem busca automática.

## Fluxo (sem etapa nova no funil)

1. Etapa 1 · Entidade: igual. Campo opcional novo: **Portal da transparência** (link, só
   referência).
2. Etapa 2 · Unidades: botão **Importar do organograma** (no topo da etapa e em cada unidade).
   - Escolhe onde: **Corporativo** ou uma unidade (existente ou "criar a partir do arquivo").
   - Envia um ou mais arquivos: **organograma** (PDF, PNG, JPG, WEBP) e, opcional, **plano de
     cargos** (PDF).
3. A IA lê em segundo plano (de segundos a 2 minutos). A tela mostra "Lendo…" e libera o resto do
   funil; ninguém precisa esperar parado.
4. **Conferência:** a proposta aparece como árvore editável, com o organograma do Liame ao lado:
   - cada caixa: incluir (marcado por padrão), nome, sigla sugerida, ligada a;
   - a caixa do topo da unidade vira a **Diretoria** que a unidade já tem (não cria outra);
     no Corporativo, o topo vira a **Diretoria Executiva**;
   - sigla que já existe na unidade aparece como **"já existe: usar a existente"**;
   - cargos com as mesmas caixas de marcar da etapa 3 (entidade toda / Corporativo / unidades);
   - itens com leitura duvidosa vêm marcados com "conferir" (sem bloquear).
5. **Aplicar:** um clique grava tudo de uma vez (transação única). Nada é gravado antes disso.
   Depois de aplicar, a estrutura segue editável pelas etapas normais.
6. **Pessoas:** importação por **planilha** (CSV ou XLSX, modelo para baixar), sem IA. As pessoas
   têm e-mail e CPF, que não estão no site, e dados pessoais não vão para a IA.

A IA nunca grava sozinha: quem aplica é a pessoa, e o registro mostra as duas coisas (a leitura
como "Liame (IA)" e a aplicação com o nome de quem aplicou).

## Onde a IA roda: Supabase Edge Function (recomendação)

| Opção | Problema |
|---|---|
| Server action na Netlify | Função síncrona com limite de ~10 a 26 s e corpo de requisição de ~6 MB. A leitura de um organograma pode levar mais de 30 s e um PDF de cargos passa de 6 MB em base64. A chave ficaria numa variável que, no plano gratuito, não é marcada como secreta (pendência já registrada no PR #11). |
| **Edge Function do Supabase** | Limite de 150 s (gratuito) ou 400 s (pago) por execução, tarefa em segundo plano (`EdgeRuntime.waitUntil`), chave guardada nos **Secrets** do Supabase (cifrados), arquivo lido direto do Storage. |

Fluxo técnico:
1. O navegador sobe o arquivo direto para o **Storage** (bucket privado `importacao`, caminho
   `entidade_id/importacao_id/arquivo`), com a sessão do usuário. Não passa pela Netlify.
2. O navegador chama a função `ler-importacao` com o token da sessão.
3. A função:
   - chama `public.iniciar_leitura(p_importacao)` **com o token do usuário** (confere permissão,
     tamanho, tipo, limite de leituras e muda a situação para `lendo`; recusa se já está lendo);
   - responde 202 na hora e continua em segundo plano;
   - baixa o arquivo, chama a API da Claude e grava o resultado com
     `privado.gravar_proposta` (só a chave de serviço da própria função chega a essa função).
4. A tela consulta a situação a cada 3 s **só enquanto a importação está em `lendo`** e só nessa
   tela (sem consulta periódica geral).

Publicação da função: workflow manual no GitHub Actions ("Publicar funções do Supabase",
`workflow_dispatch`), com `SUPABASE_ACCESS_TOKEN` e o id do projeto nos secrets do GitHub. O
Rafael cria os secrets e clica para publicar (decisão D17).

## Chamada à API da Claude

- SDK oficial `@anthropic-ai/sdk` (Deno: `npm:@anthropic-ai/sdk`).
- **Modelo:** `claude-opus-5-6` (decisão D14). Exige retenção de dados de 30 dias na Anthropic:
  aceitável porque os arquivos são documentos públicos de transparência.
- `thinking: { type: "adaptive" }`, `output_config.effort: "high"` como ponto de partida (leitura
  de diagrama denso; ajustar com os casos reais), streaming com `finalMessage()` para não cair em
  tempo limite.
- **Saída estruturada:** `output_config.format` com o esquema JSON (zod no código, validado de
  novo ao receber). `stop_reason` conferido antes de usar:
  - `end_turn`: grava a proposta;
  - `refusal`, `max_tokens`, `schema_enforcement_failed` ou JSON inválido: situação `erro`, com
    mensagem clara e botão **Ler de novo** (nova leitura, conta no limite).
- **Fallback em recusa:** `fallbacks: "default"` com o beta `server-side-fallback-2026-07-01`
  (padrão recomendado pela Anthropic para esse modelo).
- **Entrada:** PDF como bloco `document` (base64); imagem como bloco `image` (base64). Limites da
  API: 32 MB por requisição e 600 páginas. Limites do Liame: **20 MB por arquivo, 60 páginas**,
  tipo conferido pelos primeiros bytes (não pela extensão).
- **Imagem grande:** a API reduz imagens grandes; letra pequena pode se perder. A tela recomenda
  PDF quando houver. A qualidade com o organograma do HEAL (imagem) é medida na homologação antes
  do merge (ver Testes).
- **Sem dados de outras entidades no prompt.** O prompt leva só o arquivo e as siglas já usadas
  na unidade escolhida (para evitar repetição).
- **Nomes de pessoas:** o esquema não tem campo para nomes; o prompt manda ignorar nomes de
  pessoas (ex.: "Diretoria Técnica (Daniel Rezende)" vira "Diretoria Técnica"). O arquivo é
  público, mas o Liame não guarda os nomes.
- **Custo estimado:** de US$ 0,05 a US$ 0,30 por leitura (US$ 4 por milhão de tokens de entrada e
  US$ 20 de saída). Limite: **20 leituras por entidade por dia** (constante, ajustável).

Esquema da proposta (resumo):

```text
organograma: {
  titulo: { nome, sigla? }          -- ex.: "Hospital Estadual de Águas Lindas", "HEAL"
  caixas: [{ ref, nome, sigla_sugerida, ligada_a_ref | null, e_topo, conferir, motivo? }]
  observacoes: [texto]
}
cargos: {
  cargos: [{ nome, caixa_ref?, conferir }]
}
```

## Banco (migração aditiva nova)

- `entidade.portal_transparencia text` (opcional, só `https://`, até 300 caracteres).
- Tabela `importacao`:
  - `id`, `entidade_id`, `unidade_id` (nulo = Corporativo), `tipo` (`organograma` | `cargos`);
  - `arquivo_caminho`, `arquivo_nome`, `arquivo_tipo`, `arquivo_bytes`, `arquivo_sha256`;
  - `situacao` (`enviado` → `lendo` → `proposta` → `aplicada`, ou `erro` / `descartada`);
  - `modelo`, `proposta jsonb`, `erro text`, `uso_tokens jsonb`;
  - `criado_por`, `criado_em`, `lido_em`, `aplicado_por`, `aplicado_em`.
  - RLS: leitura para equipe Liame e para quem `pode_configurar(entidade)`. Escrita só por
    funções.
- Storage: bucket privado `importacao`. Políticas: inserir e ler só no prefixo da própria entidade
  e só com `pode_configurar`. **Sem apagar:** o arquivo fica guardado como origem da estrutura.
- Funções (security definer, `search_path = ''`, grants como nas outras):
  - `criar_importacao(entidade, unidade, tipo, nome, tipo_arquivo, bytes)` → id e caminho;
  - `iniciar_leitura(importacao)`: permissão, limite diário, situação;
  - `privado.gravar_proposta(importacao, proposta, modelo, uso)` e
    `privado.gravar_erro_leitura(importacao, erro)`: só `service_role`;
  - `aplicar_importacao(importacao, itens jsonb)`: transação única. Bloqueia a importação
    (`for update`), recusa se não está em `proposta`, cria a unidade (se pedido), as caixas na
    ordem das ligações (mapeando `ref` → id), reaproveita a Diretoria e as caixas que o usuário
    marcou como existentes, cria os cargos com a regra de `criar_cargo`, marca `aplicada`.
    Usa as mesmas regras de sempre (`trava_estrutura`, siglas, ligações, Corporativo).
  - `descartar_importacao(importacao)`.
- Registro administrativo:
  - leitura: autor "Liame (IA)", com modelo, hash do arquivo e contagens (sem o conteúdo);
  - aplicação: autor humano, com o que foi criado (o registro por linha já vem dos gatilhos).
- **Planilha de pessoas:** `importar_pessoas(entidade, linhas jsonb)` até 3.000 linhas por envio,
  em transação única, com as mesmas regras de `salvar_pessoa` (CPF cifrado pelo cofre, e-mail de
  domínio de teste na homologação, cargo e caixa por sigla). A resposta traz o erro de cada linha;
  com qualquer erro, nada é gravado e a tela mostra as linhas a corrigir.

## Segurança e LGPD

- Quem importa: equipe Liame (com segundo fator) e quem `pode_configurar` a entidade (mesma regra
  da estrutura).
- A chave da API fica só nos Secrets do Supabase; nunca no repositório, no navegador ou em logs.
- Conteúdo do arquivo e resposta da IA não vão para logs (nem da função, nem da Netlify).
- Texto dentro do documento é tratado como dado: a saída só passa pelo esquema e nada é aplicado
  sem conferência humana.
- O arquivo e a proposta ficam isolados por entidade (RLS e prefixo do Storage), com teste de
  isolamento.
- Dados pessoais não vão para a IA (pessoas entram só pela planilha).

## Testes

- **Unidade:** esquema da proposta; conversão proposta → itens; detecção de sigla repetida e de
  ligação circular; leitura da planilha (CSV e XLSX, acentos, CPF, linhas vazias).
- **Banco:** permissões de cada função; isolamento entre entidades; limite diário; `iniciar_leitura`
  concorrente (só uma vira `lendo`); `aplicar_importacao` atômica (item inválido não grava nada),
  não aplica duas vezes, reaproveita a Diretoria; `importar_pessoas` com 3.000 linhas e com uma
  linha inválida; registro administrativo.
- **E2E (CI):** IA **simulada** (a função devolve uma proposta fixa quando
  `LIAME_IA_SIMULADA=1`, só local e CI). Jornada: criar entidade → importar organograma →
  conferir e corrigir uma caixa → aplicar → ver no organograma; importar planilha de pessoas.
- **Leitura real (homologação, antes do merge):** organograma do HEAL e mais dois documentos
  públicos de outras organizações. O Rafael confere caixa por caixa e anotamos acertos e erros.
  O CI nunca chama a API real.

## Entrega

- **PR A · Leitura com IA:** banco, Storage, Edge Function, tela de envio e conferência
  (organograma e cargos), workflow de publicação, testes.
- **PR B · Planilha de pessoas:** modelo, leitura, conferência e `importar_pessoas`, testes.
- Cada PR em rascunho, com auditoria do Codex. Merges e configuração externa são do Rafael.

## Decisões do Rafael

| # | Decisão | Recomendação |
|---|---|---|
| D14 | Modelo da IA | `claude-opus-5-6` (exige retenção de 30 dias; documentos públicos) |
| D15 | Onde fica a chave | Secrets do Supabase (Edge Function), não na Netlify |
| D16 | Quem importa | Equipe Liame e quem configura a entidade |
| D17 | Publicação da função | Workflow manual no GitHub com `SUPABASE_ACCESS_TOKEN` |
| D18 | Arquivos enviados | Guardados (privados, sem apagar), como origem da estrutura |
| D19 | Limite de leituras | 20 por entidade por dia |

## Configuração externa (passos do Rafael, depois da aprovação)

1. Conta no Console da Anthropic (platform.claude.com), créditos e uma chave de API.
2. Supabase › Edge Functions › Secrets: `ANTHROPIC_API_KEY` (a chave nunca passa pelo chat).
3. GitHub › Settings › Secrets: `SUPABASE_ACCESS_TOKEN` e `SUPABASE_PROJECT_REF`.
4. Rodar a migração no SQL Editor (arquivo com `begin`/`commit`) e clicar em "Publicar funções".
