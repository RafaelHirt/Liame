"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { CampoSenha } from "@/components/campo-senha";
import { estiloBotao, estiloCampo } from "@/components/ui";
import { aceitarConvite, consultarConvite, encerrarSessaoAnterior, type InfoConvite } from "./actions";

type Estado =
  | { fase: "lendo" }
  | { fase: "sem_link" }
  | { fase: "falha_saida" }
  | { fase: "info"; info: InfoConvite; saiu?: boolean }
  | { fase: "feito"; aguarda: boolean; perfis: number; ativa: boolean };

export function FormConvite() {
  const [token, setToken] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>({ fase: "lendo" });
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  // O link vem depois do "#": o navegador não o envia ao servidor. Lido e tirado da barra.
  // C16: colar outro link na mesma aba muda só o "#" e não recarrega a página; por isso o convite
  // é relido a cada mudança do "#", e um convite válido desconecta a conta aberta neste navegador.
  // B2 da auditoria do PR #23: as leituras correm em fila (uma saída nunca corre junto com outra
  // leitura), e só a leitura ainda vigente chega a PEDIR a saída: uma leitura substituída antes
  // disso não desconecta ninguém. Limite assumido (I1 da 2ª auditoria): saída já pedida por um
  // convite válido se completa, mesmo que outro link chegue no meio; a tela seguinte de convite
  // (válido ou inválido) avisa que a conta foi desconectada. A tela de falha de saída não repete o
  // aviso: ela já manda sair pelo menu e abrir o link de novo (nada de etapa ou confirmação a mais).
  useEffect(() => {
    let geracao = 0;
    let ativo = true;
    let fila: Promise<void> = Promise.resolve();
    let desconectou = false; // alguma saída desta página se completou
    const vigente = (g: number) => ativo && g === geracao;
    const ler = () => {
      const t = window.location.hash.slice(1);
      if (!t && geracao > 0) return; // o replaceState abaixo não dispara hashchange; nada a reler
      const g = ++geracao;
      if (t) window.history.replaceState(null, "", window.location.pathname);
      setErro(null);
      setEstado({ fase: "lendo" });
      fila = fila.then(async () => {
        if (!vigente(g)) return;
        if (!t) return setEstado({ fase: "sem_link" });
        const info: InfoConvite = await consultarConvite(t).catch(() => ({ valido: false }) as const);
        if (!vigente(g)) return; // conferido ANTES de desconectar
        if (!info.valido) return setEstado({ fase: "info", info, saiu: desconectou });
        const saida = await encerrarSessaoAnterior(t).catch(() => "falhou" as const);
        if (saida === "encerrada") desconectou = true;
        if (!vigente(g)) return; // a leitura seguinte, já na fila, mostra o resultado dela
        if (saida === "convite_invalido") return setEstado({ fase: "info", info: { valido: false }, saiu: desconectou });
        if (saida === "falhou") return setEstado({ fase: "falha_saida" });
        setToken(t);
        setEstado({ fase: "info", info, saiu: desconectou });
      });
    };
    ler();
    window.addEventListener("hashchange", ler);
    return () => {
      ativo = false;
      window.removeEventListener("hashchange", ler);
    };
  }, []);

  if (estado.fase === "lendo") return <p className="text-apagado">Conferindo o convite…</p>;
  if (estado.fase === "falha_saida") {
    // I1 da auditoria do PR #23: sem conseguir desconectar a conta aberta, o formulário não aparece.
    return (
      <div role="alert" className="space-y-3" data-testid="convite-falha-saida">
        <p className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta">
          Não foi possível desconectar a conta que está aberta neste navegador. Saia dela pelo menu do Liame e abra o link do convite de novo.
        </p>
        <Link href="/login" className="text-sm text-marca hover:underline">
          Ir para a entrada
        </Link>
      </div>
    );
  }
  if (estado.fase === "sem_link" || (estado.fase === "info" && !estado.info.valido)) {
    return (
      <div role="alert" className="space-y-3" data-testid="convite-invalido">
        <p className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta">
          {estado.fase === "sem_link"
            ? "Abra esta página pelo link completo do convite."
            : "Este link de convite não vale mais (vencido, já usado ou cancelado). Peça um novo a quem fez o convite."}
        </p>
        {estado.fase === "info" && estado.saiu && (
          <p className="text-xs text-apagado" data-testid="convite-saiu">
            A conta que estava aberta neste navegador foi desconectada por um convite aberto antes deste.
          </p>
        )}
        <Link href="/login" className="text-sm text-marca hover:underline">
          Já tenho conta: entrar
        </Link>
      </div>
    );
  }
  if (estado.fase === "feito") {
    return (
      <div role="status" className="space-y-4" data-testid="convite-aceito">
        <p className="rounded-lg bg-marca-suave px-3 py-2 text-sm text-marca-escura">
          {/* S1 (auditoria do PR #11): em implantação, a conta existe mas o trabalho só começa na ativação. */}
          {!estado.ativa
            ? "Sua conta foi criada com sucesso. Você poderá acessar os processos assim que a implantação da entidade for concluída."
            : estado.perfis > 0
              ? "Pronto! Seu acesso está liberado."
              : "Conta criada."}
          {estado.aguarda && " O acesso de administração da entidade fica liberado depois da confirmação da equipe Liame."}
        </p>
        {estado.perfis > 0 && estado.ativa && (
          <Link href="/" className={estiloBotao}>
            Entrar no Liame
          </Link>
        )}
      </div>
    );
  }

  const info = estado.info as Extract<InfoConvite, { valido: true }>;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const dados = new FormData(e.currentTarget);
        setErro(null);
        iniciar(async () => {
          const r = await aceitarConvite({
            token: token ?? "",
            email: String(dados.get("email") ?? ""),
            senha: String(dados.get("senha") ?? ""),
            repetir: String(dados.get("repetir") ?? ""),
          });
          if (!r.ok) setErro(r.mensagem);
          else setEstado({ fase: "feito", aguarda: r.aguardaConfirmacao, perfis: r.perfis, ativa: r.entidadeAtiva });
        });
      }}
    >
      <div className="rounded-lg border border-linha bg-papel px-3 py-2 text-sm" data-testid="convite-de">
        Convite de <b>{info.entidade}</b> para <span className="font-mono">{info.email}</span>
      </div>
      {estado.saiu && (
        <p role="status" className="text-xs text-apagado" data-testid="convite-saiu">
          A conta que estava aberta neste navegador foi desconectada. Entre com os dados deste convite.
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Seu e-mail</span>
        <input name="email" type="email" autoComplete="username" required className={estiloCampo} />
      </label>
      <CampoSenha
        rotulo={info.podeCriarConta ? "Crie sua senha (mínimo 8 caracteres)" : "Sua senha do Liame"}
        name="senha"
        autoComplete={info.podeCriarConta ? "new-password" : "current-password"}
        required
        minLength={8}
      />
      {info.podeCriarConta && <CampoSenha rotulo="Repita a senha" name="repetir" autoComplete="new-password" required minLength={8} />}
      {!info.podeCriarConta && <p className="text-xs text-apagado">Use a conta que você já tem no Liame com este e-mail.</p>}
      {erro && (
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
      )}
      <button type="submit" className={estiloBotao} disabled={pendente}>
        {pendente ? "Conferindo…" : "Aceitar convite"}
      </button>
      <p className="text-xs text-apagado">Ninguém da entidade ou do Liame vê nem define a sua senha.</p>
    </form>
  );
}
