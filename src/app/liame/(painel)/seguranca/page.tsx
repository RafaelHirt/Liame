import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmarAcao } from "@/components/confirmar-acao";
import { Cabecalho, Carregando, Cartao, Selo } from "@/components/ui";
import { AVISO_REGISTRO_MFA_PENDENTE, sincronizarRegistroMfa } from "@/lib/registro-mfa";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { CadastroFator } from "../../segundo-fator/formularios";
import { removerFator } from "./actions";

export const metadata: Metadata = { title: "Meu segundo fator · Ambiente Liame" };

async function Conteudo() {
  const s = await obterSessaoLiame();
  const verificados = s.fatores.filter((f) => f.verificado);
  // Recupera registro de troca de fator que tenha falhado antes (idempotente; lê o próprio Auth).
  const registrado = await sincronizarRegistroMfa(await criarClienteServidor());
  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Meu segundo fator"
        descricao="Um autenticador basta para entrar. Se quiser, cadastre um de reserva (outro aparelho ou um gerenciador de senhas) para não perder o acesso se o celular sumir."
      />
      {!registrado && (
        <p role="alert" className="mb-4 rounded-lg bg-alerta-suave px-4 py-3 text-sm text-alerta" data-testid="registro-mfa-pendente">
          {AVISO_REGISTRO_MFA_PENDENTE}
        </p>
      )}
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
                {verificados.length > 1 && (
                  <ConfirmarAcao
                    rotulo="Remover"
                    titulo="Remover autenticador"
                    alvo={<>Sua conta · {f.nome}</>}
                    acao={removerFator}
                    ocultos={{ fator_id: f.id }}
                    justificativa={false}
                    consequencias={[
                      "O código deste autenticador deixa de valer.",
                      "Você continua entrando com o autenticador restante; outro de reserva pode ser cadastrado quando quiser.",
                      "A remoção fica no registro administrativo.",
                    ]}
                  />
                )}
              </span>
            </li>
          ))}
        </ul>
        {verificados.length === 1 && (
          <p className="mt-3 text-xs text-apagado" data-testid="remover-so-com-reserva">
            Para remover este autenticador, cadastre primeiro um de reserva.
          </p>
        )}
        <p className="mt-4 text-xs text-apagado">
          Perdeu o autenticador (ou todos)? A recuperação não é feita pela tela: segue o procedimento de identidade do README (painel do Supabase, confirmação por canal combinado).
        </p>
      </Cartao>
      {verificados.length === 1 && (
        <div className="mt-6">
          <Cartao titulo="Autenticador de reserva (opcional)">
            <CadastroFator nomeSugerido="Reserva" />
          </Cartao>
        </div>
      )}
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
