# Liame

Tramitação formal de demandas entre o **Ente Público** (ex.: Secretaria de Saúde) e as
**entidades gestoras** que administram unidades de saúde. Cada ofício vira um processo com número,
prazo e responsável, na lógica do SEI: `ENTIDADE/UNIDADE/ÁREA`.

> Dados de demonstração são **fictícios**. Não use documentos ou dados pessoais reais.

## Estado

| Fase | Conteúdo | Situação |
|---|---|---|
| 1 · Base | Next.js, Supabase, login, 5 perfis, cadastro de estrutura, RLS, seed | nesta branch |
| 2 · Tramitação | autuar, tramitar, concluir, responder, prazos | a fazer |
| 3 · IA | leitura de PDF, sugestão de área e resposta | a fazer |
| 4 · Monitor e diretoria | huddle, cobranças, painel, PDF | a fazer |
| 5 · ML | aprendizado por entidade | a fazer |
| 6 · E-mail | entrada por endereço dedicado | a fazer |

Plano completo e modelo de dados: [`docs/PLANO.md`](docs/PLANO.md). Protótipo de referência:
[`docs/prototipo/`](docs/prototipo/). Instruções para agentes e comandos: [`AGENTS.md`](AGENTS.md).

## Rodar localmente

```bash
npm ci
npx supabase start          # precisa de Docker; aplica migrações e dados fictícios
cp .env.example .env.local  # preencha com a URL e a Publishable key do `supabase status`
npm run dev                 # http://127.0.0.1:3000
```

Entre com `marta@hmtj.liame.test` / `LiameDemo2026` (administração, fictício).
Demais usuários de teste no `AGENTS.md`.

## Testes

```bash
npm run lint && npm run typecheck && npm test   # qualidade e unidade
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db   # RLS
npm run build && E2E_SUPABASE=1 npm run e2e     # fluxos no navegador
```

O CI (GitHub Actions) roda tudo isso com um Supabase local a cada push.
