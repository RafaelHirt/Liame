"use client";

import { useSearchParams } from "next/navigation";
import { Formulario } from "@/components/formulario";
import { estiloCampo } from "@/components/ui";
import { entrar, sair } from "./actions";

export function FormLogin({ email = "" }: { email?: string }) {
  const params = useSearchParams();
  const erro = params.get("erro");
  const semPerfil = erro === "sem-perfil" || erro === "entidade-indisponivel";
  const testeEncerrado = erro === "teste-encerrado";
  const saidaFalhou = erro === "saida";
  return (
    <>
      <Formulario acao={entrar} rotulo="Entrar" aoEnviar="Entrando…" className="space-y-4">
        {semPerfil && (
          <p role="alert" className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta">
            {erro === "entidade-indisponivel"
              ? "A sua entidade não está disponível para uso no momento (em implantação ou suspensa). Fale com a administração da entidade."
              : "Seu usuário ainda não tem perfil ativo em nenhuma entidade. Fale com a administração."}
          </p>
        )}
        {saidaFalhou && (
          <p role="alert" className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta">
            Não foi possível sair agora. Tente de novo em instantes.
          </p>
        )}
        {testeEncerrado && (
          <p role="alert" className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta">
            O teste terminou. Entre de novo com a conta da equipe Liame.
          </p>
        )}
        <input type="hidden" name="volta" value={params.get("volta") ?? (testeEncerrado ? "/liame" : "/")} />
        <label className="block">
          <span className="mb-1 block text-sm font-medium">E-mail</span>
          <input name="email" type="email" autoComplete="username" required defaultValue={email} className={estiloCampo} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Senha</span>
          <input name="senha" type="password" autoComplete="current-password" required className={estiloCampo} />
        </label>
      </Formulario>
      {(semPerfil || testeEncerrado || saidaFalhou) && (
        <form action={sair} className="mt-4">
          <button type="submit" className="text-sm text-apagado underline hover:text-perigo">
            Sair desta conta
          </button>
        </form>
      )}
    </>
  );
}
