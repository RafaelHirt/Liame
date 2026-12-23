import type { Metadata } from "next";
import { Suspense } from "react";
import { ListaContas } from "@/components/troca/lista-contas";
import { Cabecalho, Carregando, Vazio } from "@/components/ui";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { ContaDeTeste } from "@/lib/troca";

export const metadata: Metadata = { title: "Entrar como… · Ambiente Liame" };

async function Conteudo() {
  await obterSessaoLiame();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("troca_contas");
  const contas = data as ContaDeTeste[] | null;
  return (
    <>
      <Cabecalho
        titulo="Entrar como…"
        descricao="Homologação: use uma conta de teste para percorrer os fluxos. Um clique entra; o teste dura 8 horas. Para voltar à equipe, use “Voltar para mim” e confirme o segundo fator de novo."
      />
      {contas === null ? <Vazio>A troca de usuário não está ligada neste ambiente.</Vazio> : <ListaContas contas={contas} />}
    </>
  );
}

export default function PaginaEntrarComo() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
