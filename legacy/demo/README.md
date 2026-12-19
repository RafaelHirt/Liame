# Liame · demo legada (MVP estático)

> Substituída pela aplicação Next.js na raiz do repositório. Mantida até a Fase 4 como referência.

MVP navegável para validar a rotina de uma entidade com várias unidades de saúde. Usa dados fictícios e armazenamento local por navegador. Não use documentos reais.

## Executar

Na raiz, execute `python3 -m http.server 3914 --bind 127.0.0.1 --directory legacy/demo/public`. Acesse http://127.0.0.1:3914. Não há compilação. Para uma futura publicação estática, a pasta é `legacy/demo/public`.

## Demonstração em dois minutos

1. Em Diretoria, abra o processo PR-0180. A direção precisa autorizar o orçamento hoje. Registre a decisão e confira o histórico.
2. Simule o recebimento ou crie uma demanda em Novo processo. Confira a unidade, o responsável e a data.
3. Peça apoio a outra unidade e simule o retorno. Na Huddle diária, combine a entrega com o responsável.
4. Leve um bloqueio à direção. Após a decisão e o envio pelo canal oficial, registre um protocolo fictício. Consulte Concluídos e reinicie a demo.

## Testar

Com o servidor ativo, instale Playwright para Python e Chromium com `python -m pip install playwright` e `python -m playwright install chromium`. Execute `python legacy/demo/tests/fluxo.py`. Para usar Chromium já instalado, defina CHROMIUM com o caminho do executável.

## Limites

O cadastro e as ações funcionam localmente. O exemplo de leitura, a ciência da direção e a troca entre unidades são simulações no mesmo navegador. Não há autenticação, envio externo, análise de arquivos ou protocolo oficial. Reiniciar a demo apaga as alterações locais.

Antes de um piloto com dados reais, implementar isolamento por entidade, permissões por unidade e perfil, persistência compartilhada, trilha auditável, cópias de segurança, política de retenção e avaliação de proteção de dados. Validar a classificação com revisão humana.

## Lógica dos processos

O processo tem número próprio. O ofício da SES é um possível documento de origem. Inclua um parecer textual, selecione **Tramitar processo**, indique unidade, área, responsável e despacho. Na unidade de destino, registre o recebimento. A consulta a outra unidade mantém a responsabilidade na origem.

A equipe da entidade tramita, decide e responde. O monitor da Liame conduz a reunião e acompanha pendências. Em **Diretoria**, filtre por unidade, consulte a etapa de cada processo e use **Imprimir / PDF** para salvar a seleção.

Referências de fluxo do [manual público do SEI](https://manuais.processoeletronico.gov.br/pt-br/latest/SEI/index.html). O protótipo não se conecta ao SEI. Os registros textuais locais não têm assinatura digital ou validade de protocolo oficial.
