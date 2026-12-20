import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmarAcao } from "@/components/confirmar-acao";
import { Cabecalho, Carregando, Cartao, Selo } from "@/components/ui";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { removerFator } from "./actions";

export const metadata: Metadata = { title: "Meu segundo fator · Ambiente Liame" };

async function Conteudo() {
  const s = await obterSessaoLiame();
  const verificados = s.fatores.filter((f) => f.verificado);
  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Meu segundo fator"
        descricao="A conta da equipe precisa de dois autenticadores: o principal e o de contingência. Perdeu um? Entre com o outro, remova o perdido e cadastre um novo."
      />
      <Cartao titulo="Autenticadores cadastrados">
        <ul className="-my-2 divide-y divide-linha-2" data-testid="fatores">
          {verificados.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                <span className="font-medium">{f.nome}</span>{" "}
                <span className="text-xs text-apagado">desde {new Date(f.criadoEm).toLocaleDateString("pt-BR")}</span>
              </span>
              <span className="flex items-center gap-2">
                <Selo tom="marca">Ativo</Selo>
                <ConfirmarAcao
                  rotulo="Remover"
                  titulo="Remover autenticador"
                  alvo={<>Sua conta · {f.nome}</>}
                  acao={removerFator}
                  ocultos={{ fator_id: f.id }}
                  justificativa={false}
                  consequencias={[
                    "O código deste autenticador deixa de valer.",
                    "Em seguida o Liame pede o cadastro de um novo autenticador para continuar.",
                    "A remoção fica no registro administrativo.",
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-apagado">
          Perdeu os dois? A recuperação não é feita pela tela: segue o procedimento de identidade do README (painel do Supabase, confirmação por canal combinado).
        </p>
      </Cartao>
    </>
  );
}

export default function PaginaSeguranca() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
