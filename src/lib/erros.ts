type ErroBanco = { code?: string; message?: string; hint?: string | null } | null | undefined;

/** Motivos de recusa das regras do banco (campo hint dos triggers da migração). */
const POR_MOTIVO: Record<string, string> = {
  unidade_inativa: "A unidade está inativa. Reative a unidade antes.",
  area_inativa: "A área escolhida está inativa.",
  area_com_perfis: "Há pessoas lotadas nesta área. Transfira-as em Usuários e perfis antes de desativá-la.",
  unidade_com_perfis: "Há pessoas lotadas nesta unidade. Transfira-as em Usuários e perfis antes de desativá-la.",
  perfil_incoerente: "A área escolhida não pertence à unidade do perfil.",
  area_com_processos: "Há processos abertos nesta área. Redistribua-os para outra área antes de desativá-la.",
  unidade_com_processos:
    "Há processos em aberto nesta unidade ou com providências nas suas áreas. Conclua-os ou redistribua-os antes de desativá-la.",
  sem_permissao: "Você não tem permissão para esta ação neste processo.",
  processo_concluido: "Este processo já foi concluído.",
  nao_aberto_na_area: "O processo não está aberto na sua área.",
  sem_destino: "Escolha pelo menos uma área que ainda não tenha o processo aberto.",
  destino_invalido: "Área de destino inválida ou inativa.",
  diretoria_responde: "A diretoria conclui o processo respondendo ao órgão.",
  unidade_sem_diretoria: "A unidade não tem diretoria ativa nem caixa máxima com usuários habilitados. Defina-as no organograma.",
  sem_quem_responda:
    "A diretoria e a caixa máxima da unidade estão sem usuários habilitados. O processo continua na sua área até alguém ser habilitado.",
  destino_sem_pessoas: "A caixa de destino está sem usuários habilitados. Escolha uma caixa com alguém lotado.",
  caixa_maxima_inativa: "A caixa máxima precisa estar ativa.",
  entidade_suspensa: "A entidade está suspensa: a caixa máxima não pode ser alterada agora.",
  simulacao_desligada: "A entrada simulada não está ligada neste ambiente.",
  sessao_teste_encerrada: "O teste terminou. Entre de novo com a conta da equipe Liame.",
  sessao_encerrada: "Sua sessão terminou. Entre de novo.",
  sem_sessao: "Sua sessão terminou durante a troca. Entre de novo com a conta da equipe.",
  sessao_invalida: "A sessão criada para a troca não conferiu com a conta de teste. Tente de novo.",
  troca_desligada: "A troca de usuário não está ligada neste ambiente.",
  conta_indisponivel: "Essa conta de teste não está disponível agora.",
  conta_ficticia_exclusiva: "Essa conta tem perfil em outra entidade: conta de teste é de uma entidade só.",
  conta_nao_ficticia: "Só contas com e-mail .liame.test podem ser de teste.",
  mensagem_ja_tratada: "Esta mensagem já foi tratada por outra pessoa. Atualize a Entrada.",
  mensagem_invalida: "Mensagem não encontrada.",
  imutavel: "A mensagem recebida não pode ser alterada nem apagada, só tratada.",
  motivo_invalido: "Escolha o motivo.",
  caixa_protocolo_inativa: "A caixa do protocolo precisa estar ativa.",
  caixa_protocolo_corporativo: "A caixa do protocolo precisa ser do Corporativo.",
  organograma_em_alteracao: "O organograma está sendo alterado neste momento. Tente de novo.",
  caixa_maxima_outra_unidade: "A caixa máxima é do Corporativo ou da própria unidade.",
  caixa_maxima_diretoria: "A caixa máxima é diferente da diretoria da unidade.",
  orgao_invalido: "Órgão inválido ou inativo.",
  recebimento_futuro: "A data de recebimento não pode estar no futuro.",
  prazo_invalido: "Confira o prazo: entre 1 e 365 dias, ou uma data final depois do recebimento.",
  documento_vazio: "Cole o texto do documento recebido.",
  texto_vazio: "Escreva o texto antes de registrar.",
  sem_area: "Escolha a área em que está. Sem área, você só consulta os dados na Pesquisa.",
  nao_recebido: "Abra o processo na sua área (receber) antes de atribuí-lo ou assumi-lo.",
  usuario_fora_da_area: "Essa pessoa não está lotada na sua área.",
  retorno_invalido: "O retorno programado precisa ser uma data futura.",
  retorno_pendente:
    "Há retorno programado pendente: devolva o processo para a área que pediu ou mantenha-o aberto na sua área.",
  retorno_encerrado: "Este retorno programado já foi encerrado.",
  nao_participou: "O processo não passou pela sua área.",
  ja_aberto: "O processo já está aberto na sua área.",
  so_diretoria_responde:
    "Só a diretoria da unidade do processo responde ao órgão (ou a caixa máxima, enquanto a diretoria estiver sem usuários habilitados).",
  tipo_invalido: "Tipo de minuta inválido.",
  conteudo_restrito: "O conteúdo dos documentos é só das áreas por onde o processo passou.",
  area_com_retornos:
    "Há retorno programado pendente com esta área (devendo ou esperando). Redistribua os processos dela antes de desativá-la.",
  unidade_com_retornos:
    "Há retorno programado pendente com áreas desta unidade. Redistribua os processos delas antes de desativá-la.",
  documento_grande: "O documento passou do tamanho máximo (100.000 caracteres). Divida em mais de um documento; o texto continua no editor.",
  conteudo_invalido: "A formatação do documento tem algo que o editor não aceita. Copie o texto, cole sem formatação e tente salvar de novo.",
  minuta_alterada: "Outra pessoa da área criou, alterou ou excluiu esta minuta depois que você abriu a página. Recarregue e confira antes de continuar.",
  pendencias_abertas:
    "Há providências ou retornos pendentes em outras áreas. Aguarde a conclusão ou justifique a conclusão excepcional.",
  retorno_circular: "Essa área já espera um retorno da sua. Devolva o processo a ela, sem novo retorno programado.",
  historico_imutavel: "O histórico e os documentos não podem ser alterados, só complementados.",
  // Mega pacote · ente público, processo interno, juntada e documentos
  ente_invalido: "Ente público inválido ou inativo.",
  sigla_repetida: "Essa sigla já está em uso. Escolha outra.",
  lista_invalida: "Confira a lista: há itens repetidos, vazios ou demais.",
  numero_ente_definido: "O número do processo no ente já foi informado e não muda.",
  processo_ente_existe: "Esse número do ente já está num processo do Liame. Junte o ofício a ele.",
  caixa_protocolo_unidade: "O protocolo da unidade é uma área ativa da própria unidade.",
  processo_invalido: "Processo não encontrado ou fora do seu alcance.",
  minuta_em_assinatura: "O documento está em assinatura. Cancele a assinatura para editar.",
  assunto_grande: "Assunto com até 200 caracteres.",
  falta_assunto: "Falta o Assunto do documento.",
  falta_para: "Falta o Para do documento.",
  pessoa_indisponivel: "Uma das pessoas escolhidas não pode assinar agora. Escolha outra.",
  senha_necessaria: "Confirme a sua senha para assinar.",
  ja_assinada: "O documento já está assinado.",
  sem_assinatura: "O documento só é enviado depois de assinado por todos.",
  falta_assinatura_diretoria: "O ofício ao ente precisa da assinatura da diretoria. Peça a assinatura dela.",
  // Fase 2.2 · perfil em uso e ferramentas da área
  perfil_nao_selecionado: "Escolha a área em que está antes de continuar. Recarregue a página e tente de novo.",
  perfil_divergente: "A ação usa outra área que não a selecionada. Recarregue a página e confira a área em que está.",
  lista_grande: "Lista grande demais para carregar de uma vez. Recarregue a página.",
  modelo_alterado: "Outra pessoa alterou este modelo depois que você abriu a página. Recarregue e confira antes de salvar.",
  variavel_invalida: "O modelo usa um campo automático que não existe. Use só os campos da lista.",
  modelo_invalido: "Modelo não encontrado ou não disponível para a sua área.",
  marcador_repetido: "A área já tem um marcador com esse nome.",
  marcador_inativo: "Este marcador está desativado. Reative-o em Marcadores da área.",
  anotacao_alterada: "Outra pessoa da área alterou ou removeu a anotação depois que você abriu a página. Recarregue e confira.",
  relacionamento_invalido: "Escolha outro processo para relacionar.",
  ja_relacionado: "Os processos já estão relacionados.",
  relacionamento_desfeito: "Este vínculo já foi desfeito.",
  grupo_repetido: "A área já tem um grupo com esse nome.",
  grupo_inativo: "Este grupo está desativado. Escolha outro ou reative-o em Acompanhamento especial.",
  registro_imutavel: "O vínculo entre processos não é apagado nem alterado: só pode ser desfeito.",
  // Fase 2.3 · usabilidade
  so_providencias: "Só quem tem o processo para providências assume. Para conhecimento, registre a ciência.",
  ja_atribuido: "Este processo acabou de ser assumido por outra pessoa. A tela foi atualizada.",
  filtro_invalido: "Filtro inválido. Escolha um dos contadores.",
  // Fase 2.5a · implantação, equipe Liame, especialidades e organograma
  entidade_indisponivel:
    "A entidade não está disponível para uso: está em implantação ou suspensa. Fale com a administração da entidade.",
  identidade_misturada:
    "Esta conta não pode ser da equipe Liame e de uma entidade ao mesmo tempo. Use contas separadas.",
  ultima_equipe: "Esta é a última conta ativa da equipe Liame e não pode ser desativada.",
  recuperacao_mfa_invalida:
    "Recuperação do segundo fator recusada: informe quem executa (outra pessoa ativa da equipe Liame) e uma justificativa de 10 a 500 caracteres.",
  ultimo_administrador:
    "Este é o último administrador ativo da entidade. Cadastre outro administrador antes ou peça o procedimento emergencial à equipe Liame.",
  organograma_ciclo: "Essa ligação formaria um ciclo no organograma: a área ficaria abaixo dela mesma.",
  organograma_superior_inativa: "A área superior escolhida está inativa.",
  organograma_corporativa: "Área corporativa só pode ficar ligada a outra área corporativa.",
  organograma_outra_unidade: "A área só pode ficar ligada a uma área da mesma unidade ou a uma área corporativa.",
  area_com_subordinadas: "Há áreas ativas ligadas a esta. Mude a ligação delas no organograma antes de desativá-la.",
  especialidade_invalida: "Tema inválido ou desativado. Escolha um do catálogo.",
  codigo_permanente: "O código do tema é permanente e não pode ser alterado.",
  justificativa_invalida: "Escreva uma justificativa de 10 a 500 caracteres.",
  transicao_invalida: "Essa mudança de situação não é permitida para a entidade.",
  implantacao_incompleta: "A implantação ainda tem itens obrigatórios pendentes. Confira o painel antes de ativar.",
  pedido_respondido: "Este pedido já foi respondido.",
  nao_encontrado: "Registro não encontrado. Recarregue a página.",
  ideia_sem_situacao: "Falta dizer se a ideia foi feita ou volta para a lista. Tente o check de novo.",
  // Fase 2.5b1 · funil de implantação
  organograma_dex: "A Diretoria Executiva fica no topo do Corporativo: não fica abaixo de outra caixa.",
  cnpj_invalido: "CNPJ inválido. Confira os 14 números.",
  unidade_nao_vazia: "A unidade já tem caixas, pessoas, cargos, temas ou processos: não pode ser excluída, só desativada.",
  email_invalido: "E-mail inválido.",
  email_fora_do_teste: "Na homologação, use só e-mails de teste (ex.: nome@entidade.liame.test).",
  cpf_invalido: "CPF inválido. Confira os 11 números.",
  area_invalida: "Caixa inválida ou desativada.",
  cargo_invalido: "Este cargo não vale para a unidade desta caixa. Escolha outro ou crie um cargo.",
  cargo_sem_escopo: "Marque onde o cargo vale: a entidade toda, o Corporativo ou alguma unidade.",
  unidade_invalida: "Unidade inválida ou desativada.",
  tema_sem_codigo: "Não achei um código livre para esse nome: escreva um código.",
  // Fase 2.5i · importação com IA.
  importacao_arquivo_invalido: "Envie PDF, PNG, JPG ou WEBP.",
  importacao_situacao: "Esta importação não pode ser aplicada agora. Recarregue a página.",
  importacao_outro_ente: "Esta leitura é de outro ente. Leia o organograma de novo neste ente.",
  importacao_arquivo_grande: "Cada arquivo pode ter até 20 MB.",
  importacao_muitos_arquivos: "Até 5 arquivos por importação.",
  importacao_total_grande: "Até 32 MB por importação, somando os arquivos.",
  importacao_sem_arquivo: "Escolha pelo menos um arquivo.",
  importacao_arquivo_faltando: "Um arquivo não terminou de enviar. Tente de novo.",
  importacao_nao_verificado: "Os arquivos ainda não foram conferidos pelo servidor. Tente de novo.",
  importacao_paginas: "Até 60 páginas por importação, somando os PDFs. Envie só as páginas do organograma e dos cargos.",
  importacao_arquivo_removido: "Este arquivo já saiu do armazenamento pelo prazo de retenção.",
  importacao_itens_invalidos: "A conferência tem itens inválidos. Recarregue a página.",
  portal_invalido: "Use um endereço que comece com https:// (até 300 caracteres).",
  pessoa_ativa: "Esta pessoa já entrou no Liame: e-mail, CPF, caixa e administração mudam pela administração da entidade.",
  pessoa_duplicada: "Esta entidade já tem uma pessoa com este CPF ou e-mail.",
  pessoa_com_acesso: "Esta pessoa já entrou no Liame: não pode ser excluída, só desligada pela administração.",
  tema_outra_unidade: "A caixa precisa ser da mesma unidade (ou do Corporativo, para o tema do Corporativo).",
  area_recebe_tema: "Esta caixa recebe temas: escolha a caixa que passa a recebê-los.",
  convite_nao_pendente: "Este convite não está mais pendente. A tela foi atualizada.",
  confirmacao_invalida: "A conta deste convite não pode ser confirmada como administradora.",
  pedido_invalido: "Pedido inválido. Recarregue a página e tente de novo.",
  chave_indisponivel: "A proteção do CPF não está configurada neste ambiente. Avise a equipe técnica do Liame.",
};

/** Recusa de "assumir" porque outra pessoa assumiu antes: a mensagem traz o nome (detail do banco). */
export function mensagemJaAtribuido(nome: string | null | undefined): string {
  const n = nome?.trim();
  return n ? `Este processo acabou de ser assumido por ${n}. A tela foi atualizada.` : POR_MOTIVO.ja_atribuido!;
}

/** Tema repetido: diz se foi o nome ou o código (o código automático nunca repete). */
export function mensagemTemaRepetido(erro: ErroBanco): string {
  if (erro?.code !== "23505") return mensagemDeErro(erro);
  return erro.message?.includes("especialidade_codigo_key")
    ? "Esse código já é de outro tema: troque ou deixe em branco para o Liame escolher."
    : "Já existe um tema com esse nome.";
}

/** Traduz erros do Postgres/PostgREST para mensagens em português, sem expor detalhes internos. */
/**
 * Falha cujo resultado é incerto: sem código do banco, ela aconteceu no caminho (rede, tempo
 * esgotado, servidor intermediário) e a gravação pode ter sido feita. Recusas do banco (regra,
 * versão, permissão) sempre têm código: nada foi gravado. O cliente do Supabase devolve a falha de
 * rede como resultado, sem lançar erro (conferência do PR #33, I2).
 */
export function falhaIncerta(erro: ErroBanco): boolean {
  return !erro?.code;
}

export function mensagemDeErro(erro: ErroBanco): string {
  if (erro?.hint && POR_MOTIVO[erro.hint]) return POR_MOTIVO[erro.hint]!;
  switch (erro?.code) {
    case "23505":
      return "Já existe um cadastro com essa sigla.";
    case "42501":
      return "Você não tem permissão para esta ação.";
    case "23503":
      return "Referência inválida: confira a unidade escolhida.";
    case "23514":
      return "Algum campo não está no formato esperado.";
    default:
      return "Não foi possível salvar. Tente novamente.";
  }
}
