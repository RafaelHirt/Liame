"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro, mensagemTemaRepetido } from "@/lib/erros";
import { codigosCandidatos } from "@/lib/funil";
import { normalizarSigla, SIGLA_REGEX } from "@/lib/formato";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

// Ações do Ambiente Liame (Fase 2.5a). A sessão confere equipe + segundo fator, e o banco confere
// de novo a cada chamada (privado.e_equipe_liame). Nenhuma ação lê processos ou documentos.

const sigla = z
  .string()
  .transform(normalizarSigla)
  .pipe(z.string().regex(SIGLA_REGEX, "Sigla: 2 a 12 letras ou números, sem espaços."));
const nome = z.string().trim().min(2, "Informe o nome.").max(200);
const justificativa = z.string().trim().min(10, "Escreva uma justificativa de 10 a 500 caracteres.").max(500, "Escreva uma justificativa de 10 a 500 caracteres.");
const idOpcional = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);
const marcado = z.preprocess((v) => v === "on", z.boolean());
const primeira = (e: z.ZodError) => e.issues[0]?.message ?? "Confira os campos.";

type Resposta = { ok: boolean; erro?: string; id?: string };
const recusada = (r: Resposta | null): EstadoForm | null =>
  r && !r.ok ? { mensagem: r.erro === "sem_permissao" ? "Sem permissão: só a equipe Liame, com segundo fator, faz esta operação." : "Operação recusada." } : null;

export async function criarEntidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ sigla, nome, cnpj: z.string().trim().max(18, "CNPJ inválido.").transform((v) => v || null) })
    .safeParse({ sigla: dados.get("sigla"), nome: dados.get("nome"), cnpj: dados.get("cnpj") ?? "" });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("criar_entidade", { p_sigla: r.data.sigla, p_nome: r.data.nome, p_cnpj: r.data.cnpj });
  if (error) {
    if (error.code === "23505") return { mensagem: "Já existe uma entidade com essa sigla." };
    if (error.hint === "cnpj_invalido") return { mensagem: "CNPJ inválido: confira os números (ou deixe em branco)." };
    return { mensagem: mensagemDeErro(error) };
  }
  const resp = data as Resposta;
  const recusa = recusada(resp);
  if (recusa) return recusa;
  redirect(`/liame/entidades/${resp.id}`);
}

export async function criarUnidadeLiame(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ entidade_id: z.uuid(), sigla, nome })
    .safeParse({ entidade_id: dados.get("entidade_id"), sigla: dados.get("sigla"), nome: dados.get("nome") });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("unidade").insert(r.data).select("id").single();
  if (error) return { mensagem: error.code === "23505" ? "A entidade já tem uma unidade com essa sigla." : mensagemDeErro(error) };
  // Seleciona explicitamente a unidade criada (mesmo com outras já cadastradas): as áreas criadas
  // em seguida vão para ela, com as ligações dela.
  redirect(`/liame/entidades/${r.data.entidade_id}?unidade=${data.id}&criada=1`);
}

export async function criarAreaLiame(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({
      entidade_id: z.uuid(),
      unidade_id: idOpcional,
      sigla,
      nome,
      e_diretoria: marcado,
      especialidade_id: idOpcional,
      ligada_a_id: idOpcional,
    })
    .safeParse({
      entidade_id: dados.get("entidade_id"),
      unidade_id: dados.get("unidade_id") ?? "",
      sigla: dados.get("sigla"),
      nome: dados.get("nome"),
      e_diretoria: dados.get("e_diretoria"),
      especialidade_id: dados.get("especialidade_id") ?? "",
      ligada_a_id: dados.get("ligada_a_id") ?? "",
    });
  if (!r.success) return { mensagem: primeira(r.error) };
  if (r.data.e_diretoria && !r.data.unidade_id) return { mensagem: "Só áreas de uma unidade podem ser a diretoria da unidade." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.from("area").insert(r.data);
  if (error) {
    return {
      mensagem: error.code === "23505" ? (r.data.e_diretoria ? "A unidade já tem diretoria, ou a sigla já existe." : "Já existe uma área com essa sigla aqui.") : mensagemDeErro(error),
    };
  }
  refresh();
  return { ok: true, mensagem: `Área ${r.data.sigla} criada.` };
}

/** Edita nome, especialidade e "ligada a" de uma área (a sigla nunca muda). Usada pela equipe. */
export async function salvarAreaLiame(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ id: z.uuid(), entidade_id: z.uuid(), nome, especialidade_id: idOpcional, ligada_a_id: idOpcional })
    .safeParse({
      id: dados.get("id"),
      entidade_id: dados.get("entidade_id"),
      nome: dados.get("nome"),
      especialidade_id: dados.get("especialidade_id") ?? "",
      ligada_a_id: dados.get("ligada_a_id") ?? "",
    });
  if (!r.success) return { mensagem: primeira(r.error) };
  const { id, entidade_id, ...campos } = r.data;
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("area").update(campos).eq("id", id).eq("entidade_id", entidade_id).select("id");
  if (error) return { mensagem: mensagemDeErro(error) };
  if (!data?.length) return { mensagem: "Área não encontrada ou sem permissão." };
  refresh();
  return { ok: true, mensagem: "Salvo." };
}

export async function alternarAtivoLiame(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ tabela: z.enum(["unidade", "area"]), id: z.uuid(), entidade_id: z.uuid(), ativo: z.enum(["true", "false"]).transform((v) => v === "true") })
    .safeParse({ tabela: dados.get("tabela"), id: dados.get("id"), entidade_id: dados.get("entidade_id"), ativo: dados.get("ativo") });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from(r.data.tabela)
    .update({ ativa: r.data.ativo })
    .eq("id", r.data.id)
    .eq("entidade_id", r.data.entidade_id)
    .select("id");
  if (error) return { mensagem: mensagemDeErro(error) };
  if (!data?.length) return { mensagem: "Item não encontrado ou sem permissão." };
  refresh();
  return { ok: true, mensagem: r.data.ativo ? "Reativado." : "Desativado." };
}

const SITUACOES = { ativa: "Entidade ativada.", suspensa: "Entidade suspensa." } as const;

export async function mudarSituacao(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ entidade_id: z.uuid(), situacao: z.enum(["ativa", "suspensa"]), justificativa })
    .safeParse({ entidade_id: dados.get("entidade_id"), situacao: dados.get("situacao"), justificativa: dados.get("justificativa") });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("mudar_situacao_entidade", {
    p_entidade: r.data.entidade_id,
    p_situacao: r.data.situacao,
    p_justificativa: r.data.justificativa,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  const recusa = recusada(data as Resposta);
  if (recusa) return recusa;
  refresh();
  return { ok: true, mensagem: SITUACOES[r.data.situacao] };
}

export async function desativarAdministrador(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z.object({ perfil_id: z.uuid(), justificativa }).safeParse({ perfil_id: dados.get("perfil_id"), justificativa: dados.get("justificativa") });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("desativar_admin_emergencia", { p_perfil: r.data.perfil_id, p_justificativa: r.data.justificativa });
  if (error) return { mensagem: mensagemDeErro(error) };
  const recusa = recusada(data as Resposta);
  if (recusa) return recusa;
  refresh();
  return { ok: true, mensagem: "Administrador desativado. O procedimento ficou no registro administrativo." };
}

const codigoEsp = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^([A-Z]{2,6})?$/, "Código: 2 a 6 letras, sem acento (ex.: FIN), ou deixe em branco para gerar."))
  .transform((v) => v || null);

export async function salvarEspecialidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const id = idOpcional.safeParse(dados.get("id") ?? "");
  if (!id.success) return { mensagem: "Pedido inválido." };
  const r = z
    .object({
      codigo: id.data ? z.any().transform(() => null) : codigoEsp,
      nome: z.string().trim().min(2, "Informe o nome.").max(80),
      descricao: z.string().trim().max(300).transform((v) => v || null),
      ativa: marcado,
    })
    .safeParse({ codigo: dados.get("codigo") ?? "", nome: dados.get("nome"), descricao: dados.get("descricao") ?? "", ativa: dados.get("ativa") });
  if (!r.success) return { mensagem: primeira(r.error) };
  const supabase = await criarClienteServidor();
  if (!id.data) {
    // Código em branco: o banco grava o primeiro livre da lista gerada do nome (I1 da reauditoria).
    const criado = await supabase.rpc("criar_tema", {
      p_nome: r.data.nome,
      p_descricao: r.data.descricao,
      p_codigo: r.data.codigo,
      p_candidatos: r.data.codigo ? [] : codigosCandidatos(r.data.nome),
    });
    if (criado.error) return { mensagem: mensagemTemaRepetido(criado.error) };
    const recusaCriar = recusada(criado.data as Resposta);
    if (recusaCriar) return recusaCriar;
    refresh();
    return { ok: true, mensagem: `Tema ${(criado.data as { codigo: string }).codigo} criado.` };
  }
  const { data, error } = await supabase.rpc("salvar_especialidade", {
    p_id: id.data,
    p_codigo: null,
    p_nome: r.data.nome,
    p_descricao: r.data.descricao,
    p_ativa: r.data.ativa,
  });
  if (error) return { mensagem: mensagemTemaRepetido(error) };
  const recusa = recusada(data as Resposta);
  if (recusa) return recusa;
  refresh();
  return { ok: true, mensagem: "Tema salvo." };
}

export async function responderPedido(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const base = z.object({ pedido_id: z.uuid(), aprovar: z.enum(["sim", "nao"]) }).safeParse({ pedido_id: dados.get("pedido_id"), aprovar: dados.get("aprovar") });
  if (!base.success) return { mensagem: "Pedido inválido." };
  const aprovar = base.data.aprovar === "sim";
  const codigo = aprovar ? codigoEsp.safeParse(dados.get("codigo") ?? "") : null;
  if (codigo && !codigo.success) return { mensagem: primeira(codigo.error) };
  const resposta = aprovar ? null : justificativa.safeParse(dados.get("resposta") ?? "");
  if (resposta && !resposta.success) return { mensagem: "Explique a recusa (10 a 500 caracteres)." };
  const supabase = await criarClienteServidor();
  const manual = codigo?.success ? codigo.data : null;
  // Candidatos gerados do nome gravado no pedido (não do formulário).
  const pedido = aprovar && !manual ? await supabase.from("pedido_especialidade").select("nome").eq("id", base.data.pedido_id).maybeSingle() : null;
  // S2 da reauditoria 2: falha ao ler o pedido não vira "sem código livre".
  if (pedido?.error) return { mensagem: "Não foi possível carregar o pedido agora. Tente de novo." };
  const { data, error } = await supabase.rpc("responder_pedido_especialidade", {
    p_pedido: base.data.pedido_id,
    p_aprovar: aprovar,
    p_codigo: manual,
    p_resposta: resposta?.success ? resposta.data : null,
    // Código em branco: o banco escolhe o primeiro livre (S2 da reauditoria).
    p_candidatos: pedido?.data ? codigosCandidatos(pedido.data.nome as string) : [],
  });
  if (error) return { mensagem: mensagemTemaRepetido(error) };
  const recusa = recusada(data as Resposta);
  if (recusa) return recusa;
  refresh();
  return {
    ok: true,
    mensagem: aprovar ? `Pedido aprovado: o tema entrou no catálogo com o código ${(data as { codigo: string }).codigo}.` : "Pedido recusado, com a resposta registrada.",
  };
}

/** Troca de usuário (homologação): marca ou desmarca uma conta .liame.test como conta de teste. */
export async function marcarContaDeTeste(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const [conta, valor] = String(dados.get("conta") ?? "").split("|");
  const r = z.object({ conta: z.uuid(), entidade: z.uuid() }).safeParse({ conta, entidade: dados.get("entidade_id") });
  if (!r.success || (valor !== "1" && valor !== "0")) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data: mudou, error } = await supabase.rpc("marcar_conta_de_teste", { p_conta: r.data.conta, p_entidade: r.data.entidade, p_marcada: valor === "1" });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  // Já estava assim (outra aba, clique repetido): só atualiza a tela, sem mensagem de alteração.
  if (mudou !== true) return null;
  return { ok: true, mensagem: valor === "1" ? "Conta disponível para testes." : "Conta retirada dos testes." };
}
