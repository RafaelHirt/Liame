# Liame — protótipo de UX do Figma Make

Este material é uma referência interativa para a visão do cliente. Fica ao lado do app Next.js, sem substituir `src/`, alterar o banco ou mudar `docs/prototipo/`. A pasta `.demo` mantém a implementação Vite separada do projeto principal.

## Abrir localmente

Use Node.js 22.12+ e pnpm. A partir da raiz da branch:

```sh
cd docs/figma-ux/.demo
pnpm install --frozen-lockfile
pnpm dev
```

Abra o endereço que o Vite imprimir. Para checar a entrega: `pnpm exec tsc --noEmit && pnpm build`. Não é necessário configurar variáveis de ambiente nem Supabase para a demo.

## Roteiro de revisão

1. **Painel da área:** abra uma faixa de prazo. A caixa abre com o filtro aplicado. Prazo externo e retorno programado são compromissos distintos.
2. **Caixa:** Entrada = recebidos ainda na área; Gerados = iniciados e ainda na área; Encaminhados = enviados pela área, inclusive os que ela criou. Iniciar processo pede só assunto. A lista recebida mostra de quem veio o processo, sem repetir a área que está consultando.
3. **Detalhe:** abra o processo de faturamento para ver pastas por mês/ano e a origem junto do número na raiz. A árvore lista documentos; Andamento abre o histórico à parte. Compartilhar agrupa cópia de link e WhatsApp.
4. **Encaminhar:** escolha uma ou mais áreas. A orientação opcional vira despacho e pode haver retorno programado. Depois do envio, o item sai de Entrada/Gerados na área de origem e aparece em Encaminhados.
5. **Documentos:** teste Ofício, Despacho e Anexo. Ofício aceita ajuste de número; despacho usa sequência anual por área emissora, compartilhada com a orientação de encaminhamento. A folha tem cabeçalho, rodapé, estilos, numeração, alíneas e incisos. Finalizar não equivale a assinar.
6. **Ofício ao ente:** escolha a área destinatária (não necessariamente o gabinete) e o e-mail de protocolo. Para processo existente, informe o número do processo no ente, não o número Liame; para novo processo, confira a instrução no assunto e no corpo. Simular envio registra a movimentação, sem disparar e-mail.

## Limites e pontos para implementação

- Dados fictícios; registros e anexos não persistem no servidor. A preferência de tema fica no navegador.
- Não há assinatura, envio externo real, autenticação nem autorização de links nesta demo. Não copie nem use dados reais para testá-la.
- Na aplicação real, reconciliar os fluxos com as regras do repositório: numeração no servidor, autorização por área e entidade, auditoria, imutabilidade do histórico e dos documentos enviados. O comportamento de edição da demo não substitui essas garantias.
- O vídeo de implantação serviu para avaliação, mas o cadastro de entidades e unidades não foi implementado neste protótipo.
