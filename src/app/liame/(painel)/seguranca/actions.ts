"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { confirmarAutoriaMfa, sincronizarRegistroMfa } from "@/lib/registro-mfa";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Remove um fator (ex.: celular perdido). Só com a sessão no segundo fator e restando outro fator
 * (a tela nem oferece o botão com um só). A remoção fica no registro administrativo.
 */
export async function removerFator(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessaoLiame();
  const id = z.uuid().safeParse(dados.get("fator_id"));
  if (!id.success) return { mensagem: "Pedido inválido." };
  const verificados = s.fatores.filter((f) => f.verificado);
  const fator = verificados.find((f) => f.id === id.data);
  if (!fator) return { mensagem: "Fator não encontrado." };
  if (verificados.length <= 1) return { mensagem: "Este é o único autenticador: cadastre um de reserva antes de remover." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.mfa.unenroll({ factorId: fator.id });
  if (error) return { mensagem: "Não foi possível remover o fator. Tente de novo." };
  await confirmarAutoriaMfa(supabase, fator.id, "mfa.fator_removido");
  const registrado = await sincronizarRegistroMfa(supabase);
  redirect(registrado ? "/liame/segundo-fator" : "/liame/segundo-fator?registro=pendente");
}
