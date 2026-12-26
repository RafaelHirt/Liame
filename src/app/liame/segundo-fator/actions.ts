"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmarAutoriaMfa, sincronizarRegistroMfa } from "@/lib/registro-mfa";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoCadastro =
  | { etapa: "nome"; mensagem?: string }
  | { etapa: "codigo"; fatorId: string; nome: string; qr: string; segredo: string };
export type EstadoVerificacao = { mensagem?: string } | null;

const codigo = z.string().trim().regex(/^\d{6}$/, "Digite os 6 números do aplicativo autenticador.");
const nomeFator = z.string().trim().min(2, "Dê um nome ao fator (ex.: Celular).").max(40);

async function exigirEquipe() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("minha_equipe_liame");
  if (data !== "ok" && data !== "precisa_mfa") redirect("/liame/sem-acesso");
  return supabase;
}

/** Etapa 1 do cadastro: cria o fator TOTP no Supabase Auth e devolve o QR e o segredo para o aplicativo. */
export async function iniciarCadastro(_: EstadoCadastro, dados: FormData): Promise<EstadoCadastro> {
  const nome = nomeFator.safeParse(dados.get("nome"));
  if (!nome.success) return { etapa: "nome", mensagem: nome.error.issues[0]?.message };
  const supabase = await exigirEquipe();
  // Cadastros iniciados e não confirmados ficam pendentes no Auth: descarta antes de começar outro.
  // Se a limpeza falhar, avisa isso (e não "troque o nome"); os fatores verificados não são tocados.
  const LIMPEZA_FALHOU = "Não foi possível descartar um cadastro anterior não concluído. Tente de novo em instantes.";
  const { data: lista, error: erroLista } = await supabase.auth.mfa.listFactors();
  if (erroLista) return { etapa: "nome", mensagem: LIMPEZA_FALHOU };
  for (const f of lista?.all ?? []) {
    if (f.factor_type !== "totp" || f.status === "verified") continue;
    const { error: erroLimpeza } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (erroLimpeza) return { etapa: "nome", mensagem: LIMPEZA_FALHOU };
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: nome.data,
    // Nome que aparece no aplicativo autenticador (sem ele, o Supabase usa o endereço do site).
    issuer: "Liame",
  });
  if (error || !data) {
    return { etapa: "nome", mensagem: "Não foi possível iniciar o cadastro. Use outro nome para o fator e tente de novo." };
  }
  return { etapa: "codigo", fatorId: data.id, nome: nome.data, qr: data.totp.qr_code, segredo: data.totp.secret };
}

/** Etapa 2: confirma o fator com o código do aplicativo. A troca fica no registro administrativo. */
export async function confirmarCadastro(_: EstadoVerificacao, dados: FormData): Promise<EstadoVerificacao> {
  const r = z
    .object({ fatorId: z.uuid(), nome: nomeFator, codigo })
    .safeParse({ fatorId: dados.get("fatorId"), nome: dados.get("nome"), codigo: dados.get("codigo") });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira o código." };
  const supabase = await exigirEquipe();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: r.data.fatorId, code: r.data.codigo });
  if (error) return { mensagem: "Código incorreto ou vencido. Confira a hora do celular e digite o código atual." };
  // O evento é gravado pelo próprio Auth (gatilho); aqui só se confirma que foi o titular.
  await confirmarAutoriaMfa(supabase, r.data.fatorId, "mfa.fator_cadastrado");
  // Conferência de reserva; se a gravação falhar, a tela avisa e tenta de novo na próxima visita.
  const registrado = await sincronizarRegistroMfa(supabase);
  redirect(registrado ? "/liame/segundo-fator" : "/liame/segundo-fator?registro=pendente");
}

/** Entrada com o segundo fator: o código de um dos fatores já cadastrados eleva a sessão (aal2). */
export async function verificarCodigo(_: EstadoVerificacao, dados: FormData): Promise<EstadoVerificacao> {
  const r = z.object({ fatorId: z.uuid(), codigo }).safeParse({ fatorId: dados.get("fatorId"), codigo: dados.get("codigo") });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira o código." };
  const supabase = await exigirEquipe();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: r.data.fatorId, code: r.data.codigo });
  if (error) return { mensagem: "Código incorreto ou vencido. Digite o código atual do aplicativo." };
  redirect("/liame/segundo-fator");
}
