# Liame

Tramitação formal de demandas entre o **Ente Público** (ex.: Secretaria de Saúde) e as
**entidades gestoras** que administram unidades de saúde. Cada ofício vira um processo com número,
prazo e responsável, na lógica do SEI: `ENTIDADE/UNIDADE/ÁREA`.

> Dados de demonstração são **fictícios**. Não use documentos ou dados pessoais reais.

## Estado

| Fase | Conteúdo | Situação |
|---|---|---|
| 1 · Base | Next.js, Supabase, login, 5 perfis, cadastro de estrutura, RLS, seed | feita |
| 2 · Tramitação (2.1 a 2.3) | autuar, tramitar, concluir, responder, prazos, ferramentas da área, usabilidade | feita |
| 2.5a · Implantação | Ambiente Liame (equipe com segundo fator), estados da entidade, especialidades, organograma, registro administrativo | nesta branch |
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

### Ambiente Liame (`/liame`)

Área da equipe Liame: cria entidades, monta unidades, áreas e organograma, mantém o catálogo de
especialidades e consulta o registro administrativo. Conta de teste: `implantacao@liame.test`
(mesma senha fictícia). Exige **segundo fator** (aplicativo autenticador, TOTP) e **dois fatores
cadastrados** (o principal e o de contingência); no primeiro acesso a tela pede os dois.

- Entrar e sair da equipe é **só por SQL**, pelo Rafael (não há tela que conceda o papel):
  `insert into public.equipe_liame (user_id, nome) values ('<id da conta>', '<nome>');`
  Uma conta da equipe nunca tem perfil de cliente, e vice-versa (o banco recusa).
- **Perdeu um fator:** entre com o outro, vá em "Meu segundo fator", remova o perdido e cadastre
  um novo. Fica no registro administrativo, lido do próprio Auth (`sincronizar_fatores_mfa`: grava
  só a diferença, nunca o segredo). Se a gravação falhar na hora, a tela avisa e tenta de novo na
  próxima visita, sem duplicar.
- **Perdeu os dois (recuperação de identidade):** não há recuperação pela tela.
  1. Quem tem acesso ao painel do Supabase (com o próprio segundo fator) confirma a identidade da
     pessoa por um canal combinado previamente, nunca só pelo chat ou pelo e-mail que pediu.
  2. No painel: Authentication › Users › a conta › remover os fatores e encerrar as sessões.
  3. Registrar o procedimento, com justificativa, no registro administrativo (SQL guiado).
  4. No próximo acesso a pessoa cadastra os dois fatores de novo.
- Quem tem perfil em mais de uma entidade escolhe a entidade no menu do nome. Sem escolha, entra na
  primeira **ativa** (uma entidade em implantação não tranca o trabalho na ativa).
- Homologação: a faixa "Ambiente de homologação · dados fictícios" aparece com
  `NEXT_PUBLIC_LIAME_AMBIENTE=homologacao` (só visual; nenhuma proteção depende dela).

## Testes

```bash
npm run lint && npm run typecheck && npm test   # qualidade e unidade
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db   # RLS
npm run build && E2E_SUPABASE=1 npm run e2e     # fluxos no navegador
```

O CI (GitHub Actions) roda tudo isso com um Supabase local a cada push.
