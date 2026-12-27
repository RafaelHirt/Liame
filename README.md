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
| 2.5a/2.5b1 · Implantação | Ambiente Liame (equipe com segundo fator), estados da entidade, especialidades, organograma, registro administrativo, funil de 7 etapas | feita |
| 2.5i · Importação com IA | organograma e cargos lidos de PDF/imagem, conferência, aplicação | PR A (rascunho) |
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
**temas** (antes chamados de especialidades; endereço `/liame/temas`), consulta o registro administrativo e mantém a
**Caixa de Ideias** (`/liame/ideias`: anota ideias e dá o check; as feitas vão para "Já implementado", o histórico). Conta de teste: `implantacao@liame.test`
(mesma senha fictícia). Exige **segundo fator** (aplicativo autenticador, TOTP). Um autenticador basta; um segundo, de
reserva, é opcional e se cadastra em "Meu segundo fator" (`/liame/seguranca`).

- Entrar e sair da equipe é **só por SQL**, pelo Rafael (não há tela que conceda o papel):
  `insert into public.equipe_liame (user_id, nome) values ('<id da conta>', '<nome>');`
  Uma conta da equipe nunca tem perfil de cliente, e vice-versa (o banco recusa).
- **Registro dos fatores (transacional):** cadastro e remoção de fator de quem é da equipe são
  gravados no registro administrativo por um gatilho no próprio `auth.mfa_factors`, na mesma
  transação da mudança no Auth: se o registro falhar, a troca de fator também falha. Só o nome do
  fator, nunca o segredo. `sincronizar_fatores_mfa` ficou só como conferência de reserva (ex.: fator
  cadastrado antes de a pessoa entrar na equipe) e não duplica nada.
- **Quem fez (autoria):** cada evento separa a conta **afetada** (titular do fator) do **autor**.
  O serviço de autenticação do Supabase não diz quem pediu a troca, então o evento nasce com autor
  vazio, "autor não comprovado" e a origem (serviço de autenticação, fora da aplicação ou
  conferência). Quando o próprio titular faz a troca pela tela, o app acrescenta logo em seguida a
  confirmação "autoria confirmada pelo titular" (`confirmar_autoria_mfa`, com a sessão no segundo
  fator, até 10 minutos depois). Nada é presumido como feito pelo titular.
- **Perdeu um autenticador e tem o de reserva:** entre com a reserva, vá em "Meu segundo fator" e
  remova o perdido. Cadastrar outro de reserva é opcional.
- **Perdeu o único autenticador (ou todos), e há outra pessoa ativa na equipe:** não há
  recuperação pela tela.
  1. A outra pessoa da equipe, com acesso ao painel do Supabase (e o próprio segundo fator),
     confirma a identidade por um canal combinado previamente, nunca só pelo chat ou pelo e-mail
     que pediu.
  2. No SQL Editor do painel, numa transação só, declarando quem executa e o motivo (sem isso o
     banco recusa; a justificativa não pode ter dados de saúde):
     ```sql
     begin;
     select set_config('liame.autor_recuperacao', '<id da conta de quem executa, da equipe>', true);
     select set_config('liame.justificativa_recuperacao', '<motivo, 10 a 500 caracteres>', true);
     delete from auth.mfa_factors where user_id = '<id da conta afetada>';
     delete from auth.sessions where user_id = '<id da conta afetada>';
     commit;
     ```
     O registro mostra "Recuperação administrativa (autor declarado)", com a justificativa.
     Remover pelo botão do painel (Authentication › Users) também fica registrado, mas como
     "autor não comprovado": prefira o SQL acima.
  3. No próximo acesso a pessoa cadastra um autenticador de novo.
- **Perdeu o único autenticador e é o único integrante ativo da equipe:** o procedimento acima
  recusa que a própria pessoa seja a autora da recuperação. Emergência:
  1. A identidade é a do dono da conta do Supabase: entrar no painel (supabase.com) com o próprio
     login e o segundo fator da conta do Supabase. Sem esse acesso, não há recuperação.
  2. No SQL Editor, numa transação só, apagar os fatores, encerrar as sessões e deixar o registro
     complementar com a justificativa (sem dados de saúde):
     ```sql
     begin;
     delete from auth.mfa_factors where user_id = '<id da sua conta>';
     delete from auth.sessions where user_id = '<id da sua conta>';
     insert into public.registro_administrativo
       (autor, autor_tipo, operacao, alvo_tabela, alvo_id, justificativa, afetado, origem, autoria)
     values ('<id da sua conta>', 'equipe', 'mfa.recuperacao_emergencial', 'auth.users', '<id da sua conta>',
             '<motivo, 10 a 500 caracteres>', '<id da sua conta>', 'recuperacao_administrativa', 'declarada');
     commit;
     ```
     A remoção de cada fator aparece como "Fora da aplicação · autor não comprovado", e logo ao lado
     o evento "Segundo fator · recuperação emergencial (único integrante)", com o autor declarado e
     a justificativa.
  3. No próximo acesso, cadastrar um autenticador de novo, e de preferência também o de reserva.
- **Antes de aplicar a migração no Supabase hospedado** (só com autorização do Rafael): conferir,
  só com leitura, se o projeto permite o gatilho em `auth.mfa_factors`:
  ```sql
  select tableowner from pg_tables where schemaname = 'auth' and tablename = 'mfa_factors';
  select has_table_privilege('postgres', 'auth.mfa_factors', 'TRIGGER') as pode_criar_gatilho,
         has_table_privilege('postgres', 'auth.mfa_factors', 'DELETE') as pode_apagar_fator;
  select tgname from pg_trigger where tgrelid = 'auth.mfa_factors'::regclass and not tgisinternal;
  ```
  Se não permitir, a migração falha inteira (transação) e nada muda; aí a integração precisa ser
  adaptada antes de liberar o Ambiente Liame.
- Quem tem perfil em mais de uma entidade escolhe a entidade no menu do nome. Sem escolha, entra na
  primeira **ativa** (uma entidade em implantação não tranca o trabalho na ativa).
- Homologação: a faixa "Ambiente de homologação · dados fictícios" aparece com
  `NEXT_PUBLIC_LIAME_AMBIENTE=homologacao` (só visual; nenhuma proteção depende dela).

### Implantação em 7 etapas (Fase 2.5b1)

Em `/liame/entidades/<id>`: Entidade → Unidades → Cargos → Organograma e pessoas → Temas → Testar →
Liberar acesso. Na última etapa a equipe gera **links de convite** (D8: em homologação não há e-mail;
o link é copiado e entregue à mão). O token vai no fragmento (`/convite#…`), aparece uma única vez e
não é gravado em registro nenhum.

- Aceitar convite cria a conta da pessoa e precisa de `SUPABASE_SECRET_KEY` **só no servidor**
  (nunca `NEXT_PUBLIC_`). Local: copie a *Secret key* do `supabase status` para `.env.local`.
  Netlify: variável só no contexto de produção da homologação (passo do Rafael).
- Criar entidade pede só sigla, nome e CNPJ (opcional); sem justificativa. O registro
  administrativo guarda quem criou e quando.
- Cargo vale para a entidade toda, só para o Corporativo ou só para algumas unidades (caixas de
  marcar, com "Marcar todos"). Cargo do Corporativo não serve para caixa de unidade.
- Registrado para depois (sem código nesta fase): número do processo no Liame igual ao número do
  ente público e ao do documento (fase da caixa/documentos); quando a IA não identificar o tema,
  vale a regra atual de destino (caixa do tema → Corporativo → Diretoria da unidade → Diretoria
  Executiva), sempre conferida por quem inicia o processo. Também para depois: mostrar o nome de
  quem fez cada alteração na tela do registro administrativo (o banco já guarda); testes de
  concorrência entre caminhos diferentes de criar tema (criação automática × aprovação de pedido
  × caminho antigo com código à mão).
- Temas: o código é escolhido pelo banco, a partir do nome, na hora de gravar (nunca repete, nem
  com duas pessoas criando ao mesmo tempo); pode ser escrito à mão. Vale também ao aprovar pedido
  de tema. O catálogo é um só para todas as entidades e mostra quantas usam cada tema (recebem,
  acompanham ou têm caixa com o tema). Tema desativado sai das
  escolhas, mas não trava a estrutura: a caixa que só recebia temas desativados é desativada sem
  pedir substituta, e o destino antigo fica guardado.
- Em homologação, o banco só aceita e-mails de domínios de teste (`plataforma_config`, padrão
  `liame.test`).
- Quem emite: em implantação, só a equipe Liame (com justificativa); depois da ativação, só a
  administração da entidade. Ninguém convida a própria conta. Desligar a pessoa, tirar a
  administração de quem emitiu ou desativar caixa/unidade revoga sozinho os convites afetados
  (motivo no registro administrativo); convite antigo nunca devolve acesso retirado.
- **Diretoria Executiva nas entidades que já existiam.** A migração marca a DEX só quando há
  exatamente uma caixa ativa no topo do Corporativo (`privado.reconhecer_dex`). Antes de aplicar no
  hospedado, conferir só com leitura:
  ```sql
  select e.sigla, count(a.id) as candidatas
  from entidade e left join area a on a.entidade_id = e.id and a.unidade_id is null and a.ativa
    and a.ligada_a_id is null and not a.e_diretoria
  group by e.sigla order by e.sigla;
  ```
  Entidade com 0 ou mais de 1 candidata fica com "Diretoria Executiva" pendente no painel; a equipe
  escolhe a caixa com o Rafael (SQL guiado, com registro administrativo). O seed não é rodado de
  novo sobre dados existentes.

#### Importar de documento com IA (Fase 2.5i, PR A)

Na etapa Unidades, "Importar de documento": escolhe onde (Corporativo, unidade ou unidade nova) e
envia o organograma e/ou o plano de cargos (PDF, PNG, JPG ou WEBP; até 5 arquivos, 20 MB cada,
32 MB no total, PDF até 60 páginas). Plano completo: [docs/PLANO-importacao.md](docs/PLANO-importacao.md).

- No navegador: tipo, tamanho, páginas e barreira de dados pessoais (CPF válido, muitos e-mails,
  telefones, matrículas ou remuneração individual) antes de qualquer envio. O arquivo vai direto ao
  armazenamento privado (bucket `importacao`), no caminho que o banco definiu.
- No servidor do Liame, antes de qualquer envio à IA: a mesma verificação sobre os bytes
  armazenados (tamanho, tipo, SHA-256, até 60 páginas por importação, texto e sinais). Com sinal, a
  importação é descartada e o arquivo apagado. Imagem ou PDF sem texto só em homologação.
- O original só abre pelo servidor, depois de o banco registrar o acesso; o armazenamento não tem
  leitura direta para usuários. Precisa de `SUPABASE_SECRET_KEY` no servidor (ver `.env.example`).
- A leitura roda na Edge Function `ler-importacao` (chave `ANTHROPIC_API_KEY` só nos segredos das
  Edge Functions do Supabase). A tela acompanha sozinha; leitura parada além do prazo aparece como
  interrompida, com "Ler de novo".
- Conferência ao lado do documento original: incluir/excluir, nome, sigla, ligação, Diretoria,
  "usar a existente" para sigla repetida, cargos com onde valem. Salva sozinha. Nada vira estrutura
  até "Aplicar"; conflitos aparecem só nas linhas afetadas.
- Registro: a leitura aparece como **Liame (IA)**, só com metadados (sem nomes lidos); abrir o
  documento também fica registrado.
- Local: `supabase start` sobe armazenamento e Edge Functions. Para ler sem chamar a IA, crie
  `supabase/functions/.env` com `LIAME_IA_SIMULADA=1` (o CI faz isso; o modo simulado é recusado em
  produção). Limites e modelo em `plataforma_config` (`ia_modelo`, `ia_leituras_dia`,
  `ia_teto_mensal_usd`).
- Publicação das funções (manual, ambiente `supabase` com aprovação) e limpeza diária (agendada,
  ambiente `supabase-limpeza` com o token próprio `LIMPEZA_TOKEN`); passos do Rafael no plano.
- **D20:** só documentos fictícios ou públicos até base legal, cláusula contratual, acordo com a
  Anthropic e retenção conferidos. Em produção, a leitura fica desligada no banco
  (`plataforma_config.ia_dados_reais`) até lá.
- **Pendente (S3):** a importação pela administração do cliente entra com a área do cliente; hoje
  fica só no Ambiente Liame.
- **Antes de clientes reais:** OCR em segundo plano para imagens e PDFs digitalizados (hoje
  recusados em produção, página a página). Depende de decisão do Rafael.

#### CPF: antes de usar dados reais (pendente, sem tela nova)

Hoje o CPF é cifrado (AES-256, chave `liame_cpf_cifra_v1` no Vault), com HMAC por entidade para a
unicidade, e todas as gravações usam a versão 1 da chave. Antes do primeiro CPF real, documentar e
testar:
1. rotação da chave de cifragem (versão nova, recifrar, manter a anterior só para leitura);
2. unicidade continuando a valer durante e depois da rotação (o HMAC usa chave própria);
3. recuperação depois de restaurar backup (o Vault precisa voltar junto com o banco);
4. descarte conforme a política de retenção (base legal e prazo vêm da D13, jurídico);
5. registro de cada descarte no registro administrativo.

## Testes

```bash
npm run lint && npm run typecheck && npm test   # qualidade e unidade
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db   # RLS
npm run build && E2E_SUPABASE=1 npm run e2e     # fluxos no navegador
```

O CI (GitHub Actions) roda tudo isso com um Supabase local a cada push.
