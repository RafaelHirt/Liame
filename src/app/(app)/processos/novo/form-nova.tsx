"use client";

import { useRef, useState, useTransition } from "react";
import { useEnvio } from "@/components/use-envio";
import { SELO_SEM_USUARIOS } from "@/lib/painel-caixas";
import { aplicarSugestao } from "@/lib/sugestao-destino";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotao, estiloCampo } from "@/components/ui";
import { TIPOS_DEMANDA } from "@/lib/demanda";
import { destinosDaUnidade } from "./rotas";
import { Travado } from "@/components/travado";

type Opcao = { id: string; rotulo: string };
type AreaOpcao = {
  id: string;
  caminho: string;
  nome: string;
  unidade_id: string | null;
  e_diretoria: boolean;
  /** Caixa sem usuários habilitados: aparece, mas o banco encaminha para a caixa efetiva. */
  semPessoas?: boolean;
  /** Caminho da caixa que recebe no lugar dela (nulo: ninguém recebe, o processo fica na sua área). */
  vaiPara?: string | null;
};
/** Mensagem da Entrada (entrada simulada): o formulário vem preenchido; texto e data são os da mensagem. */
export type MensagemOrigem = {
  id: string;
  orgao_id: string | null;
  numero_documento: string | null;
  assunto: string;
  texto: string;
  dia: string;
  remetente: string;
};
type Rota = { unidade_id: string | null; especialidade_id: string; area_id: string | null; motivo: string; efetiva_id?: string | null };

const MOTIVO: Record<string, string> = {
  destino_unidade: "caixa que recebe o tema na unidade",
  destino_corporativo: "a unidade não tem caixa para o tema; vai para a do Corporativo",
  diretoria_unidade: "nenhuma caixa recebe o tema; vai para a diretoria",
};

const rotuloCampo = "mb-1 block text-xs font-medium uppercase tracking-wide text-apagado";

export function FormNovoProcesso({ acao, perfilId, minhaArea, unidades, orgaos, areas, hoje, temas = [], rotas = [], mensagem, unidadeInicial }: {
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  perfilId: string;
  minhaArea: string;
  unidades: Opcao[];
  orgaos: Opcao[];
  areas: AreaOpcao[];
  hoje: string;
  temas?: { id: string; nome: string }[];
  rotas?: Rota[];
  mensagem?: MensagemOrigem;
  /** Unidade já escolhida (o "para" da mensagem); as rotas vêm carregadas para ela. */
  unidadeInicial?: string;
}) {
  // Faltou algo: a mensagem aparece e nada do que foi digitado se perde (U15).
  const { estado, pendente, aoEnviar, ref } = useEnvio(acao, { limparNoSucesso: false });
  const inicial = unidadeInicial ?? (unidades.length === 1 ? unidades[0]!.id : "");
  const [unidade, setUnidade] = useState(inicial);
  const [prazoTipo, setPrazoTipo] = useState<"corridos" | "uteis" | "data_fixa">("corridos");
  const [recebidoEm, setRecebidoEm] = useState(mensagem?.dia ?? hoje);
  const [tema, setTema] = useState("");
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  // Última caixa marcada pela sugestão (não pela pessoa) e a escolha atual de unidade e tema, lidas
  // quando as rotas de uma unidade chegam (I3 da 2ª auditoria do PR #11): resposta atrasada de uma
  // unidade que já não está escolhida é descartada, e a sugestão usa o tema do momento.
  const sugerida = useRef<string | null>(null);
  // B3 da reauditoria do PR #17: quando a sugestão do tema cai numa caixa sem usuários habilitados,
  // a tela marca quem recebe por ela, mas o servidor recebe a caixa original (pretendida), para
  // registrar a substituição no histórico e no painel. Mexer na caixa marcada desfaz isso.
  const [origem, setOrigem] = useState<{ pretendida: string; efetiva: string | null } | null>(null);
  // Caixas mexidas à mão na unidade escolhida (true = marcou, false = desmarcou): a sugestão não as muda.
  const manuais = useRef(new Map<string, boolean>());
  const escolha = useRef({ unidade: inicial, tema: "" });
  // Rotas carregadas por unidade (I3 da auditoria do PR #11): a da unidade única já vem da página.
  const [rotasPor, setRotasPor] = useState<Record<string, Rota[]>>(() => (inicial ? { [inicial]: rotas } : {}));
  const [, carregarRotas] = useTransition();
  // Áreas da unidade e do Corporativo (o tema pode ir para uma caixa corporativa).
  const daUnidade = areas.filter((a) => a.unidade_id === unidade || a.unidade_id === null);
  const rota = tema && unidade ? rotasPor[unidade]?.find((r) => r.especialidade_id === tema) : undefined;

  // O tema sugere a caixa (a pessoa confere e pode desmarcar). Troca só a sugestão anterior.
  const sugerir = (novoTema: string, novaUnidade: string, lista = rotasPor[novaUnidade] ?? []) => {
    const r = novoTema && novaUnidade ? lista.find((x) => x.especialidade_id === novoTema) : undefined;
    const anterior = sugerida.current;
    // Caixa sugerida sem usuários habilitados não é marcada (não pode ser escolhida): marca a que
    // recebe por ela; se ninguém recebe, nada é marcado e o processo fica na área de quem inicia.
    const nova = r ? (r.efetiva_id === undefined ? r.area_id : r.efetiva_id) ?? null : null;
    const mexidas = new Map(manuais.current);
    setMarcadas((m) => aplicarSugestao(m, anterior, nova, mexidas).marcadas);
    sugerida.current = nova && !mexidas.has(nova) ? nova : null;
    setOrigem(r?.area_id && nova !== r.area_id && !(nova && mexidas.has(nova)) ? { pretendida: r.area_id, efetiva: nova } : null);
  };

  return (
    <form ref={ref} onSubmit={aoEnviar} className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Travado pendente={pendente}>
      <input type="hidden" name="perfil_id" value={perfilId} />
      {mensagem && <input type="hidden" name="mensagem_id" value={mensagem.id} />}
      <section className="rounded-cartao border border-linha bg-cartao p-5">
        <h2 className="mb-4 text-[13px] font-semibold uppercase tracking-wide text-tinta-2">Documento recebido</h2>
        {mensagem && (
          <p className="mb-4 rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="origem-mensagem">
            A partir da mensagem de {mensagem.remetente}. O texto e a data de recebimento são os da mensagem.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            <span className={rotuloCampo}>Órgão de origem</span>
            <select name="orgao_id" required defaultValue={mensagem?.orgao_id ?? ""} className={estiloCampo}>
              <option value="" disabled>Escolha</option>
              {orgaos.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
            </select>
          </label>
          <label>
            <span className={rotuloCampo}>Nº do documento</span>
            <input
              name="numero_documento"
              maxLength={80}
              defaultValue={mensagem?.numero_documento ?? ""}
              placeholder="Ofício nº 3.402/2026"
              className={estiloCampo}
            />
          </label>
          <label>
            <span className={rotuloCampo}>Tipo</span>
            <select name="tipo" required defaultValue={TIPOS_DEMANDA[0]} className={estiloCampo}>
              {TIPOS_DEMANDA.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>
            <span className={rotuloCampo}>Recebido em</span>
            <input
              type="date"
              name="recebido_em"
              required
              value={recebidoEm}
              onChange={(e) => setRecebidoEm(e.target.value)}
              readOnly={!!mensagem}
              max={hoje}
              className={estiloCampo}
            />
          </label>
          <div className="sm:col-span-2">
            <label className="block">
              <span className={rotuloCampo}>Assunto</span>
              <input
                name="assunto"
                required
                minLength={3}
                maxLength={200}
                defaultValue={mensagem?.assunto ?? ""}
                aria-describedby="orientacao-dados-pessoais"
                className={estiloCampo}
              />
            </label>
            {/* Fora do label: a dica descreve o campo (aria-describedby), não faz parte do nome dele. */}
            <p id="orientacao-dados-pessoais" role="note" data-testid="orientacao-dados-pessoais" className="mt-1 text-xs text-info">
              Assunto e objeto aparecem nas listas. Não escreva neles nome, CPF, prontuário ou diagnóstico: descreva de forma
              genérica (ex.: “Solicitação de prontuário de paciente”). Dados pessoais ficam só no texto do documento.
            </p>
          </div>
          <label className="sm:col-span-2">
            <span className={rotuloCampo}>Objeto (o que o órgão pede)</span>
            <textarea name="objeto" rows={2} maxLength={2000} aria-describedby="orientacao-dados-pessoais" className={estiloCampo} />
          </label>
          <label className="sm:col-span-2">
            <span className={rotuloCampo}>Texto do documento</span>
            <textarea
              name="texto"
              required
              rows={12}
              defaultValue={mensagem?.texto}
              readOnly={!!mensagem}
              placeholder="Cole aqui o texto do ofício recebido."
              className={`${estiloCampo} font-mono text-[13px]`}
            />
          </label>
        </div>
      </section>

      <section className="space-y-5 rounded-cartao border border-linha bg-cartao p-5">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">Encaminhamento</h2>
        <label className="block">
          <span className={rotuloCampo}>Unidade</span>
          <select
            name="unidade_id"
            required
            value={unidade}
            onChange={(e) => {
              const nova = e.target.value;
              escolha.current.unidade = nova;
              setUnidade(nova);
              setMarcadas(new Set());
              sugerida.current = null;
              setOrigem(null);
              manuais.current = new Map();
              if (rotasPor[nova]) {
                sugerir(escolha.current.tema, nova);
              } else {
                carregarRotas(async () => {
                  const lista = await destinosDaUnidade(nova);
                  setRotasPor((m) => ({ ...m, [nova]: lista }));
                  // Só aplica se a unidade ainda é a escolhida; o tema é o atual, não o do pedido.
                  if (escolha.current.unidade === nova) sugerir(escolha.current.tema, nova, lista);
                });
              }
            }}
            className={estiloCampo}
          >
            <option value="" disabled>Escolha</option>
            {unidades.map((u) => <option key={u.id} value={u.id}>{u.rotulo}</option>)}
          </select>
        </label>

        <fieldset>
          <legend className={rotuloCampo}>Prazo</legend>
          <div className="flex flex-wrap gap-3 text-sm">
            {([["corridos", "Dias corridos"], ["uteis", "Dias úteis"], ["data_fixa", "Data fixa"]] as const).map(([v, r]) => (
              <label key={v} className="flex items-center gap-1.5">
                <input type="radio" name="prazo_tipo" value={v} checked={prazoTipo === v} onChange={() => setPrazoTipo(v)} /> {r}
              </label>
            ))}
          </div>
          {prazoTipo === "data_fixa" ? (
            <input type="date" name="prazo_data" required min={recebidoEm || undefined} aria-label="Data final do prazo" className={`${estiloCampo} mt-2`} />
          ) : (
            <input
              type="number"
              name="prazo_dias"
              required
              min={1}
              max={365}
              placeholder="Ex.: 10"
              aria-label="Prazo em dias"
              className={`${estiloCampo} mt-2 w-32`}
            />
          )}
          <p className="mt-1 text-xs text-apagado">
            {prazoTipo === "uteis"
              ? "Conta a partir do dia seguinte ao recebimento, sem fins de semana e feriados."
              : prazoTipo === "corridos"
                ? "Se o último dia cair em fim de semana ou feriado, passa para o próximo dia útil."
                : "Use quando o ofício traz a data final. Pode ser anterior a hoje (desde que depois do recebimento): o processo já nasce vencido."}
            {prazoTipo !== "data_fixa" && " Confira no ofício: o prazo não tem valor padrão."}
          </p>
        </fieldset>

        {temas.length > 0 && (
          <div>
            <label className="block">
              <span className={rotuloCampo}>Tema (opcional)</span>
              <select
                value={tema}
                onChange={(e) => {
                  escolha.current.tema = e.target.value;
                  setTema(e.target.value);
                  sugerir(e.target.value, unidade);
                }}
                aria-describedby="destino-sugerido"
                className={estiloCampo}
              >
                <option value="">Sem tema</option>
                {temas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </select>
            </label>
            <p id="destino-sugerido" className="mt-1 text-xs text-info" data-testid="destino-sugerido" aria-live="polite">
              {rota?.area_id &&
                `Sugestão: ${areas.find((a) => a.id === rota.area_id)?.caminho ?? "caixa"} (${MOTIVO[rota.motivo] ?? "pela configuração da entidade"}). Confira antes de iniciar.`}
              {rota?.area_id && rota.efetiva_id !== undefined && rota.efetiva_id !== rota.area_id && (
                <span className="block text-alerta">
                  {rota.efetiva_id
                    ? origem?.efetiva === rota.efetiva_id
                      ? `↳ ${SELO_SEM_USUARIOS}: marcamos ${areas.find((a) => a.id === rota.efetiva_id)?.caminho ?? "a área de cima"}, que recebe por ela.`
                      : `↳ ${SELO_SEM_USUARIOS}: quem recebe por ela é ${areas.find((a) => a.id === rota.efetiva_id)?.caminho ?? "a área de cima"}. Valem as áreas que você marcou.`
                    : `↳ ${SELO_SEM_USUARIOS}, nem nas áreas de cima: o processo fica na sua área.`}
                </span>
              )}
            </p>
          </div>
        )}

        <fieldset>
          <legend className={rotuloCampo}>Áreas para providências</legend>
          {origem && (origem.efetiva === null || marcadas.has(origem.efetiva)) && (
            <input type="hidden" name="areas" value={origem.pretendida} data-testid="destino-pretendido" />
          )}
          {!unidade ? (
            <p className="text-sm text-apagado">Escolha a unidade.</p>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto text-sm">
              {daUnidade.map((a) => {
                // Caixa sem usuários habilitados aparece apagada e não pode ser escolhida (decisão do Rafael).
                const bloqueada = !!a.semPessoas && !marcadas.has(a.id);
                return (
                  <div key={a.id} data-bloqueada={bloqueada || undefined}>
                    <label className={`flex items-center gap-2 ${bloqueada ? "cursor-not-allowed opacity-60" : ""}`}>
                      <input
                        type="checkbox"
                        name={origem?.efetiva === a.id ? undefined : "areas"}
                        value={a.id}
                        checked={marcadas.has(a.id)}
                        disabled={bloqueada}
                        onChange={(e) => {
                          // Mexer numa caixa a torna escolha da pessoa: nenhuma sugestão a muda depois.
                          const marcar = e.target.checked;
                          manuais.current.set(a.id, marcar);
                          if (sugerida.current === a.id) sugerida.current = null;
                          if (origem?.efetiva === a.id) setOrigem(null);
                          setMarcadas((m) => {
                            const n = new Set(m);
                            if (marcar) n.add(a.id);
                            else n.delete(a.id);
                            return n;
                          });
                        }}
                        aria-label={`Providências: ${a.caminho}`}
                        aria-describedby={a.semPessoas ? `sem-usuarios-${a.id}` : undefined}
                      />
                      <span className="font-mono text-xs">{a.caminho}</span>
                      <span className="truncate text-xs text-apagado">{a.nome}</span>
                      {a.semPessoas && (
                        <span id={`sem-usuarios-${a.id}`} className="shrink-0 rounded-full bg-alerta-suave px-1.5 text-[10px] text-alerta">
                          {SELO_SEM_USUARIOS}
                        </span>
                      )}
                    </label>
                    {a.semPessoas && (
                      <p className="ml-6 text-[11px] text-apagado" data-testid="vai-para">
                        {a.vaiPara ? `↳ Quem recebe por ela agora: ${a.vaiPara}` : "↳ Ninguém recebe por ela agora"}
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="pt-1 text-xs text-apagado">
                Sem área marcada, o processo fica na sua área ({minhaArea}), como no SEI. A diretoria e as áreas que
                recebem ciência entram para conhecimento.
              </p>
            </div>
          )}
        </fieldset>

        <label className="block">
          <span className={rotuloCampo}>Risco (opcional)</span>
          <input name="risco" maxLength={500} placeholder="Ex.: desconto no repasse" className={estiloCampo} />
        </label>

        <div className="flex flex-col gap-2">
          <button type="submit" className={estiloBotao} disabled={pendente}>
            {pendente ? "Iniciando…" : "Iniciar processo"}
          </button>
          {estado?.mensagem && (
            <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
              {estado.mensagem}
            </p>
          )}
        </div>
      </section>
      </Travado>
    </form>
  );
}
