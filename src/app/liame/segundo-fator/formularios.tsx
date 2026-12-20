"use client";

import { useActionState } from "react";
import { estiloBotao, estiloCampo } from "@/components/ui";
import type { FatorTotp } from "@/lib/sessao-liame";
import { confirmarCadastro, type EstadoCadastro, iniciarCadastro, verificarCodigo } from "./actions";

function Mensagem({ texto }: { texto?: string }) {
  if (!texto) return null;
  return (
    <p role="alert" className="text-sm text-perigo">
      {texto}
    </p>
  );
}

function CampoCodigo() {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">Código de 6 números</span>
      <input
        name="codigo"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        required
        autoFocus
        className={`${estiloCampo} font-mono text-lg tracking-[0.4em]`}
      />
    </label>
  );
}

/** Cadastro de um fator TOTP: nome → QR e segredo no aplicativo → código de confirmação. */
export function CadastroFator({ nomeSugerido }: { nomeSugerido: string }) {
  const [estado, iniciar, iniciando] = useActionState(iniciarCadastro, { etapa: "nome" } as EstadoCadastro);
  const [confirmacao, confirmar, confirmando] = useActionState(confirmarCadastro, null);
  const atual = estado;

  if (atual.etapa === "nome") {
    return (
      <form action={iniciar} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Nome do fator</span>
          <input name="nome" defaultValue={nomeSugerido} maxLength={40} required className={estiloCampo} />
          <span className="mt-1 block text-xs text-apagado">Para reconhecer o aparelho depois (ex.: Celular, Gerenciador de senhas).</span>
        </label>
        <Mensagem texto={atual.mensagem} />
        <button type="submit" className={estiloBotao} disabled={iniciando}>
          {iniciando ? "Gerando…" : "Gerar QR code"}
        </button>
      </form>
    );
  }

  return (
    <form action={confirmar} className="space-y-4">
      <input type="hidden" name="fatorId" value={atual.fatorId} />
      <input type="hidden" name="nome" value={atual.nome} />
      <ol className="list-decimal space-y-1 pl-5 text-sm text-tinta-2">
        <li>Abra o aplicativo autenticador (Google ou Microsoft Authenticator).</li>
        <li>Leia o QR code ou digite a chave abaixo.</li>
        <li>Digite o código de 6 números que aparecer.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-5">
        {/* QR gerado pelo Supabase Auth (data URL em SVG); nunca sai da tela nem vai para log. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={atual.qr} alt="QR code do segundo fator" width={168} height={168} className="rounded-lg border border-linha bg-white p-2" />
        <div className="min-w-0">
          <p className="text-xs text-apagado">Chave para digitar</p>
          <code data-testid="segredo-totp" className="block break-all rounded-md bg-papel px-2 py-1 font-mono text-sm">
            {atual.segredo}
          </code>
        </div>
      </div>
      <CampoCodigo />
      <Mensagem texto={confirmacao?.mensagem} />
      <button type="submit" className={estiloBotao} disabled={confirmando}>
        {confirmando ? "Conferindo…" : "Confirmar fator"}
      </button>
    </form>
  );
}

/** Entrada com o segundo fator, escolhendo qual dos fatores cadastrados usar. */
export function VerificacaoFator({ fatores }: { fatores: FatorTotp[] }) {
  const [estado, verificar, pendente] = useActionState(verificarCodigo, null);
  return (
    <form action={verificar} className="space-y-4">
      {fatores.length > 1 ? (
        <fieldset className="space-y-1">
          <legend className="mb-1 text-sm font-medium">Fator</legend>
          {fatores.map((f, i) => (
            <label key={f.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="fatorId" value={f.id} defaultChecked={i === 0} /> {f.nome}
            </label>
          ))}
        </fieldset>
      ) : (
        <input type="hidden" name="fatorId" value={fatores[0]?.id ?? ""} />
      )}
      <CampoCodigo />
      <Mensagem texto={estado?.mensagem} />
      <button type="submit" className={estiloBotao} disabled={pendente}>
        {pendente ? "Conferindo…" : "Entrar no Ambiente Liame"}
      </button>
    </form>
  );
}
