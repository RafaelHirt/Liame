"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro, mensagemTemaRepetido } from "@/lib/erros";
import { normalizarSigla, SIGLA_REGEX } from "@/lib/formato";
import { codigosCandidatos, MOTIVO_INVALIDO } from "@/lib/funil";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

// Ações do funil de implantação (Fase 2.5b1). A sessão confere equipe + segundo fator e o banco
// confere de novo em cada função (privado.pode_configurar / e_equipe_liame). Cada ação grava na
// hora (sem "salvar tudo" no fim) e atualiza a tela. O CPF nunca volta do banco nem vai para log.

export type Resultado = { ok: true; mensagem?: string; id?: string; situacao?: string } | { ok: false; mensagem: string };

const uuid = z.uuid();
const uuidNulo = z.union([z.uuid(), z.literal(""), z.null()]).transform((v) => v || null);
const sigla = z
  .string()
  .transform(normalizarSigla)
  .pipe(z.string().regex(SIGLA_REGEX, "Sigla: 2 a 12 letras ou números, sem espaços."));
const nome = z.string().trim().min(2, "Informe o nome.").max(200, "Nome muito longo.");
const primeira = (e: z.ZodError) => e.issues[0]?.message ?? "Confira os campos.";

type RespostaBanco = { ok: boolean; erro?: string; id?: string; [k: string]: unknown };
const falha = (mensagem: string): Resultado => ({ ok: false, mensagem });
const SEM_PERMISSAO = "Sem permissão: só a equipe Liame, com segundo fator, faz esta operação.";

/** Erro do banco (hint) ou recusa ({ok:false}) viram mensagem; senão, null. */
function recusa(error: Parameters<typeof mensagemDeErro>[0] | null, data: unknown, duplicado?: string): Resultado | null {
  if (error) return falha(error.code === "23505" && duplicado && !error.hint ? duplicado : mensagemDeErro(error));
  const r = data as RespostaBanco | null;
  if (r && r.ok === false) return falha(r.erro === "sem_permissao" ? SEM_PERMISSAO : mensagemDeErro({ hint: r.erro }));
  return null;
}

async function cliente() {
  await obterSessaoLiame();
  return criarClienteServidor();
}

// ------------------------------------------------------------------ 1. entidade

export async function salvarEntidade(entrada: { entidade_id: string; nome: string; cnpj: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, nome, cnpj: z.string().max(30) }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("salvar_entidade", { p_entidade: r.data.entidade_id, p_nome: r.data.nome, p_cnpj: r.data.cnpj });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Entidade salva." };
}

/** Guarda a etapa em uso para retomar dali (S1). Navegação: não vai para o registro. */
export async function marcarEtapa(entidade_id: string, etapa: number): Promise<void> {
  if (!uuid.safeParse(entidade_id).success || !Number.isInteger(etapa) || etapa < 1 || etapa > 7) return;
  const supabase = await cliente();
  await supabase.rpc("marcar_etapa", { p_entidade: entidade_id, p_etapa: etapa });
}

// ------------------------------------------------------------------ 2. unidades

export async function criarUnidade(entrada: { entidade_id: string; sigla: string; nome: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, sigla, nome }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("criar_unidade", { p_entidade: r.data.entidade_id, p_sigla: r.data.sigla, p_nome: r.data.nome });
  const x = recusa(error, data, "A entidade já tem uma unidade com essa sigla.");
  if (x) return x;
  refresh();
  return { ok: true, id: (data as RespostaBanco).id, mensagem: `Unidade ${r.data.sigla} criada, já com a Diretoria.` };
}

export async function renomearUnidade(entrada: { entidade_id: string; id: string; nome: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid, nome }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.from("unidade").update({ nome: r.data.nome }).eq("id", r.data.id).eq("entidade_id", r.data.entidade_id).select("id");
  if (error) return falha(mensagemDeErro(error));
  if (!data?.length) return falha("Unidade não encontrada ou sem permissão.");
  refresh();
  return { ok: true, mensagem: "Nome salvo." };
}

export async function excluirUnidade(entrada: { id: string }): Promise<Resultado> {
  const r = z.object({ id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("excluir_unidade", { p_unidade: r.data.id });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Unidade excluída." };
}

export async function ativarUnidade(entrada: { entidade_id: string; id: string; ativa: boolean }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid, ativa: z.boolean() }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.from("unidade").update({ ativa: r.data.ativa }).eq("id", r.data.id).eq("entidade_id", r.data.entidade_id).select("id");
  if (error) return falha(mensagemDeErro(error));
  if (!data?.length) return falha("Unidade não encontrada ou sem permissão.");
  refresh();
  return { ok: true, mensagem: r.data.ativa ? "Unidade reativada." : "Unidade desativada." };
}

// ------------------------------------------------------------------ 3. cargos

export async function importarCargos(entrada: { entidade_id: string; padroes: string[] }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, padroes: z.array(uuid).min(1, "Nada a importar.").max(200) }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("importar_cargos", { p_entidade: r.data.entidade_id, p_padroes: r.data.padroes });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  const n = Number((data as RespostaBanco).importados ?? 0);
  return { ok: true, mensagem: n === 1 ? "1 cargo importado." : `${n} cargos importados.` };
}

/** O que aconteceu de fato ao criar o cargo (S3 da auditoria do PR #12). */
function mensagemCargo(nome: string, d: { criados: number; reativados: number; existentes: number }) {
  const partes = [
    d.criados && (d.criados === 1 ? "criado" : `criado em ${d.criados} lugares`),
    d.reativados && (d.reativados === 1 ? "reativado" : `reativado em ${d.reativados} lugares`),
    d.existentes && (d.existentes === 1 ? "já existia" : `já existia em ${d.existentes} lugares`),
  ].filter(Boolean);
  return `Cargo ${nome}: ${partes.join("; ")}.`;
}

/** Cargo novo para um ou mais escopos (ajustes da homologação): todos = a entidade toda. */
export async function criarCargo(entrada: { entidade_id: string; nome: string; todos: boolean; corporativo: boolean; unidades: string[] }): Promise<Resultado> {
  const r = z
    .object({
      entidade_id: uuid,
      nome: z.string().trim().min(2, "Informe o nome do cargo.").max(80, "Nome muito longo."),
      todos: z.boolean(),
      corporativo: z.boolean(),
      unidades: z.array(uuid).max(500),
    })
    .refine((x) => x.todos || x.corporativo || x.unidades.length > 0, "Marque onde o cargo vale.")
    .safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("criar_cargo", {
    p_entidade: r.data.entidade_id,
    p_nome: r.data.nome,
    p_todos: r.data.todos,
    p_corporativo: r.data.corporativo,
    p_unidades: r.data.todos ? [] : r.data.unidades,
  });
  const x = recusa(error, data, "Já existe um cargo com esse nome aqui.");
  if (x) return x;
  refresh();
  const d = data as { ids: string[]; criados: number; reativados: number; existentes: number };
  return { ok: true, id: d.ids[0], mensagem: mensagemCargo(r.data.nome, d) };
}

export async function salvarCargo(entrada: { entidade_id: string; id: string | null; unidade_id: string | null; nome: string }): Promise<Resultado> {
  const r = z
    .object({ entidade_id: uuid, id: uuidNulo, unidade_id: uuidNulo, nome: z.string().trim().min(2, "Informe o nome do cargo.").max(80, "Nome muito longo.") })
    .safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("salvar_cargo", {
    p_id: r.data.id,
    p_entidade: r.data.entidade_id,
    p_unidade: r.data.unidade_id,
    p_nome: r.data.nome,
  });
  const x = recusa(error, data, "Já existe um cargo com esse nome aqui.");
  if (x) return x;
  refresh();
  return { ok: true, id: (data as RespostaBanco).id, mensagem: r.data.id ? "Cargo salvo." : `Cargo ${r.data.nome} criado.` };
}

export async function removerCargo(entrada: { id: string }): Promise<Resultado> {
  const r = z.object({ id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("remover_cargo", { p_id: r.data.id });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: (data as RespostaBanco).acao === "desativado" ? "Cargo desativado: quem já tem continua com ele." : "Cargo excluído." };
}

// ------------------------------------------------------------------ 4. caixas e pessoas

export async function criarCaixa(entrada: {
  entidade_id: string;
  unidade_id: string | null;
  sigla: string;
  nome: string;
  ligada_a_id: string | null;
}): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, unidade_id: uuidNulo, sigla, nome, ligada_a_id: uuidNulo }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.from("area").insert(r.data).select("id").single();
  if (error) return falha(error.code === "23505" && !error.hint ? "Já existe uma caixa com essa sigla aqui." : mensagemDeErro(error));
  refresh();
  return { ok: true, id: data.id, mensagem: `Caixa ${r.data.sigla} criada.` };
}

export async function salvarCaixa(entrada: { entidade_id: string; id: string; nome: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid, nome }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.from("area").update({ nome: r.data.nome }).eq("id", r.data.id).eq("entidade_id", r.data.entidade_id).select("id");
  if (error) return falha(mensagemDeErro(error));
  if (!data?.length) return falha("Caixa não encontrada ou sem permissão.");
  refresh();
  return { ok: true, mensagem: "Caixa salva." };
}

/** Muda a caixa de lugar no organograma (nulo = caixas soltas). O banco confere ciclo e unidade. */
export async function moverCaixa(entrada: { entidade_id: string; id: string; ligada_a_id: string | null }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid, ligada_a_id: uuidNulo }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase
    .from("area")
    .update({ ligada_a_id: r.data.ligada_a_id })
    .eq("id", r.data.id)
    .eq("entidade_id", r.data.entidade_id)
    .select("id");
  if (error) return falha(mensagemDeErro(error));
  if (!data?.length) return falha("Caixa não encontrada ou sem permissão.");
  refresh();
  return { ok: true };
}

export async function desativarCaixa(entrada: { id: string; substituta: string | null }): Promise<Resultado> {
  const r = z.object({ id: uuid, substituta: uuidNulo }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("desativar_caixa", { p_area: r.data.id, p_substituta: r.data.substituta });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Caixa desativada." };
}

export async function reativarCaixa(entrada: { entidade_id: string; id: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.from("area").update({ ativa: true }).eq("id", r.data.id).eq("entidade_id", r.data.entidade_id).select("id");
  if (error) return falha(mensagemDeErro(error));
  if (!data?.length) return falha("Caixa não encontrada ou sem permissão.");
  refresh();
  return { ok: true, mensagem: "Caixa reativada." };
}

/**
 * Caixa máxima (recebe e responde quando a diretoria da unidade está sem usuários habilitados).
 * Na implantação, quem escolhe é a equipe; depois da ativação, a administração da entidade (o banco
 * confere a situação, com trava). Unidade nula = Corporativo; caixa nula = Diretoria Executiva.
 */
export async function definirCaixaMaximaFunil(entrada: { entidade_id: string; unidade_id: string | null; area_id: string | null }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, unidade_id: uuidNulo, area_id: uuidNulo }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("definir_caixa_maxima", {
    p_entidade: r.data.entidade_id,
    p_unidade: r.data.unidade_id,
    p_area: r.data.area_id,
  });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Caixa máxima salva." };
}

/** Caixa do protocolo central (entrada simulada), escolhida pela equipe na implantação. */
export async function definirCaixaProtocoloFunil(entrada: { entidade_id: string; area_id: string | null }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, area_id: uuidNulo }).safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("definir_caixa_protocolo", { p_entidade: r.data.entidade_id, p_area: r.data.area_id });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Caixa do protocolo salva." };
}

export async function salvarPessoa(entrada: {
  entidade_id: string;
  id: string | null;
  nome: string;
  email: string;
  cpf: string;
  cargo_id: string | null;
  area_id: string | null;
  administrador: boolean;
}): Promise<Resultado> {
  const r = z
    .object({
      entidade_id: uuid,
      id: uuidNulo,
      nome: z.string().trim().min(2, "Informe o nome completo.").max(120, "Nome muito longo."),
      email: z.string().trim().max(254),
      cpf: z.string().max(20),
      cargo_id: uuidNulo,
      area_id: uuidNulo,
      administrador: z.boolean(),
    })
    .safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const v = r.data;
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("salvar_pessoa", {
    p_id: v.id,
    p_entidade: v.entidade_id,
    p_nome: v.nome,
    p_email: v.email,
    p_cpf: v.cpf,
    p_cargo: v.cargo_id,
    p_area: v.area_id,
    p_administrador: v.administrador,
  });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  const resp = data as RespostaBanco;
  return {
    ok: true,
    id: resp.id,
    situacao: String(resp.situacao),
    mensagem: resp.situacao === "rascunho" ? `${v.nome} salva como incompleta: fica fora dos convites até completar.` : `${v.nome} salva.`,
  };
}

/** Tira a pessoa da caixa (sem apagar o cadastro). Sem caixa e sem administração, fica incompleta. */
export async function tirarDaCaixa(entrada: { entidade_id: string; id: string }): Promise<Resultado> {
  const r = z.object({ entidade_id: uuid, id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data: p, error: e1 } = await supabase
    .from("pessoa")
    .select("nome, email, cargo_id, administrador")
    .eq("id", r.data.id)
    .eq("entidade_id", r.data.entidade_id)
    .maybeSingle();
  if (e1 || !p) return falha("Pessoa não encontrada.");
  const { data, error } = await supabase.rpc("salvar_pessoa", {
    p_id: r.data.id,
    p_entidade: r.data.entidade_id,
    p_nome: p.nome,
    p_email: p.email ?? "",
    p_cpf: "",
    p_cargo: p.cargo_id,
    p_area: null,
    p_administrador: p.administrador,
  });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: `${p.nome} saiu da caixa.` };
}

export async function excluirPessoa(entrada: { id: string }): Promise<Resultado> {
  const r = z.object({ id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("excluir_pessoa", { p_id: r.data.id });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Cadastro excluído." };
}

// ------------------------------------------------------------------ 5. temas

export async function definirTema(entrada: {
  entidade_id: string;
  unidade_id: string | null;
  tema: string;
  destino: string | null;
  acompanham: string[];
}): Promise<Resultado> {
  const r = z
    .object({ entidade_id: uuid, unidade_id: uuidNulo, tema: uuid, destino: uuidNulo, acompanham: z.array(uuid).max(500) })
    .safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("definir_tema", {
    p_entidade: r.data.entidade_id,
    p_unidade: r.data.unidade_id,
    p_tema: r.data.tema,
    p_destino: r.data.destino,
    p_acompanham: r.data.acompanham,
  });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true };
}

/** Tema novo no catálogo do Liame (é uma especialidade; a equipe mantém o catálogo). */
export async function criarTema(entrada: { nome: string; codigo: string }): Promise<Resultado> {
  const r = z
    .object({
      nome: z.string().trim().min(2, "Informe o nome do tema.").max(80, "Nome muito longo."),
      codigo: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(z.string().regex(/^([A-Z]{2,6})?$/, "Código: 2 a 6 letras, sem acento (ou em branco para gerar).")),
    })
    .safeParse(entrada);
  if (!r.success) return falha(primeira(r.error));
  const supabase = await cliente();
  // Código em branco: o banco grava o primeiro livre da lista gerada do nome (I1 da reauditoria).
  const { data, error } = await supabase.rpc("criar_tema", {
    p_nome: r.data.nome,
    p_descricao: null,
    p_codigo: r.data.codigo,
    p_candidatos: r.data.codigo ? [] : codigosCandidatos(r.data.nome),
  });
  if (error) return falha(mensagemTemaRepetido(error));
  const x = recusa(null, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: `Tema ${r.data.nome} criado (código ${(data as { codigo: string }).codigo}).` };
}

// ------------------------------------------------------------------ 7. liberar acesso

export type LinkGerado = { pessoa_id: string; nome: string; email: string; token: string };
export type ResultadoEmissao =
  | { ok: true; repetido: boolean; links: LinkGerado[] }
  | { ok: false; mensagem: string; invalidos?: { pessoa_id?: string; nome?: string; motivo: string }[] };

/**
 * Gera os links de convite (D8: na homologação são copiados; nenhum e-mail sai). A chave vem da
 * tela e torna o pedido idempotente: repetir (ex.: a conexão caiu) devolve o lote sem links novos.
 * O link aparece só nesta resposta: não é guardado nem registrado em lugar nenhum.
 */
export async function emitirConvites(entrada: { entidade_id: string; pessoas: string[]; chave: string; justificativa: string }): Promise<ResultadoEmissao> {
  const r = z
    .object({
      entidade_id: uuid,
      pessoas: z.array(uuid).min(1, "Escolha quem convidar.").max(3000, "No máximo 3.000 pessoas por envio."),
      chave: uuid,
      justificativa: z.string().trim().min(10, "Escreva uma justificativa de 10 a 500 caracteres.").max(500, "Escreva uma justificativa de 10 a 500 caracteres."),
    })
    .safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: primeira(r.error) };
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("emitir_convites", {
    p_entidade: r.data.entidade_id,
    p_pessoas: r.data.pessoas,
    p_chave: r.data.chave,
    p_justificativa: r.data.justificativa,
  });
  if (error) return { ok: false, mensagem: mensagemDeErro(error) };
  const resp = data as RespostaBanco & {
    repetido?: boolean;
    invalidos?: { pessoa_id?: string; nome?: string; motivo: string }[];
    convites?: { pessoa_id: string; nome: string; email: string; token?: string }[];
  };
  if (!resp.ok) {
    if (resp.erro === "itens_invalidos") {
      const lista = (resp.invalidos ?? []).map((i) => `${i.nome ?? "Cadastro"}: ${MOTIVO_INVALIDO[i.motivo] ?? i.motivo}`).join("; ");
      return { ok: false, mensagem: `Nenhum link foi gerado. Corrija antes: ${lista}.`, invalidos: resp.invalidos };
    }
    return { ok: false, mensagem: resp.erro === "sem_permissao" ? "Depois da ativação, só a administração da entidade gera convites." : mensagemDeErro({ hint: resp.erro }) };
  }
  refresh();
  return {
    ok: true,
    repetido: Boolean(resp.repetido),
    links: (resp.convites ?? []).filter((c) => c.token).map((c) => ({ pessoa_id: c.pessoa_id, nome: c.nome, email: c.email, token: c.token! })),
  };
}

export async function revogarConvite(entrada: { id: string }): Promise<Resultado> {
  const r = z.object({ id: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("revogar_convite", { p_convite: r.data.id });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Convite cancelado: a pessoa volta para A convidar." };
}

/** Confirmação do administrador pela equipe (v4, I2). Formulário de ConfirmarAcao, com justificativa. */
export async function confirmarAdministrador(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ convite_id: uuid, justificativa: z.string().trim().min(10, "Escreva uma justificativa de 10 a 500 caracteres.").max(500) })
    .safeParse({ convite_id: dados.get("convite_id"), justificativa: dados.get("justificativa") });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("confirmar_administrador", { p_convite: r.data.convite_id, p_justificativa: r.data.justificativa });
  if (error) return { mensagem: mensagemDeErro(error) };
  const resp = data as RespostaBanco;
  if (!resp.ok) return { mensagem: resp.erro === "ja_confirmado" ? "Este administrador já foi confirmado." : resp.erro === "sem_permissao" ? SEM_PERMISSAO : "Operação recusada." };
  refresh();
  return { ok: true, mensagem: "Administrador confirmado." };
}
