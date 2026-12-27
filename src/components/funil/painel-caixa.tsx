"use client";

import { useState } from "react";
import { desativarCaixa, excluirPessoa, moverCaixa, tirarDaCaixa } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { Selo } from "@/components/ui";
import { abaixoDe, iniciais, ROTULO_PESSOA, TOM_PESSOA } from "@/lib/funil";
import type { AreaFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, campo, cartao, chip, dica, rotuloCampo, useAcao } from "./comum";
import type { PedidoPessoa } from "./modal-pessoa";
import type { ContextoQuadro } from "./quadro";

/** Painel da caixa escolhida (etapa 4): lugar no organograma e pessoas lotadas nela. */
export function PainelCaixa({ ctx, caixa, aoEditar, aoNovaAbaixo, aoPessoa, aoDesativada }: {
  ctx: ContextoQuadro;
  caixa: AreaFunil | null;
  aoEditar: (a: AreaFunil) => void;
  aoNovaAbaixo: (a: AreaFunil) => void;
  aoPessoa: (p: PedidoPessoa) => void;
  aoDesativada: () => void;
}) {
  const { dados, ativas, rotulo, unidadeId } = ctx;
  const { executar, pendente } = useAcao();
  const [desativando, setDesativando] = useState(false);
  const [substituta, setSubstituta] = useState("");

  if (!caixa) {
    return (
      <section className={`${cartao} flex flex-col gap-2 p-[18px]`}>
        <p className="text-[17px] font-bold">Monte o organograma</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-tinta-2">
          <li>
            Crie as caixas com <b>+ Nova caixa</b> ou <b>+ Caixa abaixo</b>.
          </li>
          <li>Arraste cada caixa para o lugar certo.</li>
          <li>Clique numa caixa para ver e cadastrar as pessoas dela.</li>
        </ol>
      </section>
    );
  }

  const topo = caixa.e_diretoria || caixa.e_diretoria_executiva;
  const fora = abaixoDe(caixa.id, ativas);
  // Caixa de unidade pode ficar abaixo de uma caixa do Corporativo (regra do banco); a do Corporativo, só do Corporativo.
  const corporativas = unidadeId ? dados.areas.filter((a) => a.unidade_id === null && a.ativa) : [];
  const opcoesPai = [...ativas.filter((a) => !fora.has(a.id)), ...corporativas];
  const onde = topo
    ? caixa.e_diretoria_executiva
      ? "Topo do Corporativo"
      : `Topo de ${ctx.siglaQuadro}`
    : caixa.ligada_a_id
      ? `Fica abaixo de ${rotulo(caixa.ligada_a_id)}`
      : "Solta: ainda sem lugar no organograma";
  // Só temas ativos pedem substituta (I1 da auditoria do PR #12): tema desativado não trava a caixa.
  const ativos = new Set(dados.temas.map((t) => t.id));
  const recebeTemas = dados.destinos.some((d) => d.area_id === caixa.id && ativos.has(d.especialidade_id));
  const gente = dados.pessoas.filter((p) => p.area_id === caixa.id && p.situacao !== "desligada");
  const cargo = (id: string | null) => dados.cargos.find((c) => c.id === id)?.nome ?? "Sem cargo";

  const mover = (alvo: string | null) => {
    const anterior = caixa.ligada_a_id;
    executar(
      async () => {
        const r = await moverCaixa({ entidade_id: dados.entidade.id, id: caixa.id, ligada_a_id: alvo });
        return r.ok ? { ...r, mensagem: alvo ? `${caixa.sigla} agora fica abaixo de ${rotulo(alvo)}.` : `${caixa.sigla} foi para as caixas soltas.` } : r;
      },
      { desfazer: () => moverCaixa({ entidade_id: dados.entidade.id, id: caixa.id, ligada_a_id: anterior }) },
    );
  };

  return (
    <section className={`${cartao} flex flex-col gap-3.5 p-[18px]`} data-testid="painel-caixa">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={`${chip} bg-lateral font-mono text-white`}>{caixa.sigla}</span>
          <p className="mt-1 text-[17px] font-bold leading-snug">{caixa.nome}</p>
          <p className="text-[13px] text-apagado">{onde}</p>
        </div>
        <button type="button" className={botaoMini} onClick={() => aoEditar(caixa)}>
          Editar
        </button>
      </div>

      {!topo && (
        <label className={rotuloCampo}>
          Fica abaixo de
          <select value={caixa.ligada_a_id ?? ""} disabled={pendente} onChange={(e) => mover(e.target.value || null)} className={campo}>
            <option value="">Sem lugar ainda (caixas soltas)</option>
            {opcoesPai.map((a) => (
              <option key={a.id} value={a.id}>
                {rotulo(a.id)}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={botaoMini} onClick={() => aoNovaAbaixo(caixa)}>
          + Caixa abaixo
        </button>
        {!topo && !desativando && (
          <button type="button" className={botaoMiniPerigo} onClick={() => setDesativando(true)}>
            Desativar caixa
          </button>
        )}
      </div>
      {desativando && (
        <div role="group" aria-label="Desativar caixa" className="flex flex-col gap-2 rounded-xl border border-perigo/30 bg-perigo-suave p-3 text-sm">
          <p>
            Desativar <b>{caixa.sigla}</b>? Ela sai do organograma e da escolha de destino. Dá para reativar depois.
          </p>
          {recebeTemas && (
            <label className={rotuloCampo}>
              Ela recebe temas. Quem passa a receber?
              <select value={substituta} onChange={(e) => setSubstituta(e.target.value)} className={campo}>
                <option value="">Escolha a caixa</option>
                {ativas
                  .filter((a) => a.id !== caixa.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {rotulo(a.id)}
                      {a.id === caixa.ligada_a_id ? " (a de cima)" : ""}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={botaoMini} onClick={() => setDesativando(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className={botaoMiniPerigo}
              disabled={pendente || (recebeTemas && !substituta)}
              onClick={() =>
                executar(() => desativarCaixa({ id: caixa.id, substituta: substituta || null }), {
                  aoConcluir: () => {
                    setDesativando(false);
                    aoDesativada();
                  },
                })
              }
            >
              Desativar
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-linha-2 pt-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Pessoas · {gente.length}</p>
          <button type="button" className={botaoMini} onClick={() => aoPessoa({ caixa, pessoa: null })}>
            + Pessoa
          </button>
        </div>
        {gente.map((p) => (
          <div key={p.id} className="flex gap-2.5 rounded-xl border border-linha-2 p-2.5" data-pessoa={p.nome}>
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-marca-suave text-xs font-bold text-marca-escura">{iniciais(p.nome)}</span>
            <span className="min-w-0 flex-1 text-sm">
              <span className="flex flex-wrap items-center gap-1.5">
                <b>{p.nome}</b>
                <Selo tom={TOM_PESSOA[p.situacao]}>{ROTULO_PESSOA[p.situacao]}</Selo>
                {p.administrador && <Selo tom="marca">Administrador</Selo>}
              </span>
              <span className="block text-[13px] text-tinta-2">{cargo(p.cargo_id)}</span>
              <span className="block truncate text-xs text-apagado">
                {p.email ?? "sem e-mail"} · CPF {p.cpf_mascarado ?? "não informado"}
              </span>
              <span className="mt-1.5 flex flex-wrap gap-1.5">
                <button type="button" className={botaoMini} onClick={() => aoPessoa({ caixa, pessoa: p })} aria-label={`Editar ${p.nome}`}>
                  Editar
                </button>
                {p.situacao !== "ativa" && (
                  <button type="button" className={botaoMini} disabled={pendente} onClick={() => executar(() => tirarDaCaixa({ entidade_id: dados.entidade.id, id: p.id }))} aria-label={`Tirar ${p.nome} da caixa`}>
                    Tirar da caixa
                  </button>
                )}
                {(p.situacao === "rascunho" || p.situacao === "a_convidar" || p.situacao === "convidada") && (
                  <button type="button" className={botaoMiniPerigo} disabled={pendente} onClick={() => executar(() => excluirPessoa({ id: p.id }))} aria-label={`Excluir o cadastro de ${p.nome}`}>
                    Excluir
                  </button>
                )}
              </span>
            </span>
          </div>
        ))}
        {(dados.contasTeste ?? [])
          .filter((t) => t.area_id === caixa.id)
          .map((t) => (
            <div key={t.user_id} className="flex items-center gap-2.5 rounded-xl border border-dashed border-linha p-2.5" data-conta-teste={t.nome}>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-linha-2 text-xs font-bold text-tinta-2">{iniciais(t.nome)}</span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-sm">
                <b className="truncate">{t.nome}</b>
                <Selo tom="neutro">teste</Selo>
              </span>
            </div>
          ))}
        {(dados.contasTeste ?? []).some((t) => t.area_id === caixa.id) && (
          <p className={dica}>Conta de teste: entra pelo &ldquo;Entrar como…&rdquo;. Não é pessoa da implantação.</p>
        )}
        {!gente.length && !(dados.contasTeste ?? []).some((t) => t.area_id === caixa.id) && <p className={dica}>Ninguém nesta caixa ainda.</p>}
      </div>
    </section>
  );
}
