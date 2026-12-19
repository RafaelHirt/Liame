# Liame · Gestão de ofícios

MVP navegável para validar a rotina de uma entidade com várias unidades de saúde. Usa dados fictícios e armazenamento local por navegador. Não use documentos reais.

## Executar

Na raiz, execute `python3 -m http.server 3914 --bind 127.0.0.1 --directory public`. Acesse http://127.0.0.1:3914. Não há compilação. Para uma futura publicação estática, a pasta é `public`.

## Demonstração em dois minutos

1. Em Diretoria, abra o ofício 180. A direção precisa autorizar o orçamento hoje. Registre a decisão e confira o histórico.
2. Simule o recebimento ou cadastre outro exemplo em Novo ofício. Confira a unidade, o responsável e a data.
3. Peça apoio a outra unidade e simule o retorno. Na Huddle diária, combine a entrega com o responsável.
4. Leve um bloqueio à direção. Após a decisão e o envio pelo canal oficial, registre um protocolo fictício. Consulte Respondidos e reinicie a demo.

## Testar

Com o servidor ativo, instale Playwright para Python e Chromium com `python -m pip install playwright` e `python -m playwright install chromium`. Execute `python tests/fluxo.py`. Para usar Chromium já instalado, defina CHROMIUM com o caminho do executável.

## Limites

O cadastro e as ações funcionam localmente. O exemplo de leitura, a ciência da direção e a troca entre unidades são simulações no mesmo navegador. Não há autenticação, envio externo, análise de arquivos ou protocolo oficial. Reiniciar a demo apaga as alterações locais.

Antes de um piloto com dados reais, implementar isolamento por entidade, permissões por unidade e perfil, persistência compartilhada, trilha auditável, cópias de segurança, política de retenção e avaliação de proteção de dados. Validar a classificação com revisão humana.
