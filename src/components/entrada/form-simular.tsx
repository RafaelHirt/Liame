"use client";

import { simularMensagem } from "@/app/(app)/entrada/actions";
import { Formulario } from "@/components/formulario";
import { estiloCampo } from "@/components/ui";

type Opcao = { id: string; rotulo: string };
const rotulo = "mb-1 block text-xs font-medium uppercase tracking-wide text-apagado";

/**
 * Simular o envio do órgão (entrada simulada): alguém faz o papel do órgão. Sem e-mail real, sem
 * anexo; o texto do ofício vai no corpo. Aviso fixo, sem caixa de confirmação.
 */
export function FormSimular({ entidadeId, unidades, orgaos, volta }: { entidadeId: string; unidades: Opcao[]; orgaos: Opcao[]; volta: string }) {
  return (
    <Formulario acao={simularMensagem} rotulo="Enviar mensagem simulada" aoEnviar="Enviando…" className="space-y-4">
      <p role="note" className="rounded-lg bg-alerta-suave px-4 py-3 text-sm text-alerta" data-testid="aviso-simulacao">
        Simulação: use só dados fictícios. Nada é enviado por e-mail.
      </p>
      <input type="hidden" name="entidade_id" value={entidadeId} />
      <input type="hidden" name="volta" value={volta} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className={rotulo}>Órgão que envia</span>
          <select name="orgao_id" required defaultValue="" className={estiloCampo}>
            <option value="" disabled>Escolha</option>
            {orgaos.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
          </select>
        </label>
        <label>
          <span className={rotulo}>Para</span>
          <select name="para_unidade_id" defaultValue="" className={estiloCampo}>
            <option value="">Não informado</option>
            {unidades.map((u) => <option key={u.id} value={u.id}>{u.rotulo}</option>)}
          </select>
        </label>
        <label>
          <span className={rotulo}>Nome de quem envia</span>
          <input name="remetente_nome" required minLength={2} maxLength={120} placeholder="Ex.: Coordenação Financeira" className={estiloCampo} />
        </label>
        <label>
          <span className={rotulo}>E-mail de quem envia (fictício)</span>
          <input name="remetente_email" type="email" required maxLength={200} placeholder="cofin@orgao.liame.test" className={estiloCampo} />
        </label>
        <label>
          <span className={rotulo}>Assunto</span>
          <input name="assunto" required minLength={3} maxLength={200} className={estiloCampo} />
        </label>
        <label>
          <span className={rotulo}>Nº do documento (opcional)</span>
          <input name="numero_documento" maxLength={80} placeholder="Ofício nº 3.402/2026" className={estiloCampo} />
        </label>
        <label>
          <span className={rotulo}>Nº do processo no ente (opcional)</span>
          <input name="numero_processo_ente" maxLength={60} placeholder="00001-00000001/2027-11" className={estiloCampo} />
        </label>
        <label className="sm:col-span-2">
          <span className={rotulo}>Texto do ofício</span>
          <textarea name="texto" required rows={10} className={`${estiloCampo} font-mono text-[13px]`} />
        </label>
      </div>
    </Formulario>
  );
}
