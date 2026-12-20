import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Marca } from "@/components/marca";
import { Carregando } from "@/components/ui";
import { FATORES_EXIGIDOS, fatoresTotp } from "@/lib/sessao-liame";
import { AVISO_REGISTRO_MFA_PENDENTE, sincronizarRegistroMfa } from "@/lib/registro-mfa";
import { criarClienteServidor } from "@/lib/supabase/server";
import { sair } from "../../login/actions";
import { CadastroFator, VerificacaoFator } from "./formularios";

export const metadata: Metadata = { title: "Segundo fator · Ambiente Liame" };

/**
 * Segundo fator da equipe Liame (D5): cadastra o principal, entra com ele (aal2), cadastra o de
 * contingência. Só com os dois o /liame abre. Quem não é da equipe vê "sem acesso".
 */
async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login?volta=/liame");
  const { data: situacao } = await supabase.rpc("minha_equipe_liame");
  if (situacao !== "ok" && situacao !== "precisa_mfa") redirect("/liame/sem-acesso");

  // Recupera registro de troca de fator que tenha falhado antes (idempotente; lê o próprio Auth).
  const [registrado, b] = await Promise.all([sincronizarRegistroMfa(supabase), busca]);
  const verificados = (await fatoresTotp()).filter((f) => f.verificado);
  const aal2 = claims.aal === "aal2";
  if (aal2 && verificados.length >= FATORES_EXIGIDOS && registrado) redirect("/liame");
  const avisoRegistro = !registrado && b.registro === "pendente";

  let titulo: string;
  let texto: string;
  let corpo: React.ReactNode;
  if (aal2 && verificados.length >= FATORES_EXIGIDOS) {
    titulo = "Autenticadores cadastrados";
    texto = "Os dois autenticadores estão ativos.";
    corpo = null;
  } else if (verificados.length === 0) {
    titulo = "Cadastre o segundo fator";
    texto = "O Ambiente Liame exige um código do aplicativo autenticador, além da senha. Comece pelo autenticador principal (o seu celular).";
    corpo = <CadastroFator nomeSugerido="Celular" />;
  } else if (!aal2) {
    titulo = "Digite o código do autenticador";
    texto = "Abra o aplicativo autenticador e digite o código de 6 números.";
    corpo = <VerificacaoFator fatores={verificados} />;
  } else {
    titulo = "Cadastre o fator de contingência";
    texto =
      "Para não perder o acesso se o celular quebrar ou sumir, cadastre um segundo autenticador: outro aparelho ou um gerenciador de senhas com TOTP.";
    corpo = <CadastroFator nomeSugerido="Contingência" />;
  }

  return (
    <>
      <p className="mb-1 font-mono text-xs uppercase tracking-wider text-apagado">
        Ambiente Liame · passo {verificados.length === 0 ? 1 : !aal2 ? 2 : 3} de 3
      </p>
      <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
      <p className="mb-6 mt-1 text-apagado">{texto}</p>
      {avisoRegistro && (
        <p role="alert" className="mb-4 rounded-lg bg-alerta-suave px-4 py-3 text-sm text-alerta" data-testid="registro-mfa-pendente">
          {AVISO_REGISTRO_MFA_PENDENTE}
        </p>
      )}
      {aal2 && verificados.length >= FATORES_EXIGIDOS ? (
        <a href="/liame" className="text-sm text-marca hover:underline">
          Continuar para o Ambiente Liame
        </a>
      ) : (
        corpo
      )}
    </>
  );
}

export default function PaginaSegundoFator({ searchParams }: PageProps<"/liame/segundo-fator">) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md rounded-cartao border border-linha bg-cartao p-8">
        <Marca className="mb-6 text-tinta" />
        <Suspense fallback={<Carregando />}>
          <Conteudo busca={searchParams} />
        </Suspense>
        <form action={sair} className="mt-6 border-t border-linha-2 pt-4">
          <button type="submit" className="text-sm text-apagado underline hover:text-perigo">
            Sair
          </button>
        </form>
      </div>
    </main>
  );
}
