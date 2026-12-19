# Plano de fases do Liame

Estado em 19/12/2026, branch `claude/fase-0-planejamento`.

## O que já existe

| Item | Situação |
|---|---|
| `public/` (index.html, app.js, style.css) | MVP estático em JS puro, `localStorage`, numeração `PR-NNNN`, 2 unidades fixas, sem hierarquia de áreas. |
| `tests/fluxo.py` | Teste Playwright (Python) do MVP acima. |
| `docs/prototipo/index.html` | Protótipo aprovado (adicionado nesta branch): `LIA-AAAA.NNNNNN`, `HMTJ/HEAL/GEMOD`, encaminhamento simultâneo, leitura de ofício, assistente, huddle, painel, estrutura. |

**Proposta de encaixe:** o protótipo é a referência. `public/` vira demo legada (sem evolução) e
sai do repositório no fim da Fase 4, quando a versão real cobrir os mesmos fluxos.

## Modelo de dados central (precisa de OK antes da Fase 1)

```
entidade (id, sigla, nome)
unidade  (id, entidade_id, sigla, nome)                       -- HEAL, HCRI
area     (id, entidade_id, unidade_id NULL, sigla, nome, caminho) -- HMTJ/HEAL/GEMOD; unidade NULL = nível da entidade (DIREX)
orgao_externo (id, entidade_id, sigla, nome)                  -- SES/COFIN
perfil   (user_id, entidade_id, papel, unidade_id NULL, area_id NULL, orgao_id NULL)  -- admin_entidade | diretor | area | monitor_liame | ente_publico
monitor_unidade (user_id, unidade_id)
processo (id, entidade_id, nup, tipo, assunto, objeto, orgao_id, unidade_id,
          recebido_em, prazo, prazo_tipo, risco, concluido_em)
processo_area (processo_id, area_id, papel[providencias|conhecimento], aberta, aberta_em, fechada_em)
documento (id, entidade_id, processo_id, tipo, titulo, autor_area_id, storage_path, texto, criado_em)  -- só INSERT
andamento (id, entidade_id, processo_id, ator[usuario|ia|monitor], user_id, area_id, acao, detalhe jsonb, criado_em) -- só INSERT
feriado  (id, entidade_id NULL, data, descricao)
acesso_documento (id, entidade_id, documento_id, user_id, criado_em)
-- Fase 5: exemplo_resposta, feedback_ia (com embedding vector, sempre com entidade_id)
```

- `nup` gerado no banco por sequência anual por entidade: `LIA-2026.000412`.
- Imutabilidade: `documento` e `andamento` sem UPDATE/DELETE (RLS + trigger que rejeita).
- "Com quem está" = `processo_area` com `aberta = true`. Concluir na área fecha a linha; se não
  sobrar nenhuma aberta com `providencias`, reabre a diretoria da unidade.

## Fases

| Fase | Entrega | Pronto quando |
|---|---|---|
| 1 · Base | Next.js + TS + Tailwind, CI (lint, typecheck, testes), Supabase (migrações, Auth), 5 perfis, cadastro entidade/unidade/área, RLS em tudo, seed fictício do protótipo. | Login por perfil; teste automatizado prova que usuário da entidade A não lê a B. |
| 2 · Tramitação | Autuar manual, caixa por área, processo, documentos, despacho, tramitar (multi), concluir, responder, histórico, prazo corrido/útil com feriados. | Fluxo do protótipo ponta a ponta com testes Playwright. |
| 3 · IA | Upload de PDF (texto/OCR), extração com schema zod e revisão humana antes de autuar, encaminhamento automático, assistente de rascunho. | IA registra no histórico como `Liame (IA)`; nada sai sem clique humano. |
| 4 · Monitor e diretoria | Huddle (vencidos, ≤3 dias, parados 4+), pauta, cobranças, painel completo, PDF. | Telas equivalentes às do protótipo; demo legada removida. |
| 5 · ML | Base de conhecimento por entidade, embeddings, sugestão de área/resposta, feedback, métrica de acerto. | Métrica de acerto visível; isolamento por entidade testado. |
| 6 · E-mail | Endereço dedicado por entidade, autuação pendente de confirmação humana. | Nada é autuado sem confirmação. |

Depois (só arquitetura preparada): chat com monitores, agenda, integrações SGH/RH/Financeiro.

## Decisões (aprovadas em 19/12/2026)

Plano e as 4 decisões abaixo aprovados pelo Rafael. Orientação adicional: tramitação segue a
lógica do SEI; o visual tem padrão próprio do Liame.

1. **CI e PRs no GitHub** (GitHub Actions + Pull Request) no lugar de GitLab CI/MR, já que o
   repositório está no GitHub.
2. **Modelo de dados acima** (é o ponto mais difícil de desfazer).
3. **Contas externas** (você cria; eu nunca vejo as chaves): projeto Supabase, site Netlify e
   chave da API da Anthropic, salvos como segredos do ambiente/CI. Até lá, a Fase 1 roda com
   Supabase local (Docker) e testes, sem nada publicado.
4. **Demo legada**: mantida até a Fase 4, movida para `legacy/demo/` (o `public/` agora é do Next.js).

## Fase 2 · decisões de implementação (para revisão no PR)

Dentro do modelo aprovado; nada foi enviado para fora do Liame.

1. **Escrita só por funções do banco.** Autuar, tramitar, despachar, concluir, responder e
   redistribuir são funções (RPC) que validam o perfil e gravam o andamento na mesma transação.
   Ninguém insere ou altera processo, documento ou andamento direto pela API.
2. **Quem vê:** admin (toda a entidade), diretor (a sua unidade; sem unidade, toda a entidade),
   área (onde participa ou participou, inclusive a que autuou), monitor (unidades atribuídas).
   Ente público ainda não vê processos.
3. **Quem tramita e responde:** admin, diretor da unidade ou área com providências abertas.
   Área com conhecimento registra ciência. A diretoria não "conclui": responde ao órgão.
4. **Responder ao órgão registra a resposta** (ofício numerado `NNN/AAAA · ENT/UNID`) e conclui.
   **Não envia** e-mail nem dados ao órgão: envio externo fica para decisão sua.
5. **Prazo** calculado na autuação e gravado no processo: corridos (recebimento + N, empurrado
   para o próximo dia útil), úteis (N dias úteis a partir do dia seguinte) ou data fixa. Feriados
   nacionais 2026–2027 vêm na migração; a entidade cadastra os seus (estaduais, municipais, pontos
   facultativos). Feriado novo não muda prazo já calculado.
6. **Troca de diretoria / reorganização:** área com providências abertas não é desativada; o admin
   redistribui os processos para outra área (com andamento em cada um) e depois desativa.
   Unidade com processos em aberto também não é desativada.
7. **Documento recebido** nesta fase é o texto colado; o PDF com leitura automática é da Fase 3.
8. **Acréscimos ao modelo** (sem mudar o desenho): `processo.numero_documento/criado_por`;
   `documento.autor_caminho/autor_nome/autor_orgao_id` e `andamento.ator_rotulo/usuario_nome`
   (retrato do autor na data, para o histórico não mudar se a área for renomeada);
   `feriado.ativo`; numeração em `privado.sequencia`; uma linha por processo e área em
   `processo_area` (reabre a mesma linha).
