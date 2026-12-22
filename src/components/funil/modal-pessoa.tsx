"use client";

import { useState } from "react";
import { criarCargo, salvarPessoa } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { faltasPessoa, formatarCpf } from "@/lib/funil";
import type { AreaFunil, CargoFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoPrimario, botaoSecundario, campo, dica, Erro, Janela, rotuloCampo, useAcao } from "./comum";

export type PedidoPessoa = { caixa: AreaFunil | null; pessoa: PessoaFunil | null };

function Conteudo({ pedido, entidadeId, cargos, unidades, areas, rotulo, aoFechar }: {
  pedido: PedidoPessoa;
  entidadeId: string;
  cargos: CargoFunil[];
  unidades: UnidadeFunil[];
  areas: AreaFunil[];
  rotulo: (id: string) => string;
  aoFechar: () => void;
}) {
  const p = pedido.pessoa;
  // Aberta numa caixa do organograma, a caixa é aquela; aberta da lista (etapa 7), escolhe-se aqui.
  const [areaEscolhida, setAreaEscolhida] = useState(pedido.caixa?.id ?? p?.area_id ?? "");
  const caixa = pedido.caixa ?? areas.find((a) => a.id === areaEscolhida) ?? null;
  const unidadeDaCaixa = caixa?.unidade_id ?? null;
  const travada = p?.situacao === "ativa" || p?.situacao === "desligada";
  const [nome, setNome] = useState(p?.nome ?? "");
  const [email, setEmail] = useState(p?.email ?? "");
  const [cpf, setCpf] = useState("");
  const [cargo, setCargo] = useState(p?.cargo_id ?? "");
  const [administrador, setAdministrador] = useState(p?.administrador ?? false);
  const [novoCargo, setNovoCargo] = useState<string | null>(null);
  const [escopoNovo, setEscopoNovo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const { executar, pendente } = useAcao();
  const opcoes = cargos.filter(
    (c) => (c.ativo && ((c.unidade_id === null && (!c.corporativo || unidadeDaCaixa === null)) || c.unidade_id === unidadeDaCaixa)) || c.id === p?.cargo_id,
  );
  const siglaUnidade = unidades.find((u) => u.id === unidadeDaCaixa)?.sigla;
  const faltas = faltasPessoa({ email, cpf, temCpf: Boolean(p?.cpf_mascarado), cargo, area: caixa?.id ?? null, administrador });

  return (
    <form
      className="flex flex-col gap-3.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setErro(null);
        if (nome.trim().length < 2) return setErro("Informe o nome completo.");
        const ok = await executar(() =>
          salvarPessoa({ entidade_id: entidadeId, id: p?.id ?? null, nome, email, cpf, cargo_id: cargo || null, area_id: caixa?.id ?? null, administrador }),
        );
        if (ok) aoFechar();
      }}
    >
      <label className={rotuloCampo}>
        Nome completo
        <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoComplete="off" className={campo} />
      </label>
      <div className="flex flex-wrap gap-2.5">
        <label className={`${rotuloCampo} flex-[3_1_220px]`}>
          E-mail (é o login)
          <input
            type="email"
            value={email}
            disabled={travada}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            placeholder="nome@entidade.liame.test"
            autoComplete="off"
            className={campo}
          />
        </label>
        <label className={`${rotuloCampo} flex-[2_1_160px]`}>
          CPF
          <input
            value={cpf}
            disabled={travada}
            onChange={(e) => setCpf(formatarCpf(e.target.value))}
            inputMode="numeric"
            placeholder={p?.cpf_mascarado ?? "000.000.000-00"}
            autoComplete="off"
            className={campo}
          />
        </label>
      </div>
      {p?.cpf_mascarado && !travada && <p className={`${dica} -mt-2`}>CPF guardado ({p.cpf_mascarado}). Deixe em branco para manter.</p>}
      {!pedido.caixa && (
        <label className={rotuloCampo}>
          Caixa
          <select value={areaEscolhida} disabled={travada} onChange={(e) => setAreaEscolhida(e.target.value)} className={campo}>
            <option value="">Sem caixa (só administração)</option>
            {areas
              .filter((a) => a.ativa || a.id === p?.area_id)
              .map((a) => ({ id: a.id, r: rotulo(a.id) }))
              .sort((x, y) => x.r.localeCompare(y.r, "pt-BR"))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.r}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className={rotuloCampo}>
        Cargo
        <select value={cargo} onChange={(e) => setCargo(e.target.value)} className={campo}>
          <option value="">Escolha o cargo</option>
          {opcoes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
              {c.unidade_id ? ` (só ${siglaUnidade ?? "unidade"})` : c.corporativo ? " (só Corporativo)" : ""}
              {c.ativo ? "" : " (desativado)"}
            </option>
          ))}
        </select>
      </label>
      {novoCargo === null ? (
        <div>
          <button type="button" className={botaoMini} onClick={() => setNovoCargo("")}>
            + Criar cargo que não está na lista
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-xl border border-dashed border-linha bg-papel p-3">
          <div className="flex flex-wrap gap-2.5">
            <label className={`${rotuloCampo} flex-[2_1_200px]`}>
              Nome do cargo novo
              <input value={novoCargo} onChange={(e) => setNovoCargo(e.target.value)} maxLength={80} placeholder="Ex.: Supervisor(a) de hotelaria" autoComplete="off" className={campo} />
            </label>
            <label className={`${rotuloCampo} flex-[1_1_140px]`}>
              Vale para
              <select value={escopoNovo} onChange={(e) => setEscopoNovo(e.target.value)} className={campo}>
                <option value="">Toda a entidade</option>
                {/* I2 da auditoria do PR #12: só aqui = a unidade da caixa, ou o Corporativo. */}
                <option value="aqui">Só {unidadeDaCaixa ? siglaUnidade : "Corporativo"}</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={botaoMini} onClick={() => setNovoCargo(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className={botaoMini}
              disabled={pendente || novoCargo.trim().length < 2}
              onClick={() =>
                executar(
                  () =>
                    criarCargo({
                      entidade_id: entidadeId,
                      nome: novoCargo,
                      todos: escopoNovo === "",
                      corporativo: escopoNovo === "aqui" && !unidadeDaCaixa,
                      unidades: escopoNovo === "aqui" && unidadeDaCaixa ? [unidadeDaCaixa] : [],
                    }),
                  {
                    aoConcluir: (r) => {
                      if (r.id) setCargo(r.id);
                      setNovoCargo(null);
                    },
                  },
                )
              }
            >
              Criar e usar
            </button>
          </div>
        </div>
      )}
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={administrador} disabled={travada} onChange={(e) => setAdministrador(e.target.checked)} className="mt-0.5 size-5" />
        <span>
          <b>Administrador da entidade</b>
          <span className="block text-[13px] text-apagado">
            Além da caixa, cuida dos cadastros da entidade. O acesso de administração só vale depois da confirmação da equipe Liame.
          </span>
        </span>
      </label>
      {travada && <p className={dica}>Esta pessoa já entrou no Liame: e-mail, CPF e administração mudam pela administração da entidade.</p>}
      <Erro texto={erro} />
      <p className="rounded-xl bg-info-suave px-3 py-2.5 text-[13px] leading-relaxed text-info">
        {faltas.length && !travada ? (
          <>
            Falta {faltas.join(", ")}: pode salvar assim, como <b>incompleto</b>, e completar depois. Incompletos ficam fora dos convites.
          </>
        ) : (
          <>
            A pessoa fica <b>&quot;A convidar&quot;</b>. Nada é enviado agora: o link de convite só é gerado na etapa <b>Liberar acesso</b>, quando você confirmar.
          </>
        )}{" "}
        O CPF fica guardado cifrado, com máscara; só a administração da entidade vê o número completo.
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" className={botaoSecundario} onClick={aoFechar}>
          Cancelar
        </button>
        <button type="submit" className={botaoPrimario} disabled={pendente}>
          {pendente ? "Salvando…" : "Salvar pessoa"}
        </button>
      </div>
    </form>
  );
}

/** Cadastro da pessoa na caixa (nome, e-mail, CPF, cargo e administração). Grava na hora. */
export function ModalPessoa(props: {
  pedido: PedidoPessoa | null;
  entidadeId: string;
  cargos: CargoFunil[];
  unidades: UnidadeFunil[];
  areas: AreaFunil[];
  rotulo: (id: string) => string;
  aoFechar: () => void;
}) {
  const { pedido } = props;
  return (
    <Janela
      aberta={Boolean(pedido)}
      aoFechar={props.aoFechar}
      titulo={pedido?.pessoa ? `Editar ${pedido.pessoa.nome}` : "Adicionar pessoa"}
      subtitulo={
        pedido?.caixa ? (
          <>
            Na caixa <b className="text-tinta">{props.rotulo(pedido.caixa.id)}</b>
          </>
        ) : (
          "Escolha a caixa abaixo"
        )
      }
    >
      {pedido && <Conteudo key={pedido.pessoa?.id ?? `nova-${pedido.caixa?.id ?? ""}`} {...props} pedido={pedido} />}
    </Janela>
  );
}
