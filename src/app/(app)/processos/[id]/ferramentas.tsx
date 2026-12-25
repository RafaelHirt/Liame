"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { useEnvio } from "@/components/use-envio";
import type { EstadoForm } from "@/components/formulario";
import { SeloMarcador } from "@/components/marcador";
import { Cartao, estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import type { Acompanhamento, Anotacao, EventoMarcador, GrupoAcompanhamento, Marcacao, Marcador, Relacionado } from "@/lib/ferramentas";
import { Travado } from "@/components/travado";
import {
  acompanharProcesso,
  deixarDeAcompanhar,
  desfazerRelacionamento,
  desmarcarProcesso,
  marcarProcesso,
  relacionarProcesso,
  removerAnotacao,
  salvarAnotacao,
} from "./ferramentas-actions";

type Acao = (e: EstadoForm, d: FormData) => Promise<EstadoForm>;

/** Formulário pequeno com o perfil em uso e o processo, e a mensagem de retorno ao lado do botão. */
function Mini({ acao, ids, rotulo, children, secundario, rotuloAria, className = "" }: {
  acao: Acao;
  ids: { perfilId: string; processoId: string };
  rotulo: string;
  children?: ReactNode;
  secundario?: boolean;
  rotuloAria?: string;
  className?: string;
}) {
  const { estado, pendente, aoEnviar, ref } = useEnvio(acao);
  return (
    <form ref={ref} onSubmit={aoEnviar} className={className} aria-label={rotuloAria}>
      <input type="hidden" name="perfil_id" value={ids.perfilId} />
      <input type="hidden" name="processo_id" value={ids.processoId} />
      <Travado pendente={pendente}>{children}</Travado>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="submit" className={secundario ? estiloBotaoSecundario : estiloBotao} disabled={pendente}>
          {pendente ? "Salvando…" : rotulo}
        </button>
        {estado?.mensagem && (
          <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-xs text-marca" : "text-xs text-perigo"}>
            {estado.mensagem}
          </p>
        )}
      </div>
    </form>
  );
}

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const ROTULO_EVENTO: Record<EventoMarcador["evento"], string> = {
  marcado: "marcou",
  texto_alterado: "mudou o texto de",
  desmarcado: "retirou",
  marcador_desativado: "desativou (marcação retirada)",
};

/**
 * Ferramentas da área em que se está (Fase 2.2). Só a área vê marcadores, anotação e
 * acompanhamento; o vínculo entre processos aparece no andamento dos dois.
 */
export function FerramentasDaArea(props: {
  processoId: string;
  perfilId: string;
  /** Perfil em uso nos links (navegar não troca a área em que a pessoa está). */
  como: string;
  aberto: boolean;
  marcadores: Marcador[];
  marcacoes: Marcacao[];
  historico: EventoMarcador[];
  anotacao: Anotacao | null;
  relacionados: Relacionado[];
  acompanhamento: Acompanhamento | null;
  grupos: GrupoAcompanhamento[];
}) {
  const ids = { perfilId: props.perfilId, processoId: props.processoId };
  const q = `?como=${props.como}`;
  const livres = props.marcadores.filter((m) => !props.marcacoes.some((x) => x.marcador_id === m.id));
  const a = props.anotacao;
  return (
    <>
      <Cartao titulo="Anotação da área" acao={a?.prioridade ? <span className="text-xs font-medium text-alerta">Prioridade</span> : undefined}>
        <div data-testid="anotacao">
          {a && (
            <p className="mb-2 text-xs text-apagado">
              Por {a.criado_nome} em {dataHora(a.criado_em)}
              {a.versao > 1 && ` · alterada por ${a.atualizado_nome} em ${dataHora(a.atualizado_em)}`}
            </p>
          )}
          {/* key: outra versão gravada = o formulário recomeça com o texto atual. */}
          <Mini key={`${a?.id ?? "nova"}:${a?.versao ?? 0}`} acao={salvarAnotacao} ids={ids} rotulo="Salvar anotação" secundario rotuloAria="Anotação da área">
            <input type="hidden" name="anotacao_id" value={a?.id ?? ""} />
            <input type="hidden" name="versao" value={a?.versao ?? ""} />
            <textarea name="texto" rows={3} maxLength={2000} defaultValue={a?.texto ?? ""} aria-label="Texto da anotação" className={estiloCampo} />
            <label className="mt-1 flex items-center gap-2 text-xs">
              <input type="checkbox" name="prioridade" defaultChecked={a?.prioridade ?? false} /> Prioridade (alerta no Controle)
            </label>
          </Mini>
          {a && (
            <Mini acao={removerAnotacao} ids={ids} rotulo="Remover anotação" secundario>
              <input type="hidden" name="anotacao_id" value={a.id} />
              <input type="hidden" name="versao" value={a.versao} />
            </Mini>
          )}
          <p className="mt-2 text-[11px] text-apagado">
            Recado interno, fora do processo: só a sua área vê. Não registre dados pessoais ou de saúde de pacientes; escreva só o
            necessário para o trabalho.
          </p>
        </div>
      </Cartao>

      <Cartao titulo="Marcadores da área" acao={<Link href={`/marcadores${q}`} className="text-xs text-marca hover:underline">Gerenciar</Link>}>
        <div data-testid="marcadores-processo" className="space-y-3">
          {props.marcacoes.length ? (
            <ul className="space-y-2">
              {props.marcacoes.map((m) => (
                <li key={m.marcador_id} className="flex flex-wrap items-center gap-2">
                  <SeloMarcador nome={m.nome} cor={m.cor} texto={m.texto} />
                  <Mini acao={desmarcarProcesso} ids={ids} rotulo={`Retirar ${m.nome}`} secundario className="[&>div]:mt-0">
                    <input type="hidden" name="marcador_id" value={m.marcador_id} />
                  </Mini>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-apagado">Sem marcadores da sua área.</p>
          )}
          {props.marcadores.length > 0 ? (
            <Mini acao={marcarProcesso} ids={ids} rotulo="Marcar" secundario rotuloAria="Aplicar marcador">
              <div className="grid gap-2 sm:grid-cols-2">
                <select name="marcador_id" defaultValue="" aria-label="Marcador" className={estiloCampo}>
                  <option value="">Escolha o marcador</option>
                  {livres.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                  {props.marcacoes.length > 0 && (
                    <optgroup label="Mudar o texto de">
                      {props.marcacoes.map((m) => (
                        <option key={m.marcador_id} value={m.marcador_id}>
                          {m.nome}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <input name="texto" maxLength={200} placeholder="Texto (opcional)" aria-label="Texto do marcador" className={estiloCampo} />
              </div>
            </Mini>
          ) : (
            <p className="text-xs text-apagado">
              A área ainda não tem marcadores. <Link href={`/marcadores${q}`} className="underline">Criar marcadores</Link>
            </p>
          )}
          {props.historico.length > 0 && (
            <details className="text-xs text-apagado">
              <summary className="cursor-pointer">Histórico dos marcadores</summary>
              <ul className="mt-2 space-y-1" data-testid="historico-marcadores">
                {props.historico.map((h, i) => (
                  <li key={i}>
                    {dataHora(h.em)} · {h.usuario_nome} {ROTULO_EVENTO[h.evento]} <SeloMarcador nome={h.nome} cor={h.cor} texto={h.texto} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Cartao>

      <Cartao titulo="Processos relacionados">
        <div data-testid="relacionados" className="space-y-3">
          {props.relacionados.length ? (
            <ul className="space-y-2 text-sm">
              {props.relacionados.map((r) => (
                <li key={r.id ?? r.nup} className="flex flex-wrap items-center gap-2" data-relacionado={r.nup}>
                  {r.com_acesso && r.outro_id ? (
                    <Link href={`/processos/${r.outro_id}${q}`} prefetch={false} className="font-mono text-info hover:underline">
                      {r.nup}
                    </Link>
                  ) : (
                    <span className="font-mono text-apagado" title="Você não tem acesso a este processo">
                      {r.nup} (sem acesso)
                    </span>
                  )}
                  {r.assunto && <span className="text-xs text-apagado">{r.assunto}</span>}
                  {r.com_acesso && r.id && (
                    <Mini acao={desfazerRelacionamento} ids={ids} rotulo="Desfazer" secundario className="[&>div]:mt-0">
                      <input type="hidden" name="relacionamento_id" value={r.id} />
                    </Mini>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-apagado">Nenhum processo relacionado.</p>
          )}
          {props.aberto && (
            <Mini acao={relacionarProcesso} ids={ids} rotulo="Relacionar" secundario rotuloAria="Relacionar processo">
              <input name="nup" maxLength={40} placeholder="Número do processo (NUP)" aria-label="Número do processo a relacionar" className={estiloCampo} />
            </Mini>
          )}
        </div>
      </Cartao>

      <Cartao
        titulo="Acompanhamento especial"
        acao={<Link href={`/acompanhamento${q}`} className="text-xs text-marca hover:underline">Ver todos</Link>}
      >
        <div data-testid="acompanhamento" className="space-y-2">
          {props.acompanhamento ? (
            <p className="text-sm">
              Acompanhado pela sua área{props.acompanhamento.grupo_nome ? ` no grupo ${props.acompanhamento.grupo_nome}` : ""}.
              {props.acompanhamento.observacao && <span className="block text-xs text-apagado">{props.acompanhamento.observacao}</span>}
            </p>
          ) : (
            <p className="text-sm text-apagado">A área não acompanha este processo.</p>
          )}
          <Mini
            key={props.acompanhamento?.criado_em ?? "novo"}
            acao={acompanharProcesso}
            ids={ids}
            rotulo={props.acompanhamento ? "Atualizar" : "Acompanhar"}
            secundario
            rotuloAria="Acompanhar processo"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <select name="grupo_id" defaultValue={props.acompanhamento?.grupo_id ?? ""} aria-label="Grupo" className={estiloCampo}>
                <option value="">Sem grupo</option>
                {props.grupos
                  .filter((g) => g.ativo || g.id === props.acompanhamento?.grupo_id)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                      {g.ativo ? "" : " (desativado)"}
                    </option>
                  ))}
              </select>
              <input
                name="observacao"
                maxLength={500}
                defaultValue={props.acompanhamento?.observacao ?? ""}
                placeholder="Observação (opcional)"
                aria-label="Observação do acompanhamento"
                className={estiloCampo}
              />
            </div>
          </Mini>
          {props.acompanhamento && <Mini acao={deixarDeAcompanhar} ids={ids} rotulo="Deixar de acompanhar" secundario />}
        </div>
      </Cartao>
    </>
  );
}
