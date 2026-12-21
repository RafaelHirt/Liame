"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { confirmarAdministrador, emitirConvites, revogarConvite, type LinkGerado } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { mudarSituacao } from "@/app/liame/(painel)/actions";
import { ConfirmarAcao } from "@/components/confirmar-acao";
import { Selo } from "@/components/ui";
import { andamentoAdministrador, ROTULO_PESSOA, TOM_PESSOA } from "@/lib/funil";
import type { DadosImplantacao, PessoaFunil } from "@/lib/implantacao";
import { progressoPainel } from "@/lib/painel-implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, BotaoCopiar, campo, cartao, dica, Erro, rotuloCampo, useAcao } from "./comum";
import { ModalPessoa, type PedidoPessoa } from "./modal-pessoa";

/** Pessoas por lote de convites (o mesmo limite da ação do servidor). */
const LOTE = 500;

const data = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Etapa 7 · Liberar acesso: resumo, conferências (avisos não travam), convites e ativação. */
export function EtapaLiberar({ dados, administradores }: { dados: DadosImplantacao; administradores: ReactNode }) {
  const { entidade, pessoas, painel, resumo, convites, areas, unidades } = dados;
  const { executar, pendente } = useAcao();
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(pessoas.filter((p) => p.situacao === "a_convidar").map((p) => p.id)));
  const [confirmando, setConfirmando] = useState(false);
  // Uma chave por lote de até LOTE pessoas (S2): repetir não duplica nenhum lote.
  const [chaves, setChaves] = useState<string[] | null>(null);
  const parciais = useRef(new Map<string, LinkGerado>());
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [links, setLinks] = useState<LinkGerado[] | null>(null);
  const [repetido, setRepetido] = useState(false);
  const [pedidoPessoa, setPedidoPessoa] = useState<PedidoPessoa | null>(null);

  const emImplantacao = entidade.situacao === "implantacao";
  const progresso = progressoPainel(painel);
  const siglaUnidade = new Map(unidades.map((u) => [u.id, u.sigla]));
  const areaPorId = new Map(areas.map((a) => [a.id, a]));
  const rotulo = (id: string) => {
    const a = areaPorId.get(id);
    return a ? `${a.unidade_id ? (siglaUnidade.get(a.unidade_id) ?? "?") : "CORP"} · ${a.nome}` : "—";
  };
  const cargo = (id: string | null) => dados.cargos.find((c) => c.id === id)?.nome ?? "—";
  const visiveis = pessoas.filter((p) => p.situacao !== "desligada");
  // Quem pode receber convite: a convidar, já convidada (gera de novo) e administradora com
  // lotação cujo pedido de administração venceu ou caiu (I5: renova só a administração).
  const podeConvidar = (p: PessoaFunil) =>
    p.situacao === "a_convidar" ||
    p.situacao === "convidada" ||
    (p.situacao === "ativa" && p.administrador && andamentoAdministrador(convites[p.id] ?? null).renovar);
  const selecionaveis = visiveis.filter(podeConvidar);
  const escolhidos = selecionaveis.filter((p) => marcados.has(p.id));
  const contar = (s: PessoaFunil["situacao"]) => visiveis.filter((p) => p.situacao === s).length;

  const alternar = (id: string) => {
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    setConfirmando(false);
    setChaves(null);
  };

  const indicadores: { rotulo: string; valor: number; etapa: number; alerta?: boolean }[] = resumo
    ? [
        { rotulo: "Unidades", valor: resumo.unidades, etapa: 2 },
        { rotulo: "Caixas", valor: resumo.caixas, etapa: 4 },
        { rotulo: "Cargos", valor: resumo.cargos, etapa: 3 },
        { rotulo: "Pessoas", valor: resumo.pessoas, etapa: 4 },
        { rotulo: "Prontas para convite", valor: resumo.prontas, etapa: 7 },
        { rotulo: "Incompletas", valor: resumo.incompletas, etapa: 4, alerta: resumo.incompletas > 0 },
        { rotulo: "Convidadas", valor: resumo.convidadas, etapa: 7 },
        { rotulo: "Ativas", valor: resumo.ativas, etapa: 7 },
        { rotulo: "Caixas sem ninguém", valor: resumo.caixas_sem_ninguem, etapa: 4, alerta: resumo.caixas_sem_ninguem > 0 },
        { rotulo: "Temas com caixa", valor: resumo.temas_configurados, etapa: 5 },
      ]
    : [];

  const gerar = async () => {
    setErro(null);
    if (!chaves) return;
    if (justificativa.trim().length < 10) return setErro("Escreva uma justificativa de 10 a 500 caracteres (vai para o registro administrativo).");
    // Mais de LOTE pessoas: divide sozinho em lotes (S2). Os links de cada lote ficam guardados na
    // tela; se um lote falhar, tentar de novo repete os lotes (os já feitos não duplicam).
    let todosRepetidos = true;
    for (let i = 0; i < chaves.length; i++) {
      const parte = escolhidos.slice(i * LOTE, (i + 1) * LOTE);
      const r = await emitirConvites({ entidade_id: entidade.id, pessoas: parte.map((p) => p.id), chave: chaves[i]!, justificativa });
      if (!r.ok) {
        const feitos = parciais.current.size;
        if (feitos > 0) setLinks([...parciais.current.values()]);
        return setErro(chaves.length > 1 ? `${r.mensagem} (${feitos} de ${escolhidos.length} links já gerados; tente de novo para continuar.)` : r.mensagem);
      }
      todosRepetidos &&= r.repetido;
      for (const l of r.links) parciais.current.set(l.pessoa_id, l);
    }
    setLinks([...parciais.current.values()]);
    setRepetido(todosRepetidos && parciais.current.size === 0);
    setConfirmando(false);
    setChaves(null);
    setJustificativa("");
    setMarcados(new Set());
  };
  const [gerando, setGerando] = useState(false);
  const urlDe = (token: string) => `${typeof window === "undefined" ? "" : window.location.origin}/convite#${token}`;

  return (
    <div className="flex flex-col gap-5">
      {indicadores.length > 0 && (
        <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-5" aria-label="Resumo da implantação" data-testid="resumo-implantacao">
          {indicadores.map((i) => (
            <Link
              key={i.rotulo}
              href={`?etapa=${i.etapa}`}
              className={`${cartao} flex flex-col px-3.5 py-3 hover:border-marca ${i.alerta ? "border-alerta/40 bg-alerta-suave" : ""}`}
            >
              <span className="text-2xl font-bold tabular-nums">{i.valor}</span>
              <span className="text-xs text-apagado">{i.rotulo}</span>
            </Link>
          ))}
        </section>
      )}

      <div className="flex flex-wrap items-start gap-5">
        <section className={`${cartao} flex flex-[1_1_320px] flex-col gap-3 p-[22px]`} data-testid="painel-implantacao">
          <div>
            <p className="text-[17px] font-bold">Antes de liberar</p>
            <p className="text-[13px] text-apagado">Conferência da implantação. Avisos não travam: você decide.</p>
          </div>
          {painel.map((c) => (
            <div key={c.etapa} className="flex items-start gap-2.5 text-sm" data-etapa={c.etapa} data-ok={c.ok ? "sim" : "nao"}>
              <span aria-hidden className={`mt-0.5 font-bold ${c.ok ? "text-marca" : c.obrigatoria ? "text-perigo" : "text-alerta"}`}>
                {c.ok ? "✓" : c.obrigatoria ? "○" : "!"}
              </span>
              <span>
                <b className="font-semibold">{c.rotulo}</b>
                {!c.obrigatoria && <span className="text-apagado"> (aviso)</span>}
                {c.detalhe && <span className="block text-xs text-apagado">{c.detalhe}</span>}
              </span>
              <span className="sr-only">{c.ok ? "concluído" : "pendente"}</span>
            </div>
          ))}
          <div className="border-t border-linha-2 pt-3" data-testid="ativacao">
            {emImplantacao && progresso.faltam.length === 0 && (
              <ConfirmarAcao
                rotulo="Ativar entidade"
                titulo="Ativar a entidade"
                alvo={
                  <>
                    <span className="font-mono">{entidade.sigla}</span> · {entidade.nome}
                  </>
                }
                tom="marca"
                acao={mudarSituacao}
                ocultos={{ entidade_id: entidade.id, situacao: "ativa" }}
                consequencias={[
                  "As pessoas com perfil ativo passam a entrar e trabalhar no Liame da entidade.",
                  "Convites já gerados continuam valendo; novos convites passam a ser da administração da entidade.",
                  "A partir daqui a entidade só sai de ativa por suspensão, com justificativa.",
                ]}
                testid="ativar-entidade"
              />
            )}
            {emImplantacao && progresso.faltam.length > 0 && <p className={dica}>Para ativar falta: {progresso.faltam.join(", ").toLowerCase()}.</p>}
            {!emImplantacao && <p className={dica}>Entidade {entidade.situacao === "ativa" ? "ativa" : "suspensa"}.</p>}
          </div>
        </section>

        <section className={`${cartao} flex min-w-0 flex-[999_1_620px] flex-col gap-3 p-[22px]`} data-testid="liberar-acesso">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[17px] font-bold">Liberar acesso</p>
              <p className="text-[13px] text-apagado">
                Quem está &quot;A convidar&quot; recebe um link de convite só quando você confirmar aqui. Na homologação, nenhum e-mail é enviado: você copia o link e entrega à
                pessoa.
              </p>
            </div>
            <span className="flex flex-wrap gap-1.5">
              <Selo tom="info">A convidar · {contar("a_convidar")}</Selo>
              <Selo tom="neutro">Convite gerado · {contar("convidada")}</Selo>
              <Selo tom="marca">Ativas · {contar("ativa")}</Selo>
            </span>
          </div>

          {links && (
            <div role="status" className="flex flex-col gap-2 rounded-xl border border-marca/30 bg-marca-suave p-3.5" data-testid="links-gerados">
              {repetido ? (
                <p className="text-sm">
                  Este envio já tinha sido feito: os links aparecem só uma vez. Se alguém ficou sem o link, marque a pessoa e gere de novo (o anterior deixa de valer).
                </p>
              ) : (
                <>
                  <p className="text-sm font-semibold">
                    {links.length === 1 ? "1 link gerado." : `${links.length} links gerados.`} Copie agora: os links aparecem só desta vez e valem por 72 horas, uma vez cada.
                  </p>
                  <ul className="flex flex-col gap-2">
                    {links.map((l) => (
                      <li key={l.pessoa_id} className="flex flex-wrap items-center gap-2 text-sm" data-link-pessoa={l.nome}>
                        <span className="min-w-40 font-medium">
                          {l.nome} <span className="text-xs text-apagado">({l.email})</span>
                        </span>
                        <input readOnly value={urlDe(l.token)} aria-label={`Link de convite de ${l.nome}`} className={`${campo} min-w-56 flex-1 py-1.5 font-mono text-xs`} onFocus={(e) => e.target.select()} />
                        <BotaoCopiar texto={urlDe(l.token)} rotuloAcessivel={`Copiar o link de ${l.nome}`} />
                      </li>
                    ))}
                  </ul>
                  {links.length > 1 && (
                    <div>
                      <BotaoCopiar texto={links.map((l) => `${l.nome}: ${urlDe(l.token)}`).join("\n")} rotulo="Copiar todos" />
                    </div>
                  )}
                </>
              )}
              <button type="button" className={`${botaoMini} self-start`} onClick={() => setLinks(null)}>
                Fechar
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-linha text-xs font-semibold text-apagado">
                  <th className="w-8 py-2 pr-2">
                    <input
                      type="checkbox"
                      aria-label="Marcar todos que podem receber convite"
                      checked={selecionaveis.length > 0 && escolhidos.length === selecionaveis.length}
                      onChange={(e) => {
                        setMarcados(new Set(e.target.checked ? selecionaveis.map((p) => p.id) : []));
                        setConfirmando(false);
                        setChaves(null);
                      }}
                      className="size-4"
                    />
                  </th>
                  <th className="py-2 pr-3">Pessoa</th>
                  <th className="py-2 pr-3">E-mail</th>
                  <th className="py-2 pr-3">Caixa</th>
                  <th className="py-2 pr-3">Cargo</th>
                  <th className="py-2 pr-3">Situação</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-2">
                {visiveis.map((p) => {
                  const convite = convites[p.id] ?? null;
                  const adm = p.administrador ? andamentoAdministrador(convite) : null;
                  const pode = podeConvidar(p);
                  const pendenteConvite = convite?.situacao === "pendente";
                  const aguardaConfirmacao = convite?.situacao === "aguardando_confirmacao";
                  return (
                    <tr key={p.id} data-pessoa={p.nome}>
                      <td className="py-2 pr-2">
                        {pode && <input type="checkbox" checked={marcados.has(p.id)} onChange={() => alternar(p.id)} aria-label={`Convidar ${p.nome}`} className="size-4" />}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="font-medium">{p.nome}</span>
                        {adm && (
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-apagado" data-testid="andamento-administrador">
                            <Selo tom="marca">Administrador</Selo> {adm.rotulo}
                            {adm.confirmar && convite && (
                              <ConfirmarAcao
                                rotulo="Confirmar"
                                titulo="Confirmar o administrador da entidade"
                                alvo={
                                  <>
                                    <span className="font-mono">{entidade.sigla}</span> · {entidade.nome}
                                    <span className="block text-sm font-normal">Administrador: {p.nome}</span>
                                  </>
                                }
                                tom="marca"
                                acao={confirmarAdministrador}
                                ocultos={{ convite_id: convite.id }}
                                consequencias={[
                                  "A pessoa passa a administrar os cadastros da entidade (pessoas, caixas, convites).",
                                  "Confirme só depois de verificar, fora do Liame, que a conta é de quem a entidade indicou.",
                                ]}
                                testid="confirmar-administrador"
                              />
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-[13px]">{p.email ?? "—"}</td>
                      <td className="py-2 pr-3 text-[13px]">{p.area_id ? rotulo(p.area_id) : "—"}</td>
                      <td className="py-2 pr-3 text-[13px]">{cargo(p.cargo_id)}</td>
                      <td className="py-2 pr-3">
                        <Selo tom={TOM_PESSOA[p.situacao]}>{ROTULO_PESSOA[p.situacao]}</Selo>
                        {p.situacao === "convidada" && pendenteConvite && (
                          <span className="block text-xs text-apagado">
                            {new Date(convite!.expira_em) < new Date() ? "vencido: gere de novo" : `vale até ${data(convite!.expira_em)}`}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <span className="flex justify-end gap-1.5">
                          {p.situacao !== "ativa" && (
                            <button type="button" className={botaoMini} onClick={() => setPedidoPessoa({ caixa: null, pessoa: p })} aria-label={`Editar ${p.nome}`}>
                              Editar
                            </button>
                          )}
                          {(pendenteConvite || aguardaConfirmacao) && (
                            <button type="button" className={botaoMiniPerigo} disabled={pendente} onClick={() => executar(() => revogarConvite({ id: convite!.id }))} aria-label={`Cancelar o ${pendenteConvite ? "convite" : "pedido de administração"} de ${p.nome}`}>
                              {pendenteConvite ? "Cancelar convite" : "Cancelar pedido"}
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!visiveis.length && <p className={`${dica} py-3`}>Ninguém cadastrado ainda. Cadastre as pessoas na etapa Organograma e pessoas.</p>}
          </div>

          {!emImplantacao ? (
            <p className="rounded-xl bg-info-suave px-3 py-2.5 text-[13px] text-info">Depois da ativação, só a administração da entidade gera novos convites. Os já gerados continuam valendo.</p>
          ) : !confirmando ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha-2 pt-3">
              <p className={dica}>Incompletos ficam fora. Para quem já tem convite, gerar de novo substitui o link anterior.</p>
              <button
                type="button"
                className={botaoPrimario}
                disabled={!escolhidos.length}
                onClick={() => {
                  setErro(null);
                  setChaves(Array.from({ length: Math.ceil(escolhidos.length / LOTE) }, () => crypto.randomUUID()));
                  parciais.current = new Map();
                  setConfirmando(true);
                }}
                data-testid="gerar-convites"
              >
                {escolhidos.length === 1 ? "Gerar 1 link de convite" : `Gerar ${escolhidos.length} links de convite`}
              </button>
            </div>
          ) : (
            <div role="group" aria-label="Confirmar convites" className="flex flex-col gap-3 rounded-xl border border-alerta/40 bg-alerta-suave p-3.5">
              <p className="font-semibold">
                Gerar {escolhidos.length === 1 ? "1 link de convite" : `${escolhidos.length} links de convite`} agora?
              </p>
              {escolhidos.length > LOTE && (
                <p className="text-[13px] text-tinta-2">São enviados em {Math.ceil(escolhidos.length / LOTE)} lotes de até {LOTE} pessoas, um depois do outro.</p>
              )}
              <p className="text-[13px] text-tinta-2">
                Cada pessoa recebe um link de uso único, válido por 72 horas, para criar a própria senha. Dá para cancelar ou gerar de novo depois.
                {escolhidos.some((p) => p.situacao === "convidada") && " Quem já tinha link recebe um novo e o anterior deixa de valer."}
              </p>
              <label className={rotuloCampo}>
                Justificativa (vai para o registro administrativo)
                <textarea value={justificativa} onChange={(e) => setJustificativa(e.target.value)} rows={2} maxLength={500} className={campo} placeholder="Ex.: Implantação contratada; convites da primeira turma." />
              </label>
              <Erro texto={erro} />
              <div className="flex justify-end gap-2">
                <button type="button" className={botaoSecundario} onClick={() => setConfirmando(false)}>
                  Voltar
                </button>
                <button
                  type="button"
                  className={botaoPrimario}
                  disabled={gerando}
                  onClick={async () => {
                    setGerando(true);
                    try {
                      await gerar();
                    } catch {
                      // A chave continua a mesma: tentar de novo não duplica o lote.
                      setErro("A conexão falhou. Tente de novo: o pedido não é duplicado.");
                    } finally {
                      setGerando(false);
                    }
                  }}
                  data-testid="confirmar-convites"
                >
                  {gerando ? "Gerando…" : "Confirmar e gerar"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {administradores}

      <ModalPessoa pedido={pedidoPessoa} entidadeId={entidade.id} cargos={dados.cargos} unidades={unidades} areas={areas} rotulo={rotulo} aoFechar={() => setPedidoPessoa(null)} />
    </div>
  );
}
