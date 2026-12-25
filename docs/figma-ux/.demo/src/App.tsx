import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

const icons: Record<string, ReactNode> = {
  inbox: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></>,
  dashboard: <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 16v-3m4 3V8m4 8v-5"/></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/>,
  file: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z"/><path d="M13 3v7h7M8 14h8m-8 3h6"/></>,
  clip: <path d="m8 12 6-6a3 3 0 1 1 4.2 4.2l-8.4 8.4a5 5 0 0 1-7.1-7.1l8-8m-5 11 7.5-7.5a1 1 0 0 1 1.4 1.4L9 14"/>,
  chevron: <path d="m9 18 6-6-6-6"/>,
  down: <path d="m6 9 6 6 6-6"/>,
  arrow: <path d="M19 12H5m7-7-7 7 7 7"/>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  building: <><path d="M3 21h18M5 21V8l7-5 7 5v13M9 12h6m-6 4h6"/></>,
  user: <><circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></>,
  assign: <><circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2m3-13v6m-3-3h6"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  send: <path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2"/>,
  check: <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
  reply: <path d="m9 5-6 6 6 6m-6-6h12a5 5 0 0 1 5 5v3"/>,
  link: <><path d="m10 13 4-4m-5 7-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2-1 2-2a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0"/></>,
  history: <><path d="M3 12a9 9 0 1 1 2 6M3 5v7h7m2-5v5l3 2"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  download: <path d="M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4"/>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01"/></>,
  alert: <><path d="m12 3 10 18H2zM12 9v4m0 4h.01"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  expand: <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>,
  write: <path d="m14 5 5 5M4 20l5-1L21 7l-5-5L4 14z"/>,
  moon: <path d="M20 15A9 9 0 1 1 9 4a8 8 0 0 0 11 11Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
  share: <><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8 11 8-5M8 13l8 5"/></>,
  save: <><path d="M5 3h12l4 4v14H3V3z"/><path d="M7 3v6h10V3M7 21v-7h10v7"/></>,
}
function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  return <svg aria-hidden="true" className={`shrink-0 ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}
function Logo() {
  return <svg aria-hidden="true" width="27" height="22" viewBox="0 0 30 24" fill="none"><rect x="1.5" y="5.5" width="17" height="13" rx="6.5" stroke="#fff" strokeWidth="2.6"/><rect x="11.5" y="5.5" width="17" height="13" rx="6.5" stroke="#69ddc7" strokeWidth="2.6"/><path d="M16.5 7.6a6.5 6.5 0 0 1 0 8.8" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"/></svg>
}
const card = 'rounded-xl border border-line bg-panel shadow-[0_1px_2px_#142c2810]'
const modal = 'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl border border-line bg-panel p-5 text-ink shadow-xl backdrop:bg-[#102822]/55'
const control = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60'
const buttonStyles = {
  primary: 'border border-[#117467] bg-[#117467] text-white hover:bg-[#095b51]',
  outline: 'border border-line bg-panel text-ink hover:bg-mist',
  quiet: 'text-muted hover:bg-mist hover:text-ink',
}
function Button({ icon, children, tone = 'outline', onClick, type = 'button', disabled = false, expanded }: { icon?: string; children: ReactNode; tone?: keyof typeof buttonStyles; onClick?: () => void; type?: 'submit' | 'button'; disabled?: boolean; expanded?: boolean }) {
  return <button type={type} disabled={disabled} aria-expanded={expanded} onClick={onClick} className={`${control} ${buttonStyles[tone]}`}>{icon && <Icon name={icon}/>} {children}</button>
}
const today = new Date()
const dateAt = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
const dateLabel = (date: Date) => new Intl.DateTimeFormat('pt-BR').format(date)
const longDate = (date: Date) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(date)
const year = today.getFullYear()
const me = 'Carlos Mendes'
const gemod = 'HMTJ/HEAL/GEMOD'
const dr01 = 'HMTJ/HEAL/DR01'
const areas = [{ code: gemod, name: 'Gerência de Modernização Hospitalar' }, { code: dr01, name: 'Diretoria da unidade' }, { code: 'HMTJ/HEAL/GEFIN', name: 'Gerência Financeira' }, { code: 'HMTJ/HEAL/GEPES', name: 'Gerência de Pessoas' }]
const cofin = 'SES/COFIN · Coordenação Financeira'
const org = 'Instituto Horizonte de Saúde'
const externalUnits = [cofin, 'SES/SUPLAN · Superintendência de Planejamento', 'SES/GERAT · Gerência de Atenção', 'SES/GAB · Gabinete']
type Kind = 'Ofício' | 'Despacho' | 'Anexo'
type Doc = { n: number; kind: Kind; title: string; body: string; html?: string; file?: File; serial?: string; signed?: boolean; date: Date; issuer: string; recipient: string; draft?: boolean; original?: boolean; reply?: boolean }
type Entry = { label: string; detail: string; date: Date; from?: string; to?: string[] }
type Process = { id: string; subject: string; origin: string; area: string; parallel?: string[]; returnOn?: string; due?: number; bucket: 'Recebidos' | 'Gerados'; fresh: boolean; owner: string; done?: boolean; docs: Doc[]; events: Entry[] }
const assignedAreas = (p: Process) => [p.area, ...(p.parallel ?? [])]
const processOrigin = (p: Process) => p.bucket === 'Gerados' ? gemod : p.origin
const shortArea = (value: string) => value.startsWith('HMTJ/') ? value.split('/').at(-1) : value.split(' · ')[0]
const serialOf = (doc: Doc) => doc.serial ?? doc.title.match(/\d+\/\d{4}/)?.[0]
const makeSerial = (n: number) => `${String(n).padStart(3, '0')}/${year}`
function nextSerial(records: Process[], kind: Kind, issuer: string) {
  const latest = records.flatMap(p => p.docs).reduce((max, d) => {
    if (d.original || d.kind !== kind || d.issuer !== issuer) return max
    const [n, docYear] = serialOf(d)?.split('/') ?? []
    return Number(docYear) === year ? Math.max(max, Number(n) || 0) : max
  }, 0)
  return makeSerial(latest + 1)
}
const dateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const returnLabel = (value: string) => dateLabel(new Date(`${value}T12:00:00`))
const number = (n: number) => `LIA-${year}.${String(n).padStart(6, '0')}`
const base = (n: number, subject: string, origin: string, due: number, bucket: Process['bucket'], fresh = false, owner = ''): Process => ({
  id: number(n), subject, origin, area: gemod, due, bucket, fresh, owner,
  docs: [{ n: 1, kind: 'Ofício', title: `Ofício nº ${n}/${year}`, body: bucket === 'Recebidos' ? `Solicitamos o encaminhamento das informações referentes a: ${subject.toLocaleLowerCase('pt-BR')}.` : `Encaminhamos os dados da unidade HEAL referentes a: ${subject.toLocaleLowerCase('pt-BR')}.`, date: dateAt(-5), original: bucket === 'Recebidos', issuer: bucket === 'Recebidos' ? origin : gemod, recipient: bucket === 'Recebidos' ? gemod : origin }],
  events: [{ label: bucket === 'Recebidos' ? 'Processo recebido' : 'Processo iniciado', detail: bucket === 'Recebidos' ? origin : gemod, date: dateAt(-5) }],
})
const billingAttachments: Doc[] = Array.from({ length: 21 }, (_, i) => {
  const title = ['Serviços ambulatoriais', 'Internações', 'Exames e procedimentos'][i % 3]
  const period = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' }).format(new Date(year, today.getMonth() - 7 + Math.floor(i / 3), 1))
  return { n: i + 3, kind: 'Anexo', title: `${title} · ${period}`, date: new Date(year, today.getMonth() - 7 + Math.floor(i / 3), 18), issuer: gemod, recipient: dr01, body: `Demonstrativo fictício da unidade HEAL: ${title}, competência ${period}.\n\nAnexo de apoio à conferência das planilhas de faturamento.` }
})
const seed: Process[] = [
  {
    ...base(123, 'Solicitação de planilhas de faturamento', cofin, 2, 'Recebidos', false, me),
    docs: [
      { n: 1, kind: 'Ofício', title: `Ofício nº 042/${year}`, date: dateAt(-5), original: true, issuer: cofin, recipient: dr01, body: 'Solicitamos o envio das planilhas de faturamento da unidade HEAL, com os demonstrativos consolidados e a memória de cálculo do período de referência.\n\nA documentação deverá ser encaminhada no prazo informado no processo, para análise da Coordenação Financeira.' },
      { n: 2, kind: 'Anexo', title: 'Modelo de planilha', date: dateAt(-5), original: true, issuer: cofin, recipient: dr01, body: 'Modelo de preenchimento para a unidade HEAL.\n\nColunas: Competência | Unidade | Procedimento | Quantidade | Valor total.' },
      ...billingAttachments,
      { n: 24, kind: 'Despacho', title: `Despacho nº 018/${year}`, date: dateAt(-1), issuer: gemod, recipient: dr01, body: 'Encaminho para revisão a solicitação de consolidação das planilhas de faturamento da unidade HEAL, conforme o Ofício recebido da Coordenação Financeira da SES.\n\nApós a conferência dos dados, favor validar a resposta para encaminhamento ao órgão dentro do prazo estabelecido.' },
    ],
    events: [
      { label: 'Despacho incluído', detail: `${me} · ${gemod}`, date: dateAt(-1) },
      { label: 'Demonstrativos anexados', detail: `21 anexos · ${gemod}`, date: dateAt(-3) },
      { label: 'Processo encaminhado à área', detail: `${dr01} → ${gemod}`, date: dateAt(-3) },
      { label: 'Ofício recebido', detail: cofin, date: dateAt(-5) },
    ],
  },
  base(124, 'Relatório de produção assistencial', 'SES/SUPLAN · Superintendência de Planejamento', 0, 'Recebidos', true),
  base(119, 'Esclarecimentos sobre manutenção predial', cofin, -2, 'Recebidos', true),
  base(125, 'Inventário de equipamentos de imagem', 'SES/SUPLAN · Superintendência de Planejamento', 8, 'Gerados', false, me),
  { ...base(126, 'Escala médica e cobertura de plantões', 'SES/GERAT · Gerência de Atenção', 12, 'Gerados', false, 'Marina Lopes'), area: dr01, returnOn: dateInput(dateAt(5)), events: [{ label: 'Processo enviado', detail: `${gemod} → ${dr01} · Retorno em ${dateLabel(dateAt(5))}`, date: dateAt(-2) }, { label: 'Processo iniciado', detail: gemod, date: dateAt(-5) }] },
  { ...base(127, 'Planejamento de insumos assistenciais', 'HEAL · Diretoria', 16, 'Gerados'), docs: [] },
]
function Deadline({ process }: { process: Process }) {
  const { due, done } = process
  if (due === undefined && !done) return <span className="text-sm text-muted">Sem prazo</span>
  const days = due ?? 0
  const tone = done ? 'bg-mist text-muted' : days < 0 ? 'bg-[#fce9e7] text-[#a1221a]' : days <= 3 ? 'bg-[#fff0d7] text-[#88510b]' : 'bg-soft text-deep'
  return <span className={`inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs font-bold ${tone}`}><Icon name={done ? 'check' : 'clock'} size={14}/>{done ? 'Concluído' : days < 0 ? `Vencido há ${-days} ${days === -1 ? 'dia' : 'dias'}` : days === 0 ? 'Vence hoje' : `Vence em ${days} ${days === 1 ? 'dia' : 'dias'}`}</span>
}
const kindIcon = (kind: Kind) => kind === 'Anexo' ? 'clip' : 'file'
function StatePanel({ mode, view, reset, add }: { mode: 'loading' | 'empty' | 'error'; view: View; reset: () => void; add: () => void }) {
  const names = { list: 'os processos', process: 'os documentos', editor: 'o editor', dashboard: 'os indicadores' }
  if (mode === 'loading') return <div className={`${card} p-6`} role="status"><p className="mb-5 font-semibold">Carregando {names[view]}…</p><div aria-hidden="true" className="grid gap-4 motion-safe:animate-pulse"><div className="h-12 w-full rounded-lg bg-mist"/><div className="h-12 w-4/5 rounded-lg bg-mist"/><div className="h-12 w-3/5 rounded-lg bg-mist"/></div></div>
  return <div className={`${card} flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center`} role={mode === 'error' ? 'alert' : 'status'}>
    <span className={`grid size-12 place-items-center rounded-xl ${mode === 'error' ? 'bg-[#fff0e4] text-[#97430d]' : 'bg-soft text-deep'}`}><Icon name={mode === 'error' ? 'alert' : view === 'list' ? 'inbox' : 'file'} size={22}/></span>
    <h2 className="text-lg font-bold">{mode === 'error' ? `Não foi possível carregar ${names[view]}` : view === 'dashboard' ? 'Sem dados para a área' : view === 'list' ? 'Nenhum processo encontrado' : view === 'process' ? 'Nenhum documento neste processo' : 'Nenhuma minuta carregada'}</h2>
    <p className="text-sm text-muted">{mode === 'error' ? 'Tente novamente para retomar o trabalho.' : view === 'dashboard' ? 'Os indicadores aparecem quando há movimentação na área.' : view === 'list' ? 'Tente outro termo ou limpe os filtros.' : view === 'process' ? 'Inclua o primeiro documento para continuar.' : 'Comece com um documento em branco.'}</p>
    <Button icon={mode === 'error' ? 'history' : view === 'process' || view === 'editor' ? 'plus' : undefined} onClick={mode !== 'error' && (view === 'process' || view === 'editor') ? add : reset}>{mode === 'error' ? 'Tentar novamente' : view === 'dashboard' ? 'Voltar aos indicadores' : view === 'list' ? 'Limpar filtros' : view === 'process' ? 'Incluir documento' : 'Criar documento'}</Button>
  </div>
}
function DocumentTree({ process, current, select }: { process: Process; current?: Doc; select: (n: number) => void }) {
  const docs = [...process.docs].sort((a, b) => b.date.getTime() - a.date.getTime() || b.n - a.n)
  const folders = new Map<string, Doc[]>()
  for (const d of docs) {
    const volume = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(d.date)
    if (!folders.has(volume)) folders.set(volume, [])
    folders.get(volume)?.push(d)
  }
  const row = (d: Doc) => <li key={d.n} className="relative before:absolute before:top-1/2 before:left-[-13px] before:w-3 before:border-t before:border-[#c8d8d3]"><button onClick={() => select(d.n)} aria-current={d.n === current?.n ? 'true' : undefined} className={`flex min-h-12 w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${d.n === current?.n ? 'bg-soft font-bold text-deep ring-1 ring-inset ring-[#c8e4dc]' : 'text-ink hover:bg-mist'}`}><Icon name={kindIcon(d.kind)} size={17} className="mt-0.5"/><span className="min-w-0 flex-1 wrap-anywhere">{d.title}<span className="mt-0.5 block text-sm font-medium text-muted">{d.issuer.split(' · ')[0]}{d.draft ? ' · Minuta' : ''}</span></span><span className="text-xs font-semibold text-muted">({String(d.n).padStart(2, '0')})</span></button></li>
  return <aside className={`${card} self-start`} aria-label="Árvore do processo">
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line px-4 py-4"><Icon name="folder" className="text-brand"/><h2 className="font-bold">Árvore do processo</h2><span className="ml-auto rounded-md bg-mist px-2 py-1 text-xs font-bold text-muted">{docs.length} {docs.length === 1 ? 'documento' : 'documentos'}</span></div>
    <div className="max-h-[48vh] overflow-y-auto p-3.5 xl:max-h-[68vh]">
      {Array.from(folders, ([volume, group], i) => {
        return <details key={volume} open={i === 0 || group.some(d => d.n === current?.n)} className="group mb-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 text-sm font-bold hover:bg-mist [&::-webkit-details-marker]:hidden"><Icon name="chevron" size={14} className="text-muted group-open:rotate-90"/><Icon name="folder" size={16} className="text-brand"/><span className="first-letter:uppercase">{volume}</span><span className="ml-auto rounded bg-mist px-1.5 text-xs font-bold text-muted">{group.length}</span></summary>
          <ul className="ml-3 grid gap-1 border-l border-[#c8d8d3] pl-3">{group.map(row)}</ul>
        </details>
      })}
      <div className="mt-1 flex items-start gap-2.5 rounded-lg bg-mist px-3 py-3 text-sm"><Icon name="folder" size={17} className="mt-0.5 text-brand"/><div className="min-w-0 wrap-anywhere"><p className="font-mono font-bold">{process.id}</p><p className="mt-0.5 text-muted" title={processOrigin(process)}>{process.bucket === 'Gerados' ? 'Criado em' : 'Recebido de'} <strong>{shortArea(processOrigin(process))}</strong></p></div></div>
    </div>
  </aside>
}
function DocumentPreview({ doc, process, edit, expand, send }: { doc: Doc; process: Process; edit?: () => void; expand?: () => void; send?: () => void }) {
  function download() {
    const url = URL.createObjectURL(doc.file ?? new Blob([`${doc.title}\nDe: ${doc.issuer}\nPara: ${doc.recipient}\nAssunto: ${process.subject}\nData: ${longDate(doc.date)}\n\n${doc.body}\n\nProcesso: ${process.id} · Documento ${doc.n}\nDemonstração · Dados fictícios`], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = doc.file?.name ?? `${doc.title.replaceAll('/', '-')}.txt`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <section className={`${card} min-w-0 overflow-hidden`} aria-label="Visualização do documento">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:px-5">
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-soft text-deep"><Icon name={kindIcon(doc.kind)}/></span><div className="min-w-0"><h2 className="font-bold wrap-anywhere">{doc.title}</h2><p className="text-sm text-muted">{doc.draft ? 'Minuta' : doc.kind} · {dateLabel(doc.date)}</p></div></div>
      <div className="flex flex-wrap gap-1">{edit && !doc.original && !doc.signed && <Button icon="write" onClick={edit}>Editar</Button>}{send && <Button icon="mail" onClick={send}>Enviar por e-mail</Button>}{(!doc.draft || doc.file) && <Button icon="download" tone="quiet" onClick={download}>Baixar</Button>}{expand && <Button icon="expand" onClick={expand}>Ampliar</Button>}</div>
    </div>
    <div className="bg-desk p-3 sm:px-7 sm:py-5">
      <article className="mx-auto max-w-[980px] rounded-sm border border-line bg-panel px-5 py-6 shadow-[0_3px_10px_#192f2810] sm:px-10 sm:py-7">
        <header>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-brand pb-4">
            <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-soft text-brand"><Icon name="building" size={22}/></span><div><p className="text-sm font-extrabold wrap-anywhere">{doc.original ? doc.issuer : org}</p><p className="text-sm text-muted">{doc.original ? 'Documento recebido' : 'Unidade HEAL'}</p></div></div>
            <time className="text-sm text-muted" dateTime={doc.date.toISOString()}>{longDate(doc.date)}</time>
          </div>
          <h3 className="mb-3 text-lg font-extrabold wrap-anywhere sm:text-xl">{doc.title}</h3>
          <dl className="mb-5 grid gap-2 rounded-lg border border-line bg-mist p-3 text-sm">
            {[['De', doc.issuer], ['Para', doc.recipient], ['Assunto', process.subject]].map(([label, value]) => <div key={label} className="grid gap-0.5 sm:grid-cols-[66px_minmax(0,1fr)] sm:gap-2"><dt className="font-semibold text-muted">{label}</dt><dd className="font-bold wrap-anywhere">{value}</dd></div>)}
          </dl>
        </header>
        {doc.html ? <div className={`${richText} text-sm leading-relaxed`} dangerouslySetInnerHTML={{ __html: doc.html }}/> : <div className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{doc.file ? `${doc.file.name} · ${Math.max(1, Math.round(doc.file.size / 1024))} KB${doc.body ? `\n\n${doc.body}` : ''}` : doc.body || 'Minuta sem conteúdo.'}</div>}
        {doc.kind !== 'Anexo' && <p className="mt-5 text-sm font-bold">{doc.original ? doc.issuer.split(' · ').at(-1) : `${me} · ${doc.signed ? 'Assinado' : 'Sem assinatura'}`}</p>}
        <footer className="mt-4 flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line pt-3 text-sm text-muted"><span><strong className="text-ink">{process.id}</strong> · Documento {String(doc.n).padStart(2, '0')}</span><span>{doc.draft ? 'Minuta · ' : ''}Dados fictícios</span></footer>
      </article>
    </div>
  </section>
}
type View = 'dashboard' | 'process' | 'list' | 'editor'
type Mode = 'ready' | 'loading' | 'empty' | 'error'
type Draft = { kind: Kind; title: string; body: string; html?: string; file?: File; serial: string; issuer: string; recipient: string; n?: number; reply?: boolean; draft?: boolean; composeMail?: boolean }
const boxTabs = [
  { label: 'Entrada', key: 'entrada', icon: 'inbox', description: 'Processos recebidos e em aberto na área.' },
  { label: 'Gerados', key: 'criados', icon: 'file', description: 'Processos iniciados e ainda abertos na área.' },
  { label: 'Encaminhados', key: 'enviados', icon: 'send', description: 'Processos encaminhados a outras áreas.' },
  { label: 'Todos', key: 'todos', icon: 'folder', description: 'Todos os processos recebidos ou gerados pela área.' },
] as const
const quickFilters = [
  { label: 'Vencidos', key: 'vencidos', icon: 'alert' },
  { label: 'Até 3 dias', key: 'ate-3-dias', icon: 'clock' },
  { label: 'Mais de 3 dias', key: 'mais-de-3-dias', icon: 'clock' },
  { label: 'Atribuídos a mim', key: 'atribuidos-a-mim', icon: 'user' },
  { label: 'Com retorno', key: 'retorno', icon: 'history' },
] as const
type Box = typeof boxTabs[number]['label']
type Quick = typeof quickFilters[number]['label']
type Filter = Box | Quick
function listLink(box: Box, quick?: Quick) {
  const tab = boxTabs.find(item => item.label === box)
  const key = quickFilters.find(item => item.label === quick)?.key
  return `#processos?caixa=${tab?.key ?? 'entrada'}${key ? `&filtro=${key}` : ''}`
}
function readList() {
  const params = new URLSearchParams(window.location.hash.split('?')[1])
  return { box: boxTabs.find(item => item.key === params.get('caixa'))?.label ?? 'Entrada', quick: quickFilters.find(item => item.key === params.get('filtro'))?.label }
}
function readRoute(): { view: View; id: string } {
  const hash = decodeURIComponent(window.location.hash.slice(1))
  if (hash === '' || hash === 'controle') return { view: 'dashboard', id: seed[0].id }
  if (hash.split('?')[0] === 'processos') return { view: 'list', id: seed[0].id }
  return { view: 'process', id: hash.startsWith('processos/') ? hash.split('/')[1] : seed[0].id }
}
function matchesFilter(p: Process, filter: Filter) {
  const inArea = assignedAreas(p).includes(gemod) && !p.done
  switch (filter) {
    case 'Entrada': return inArea && p.bucket === 'Recebidos'
    case 'Encaminhados': return !inArea && p.events.some(e => e.label === 'Processo enviado' && (e.from === gemod || e.detail.startsWith(`${gemod} →`)))
    case 'Gerados': return inArea && p.bucket === 'Gerados'
    case 'Até 3 dias': return inArea && p.due !== undefined && p.due >= 0 && p.due <= 3
    case 'Mais de 3 dias': return inArea && p.due !== undefined && p.due > 3
    case 'Vencidos': return inArea && p.due !== undefined && p.due < 0
    case 'Atribuídos a mim': return inArea && p.owner === me
    case 'Com retorno': return Boolean(p.returnOn) && !p.done
    default: return true
  }
}
function AreaDashboard({ records, openList, open }: { records: Process[]; openList: (filter: Filter) => void; open: (p: Process) => void }) {
  const active = records.filter(p => assignedAreas(p).includes(gemod) && !p.done)
  const withDeadline = active.filter(p => p.due !== undefined).length
  const count = (filter: Filter) => records.filter(p => matchesFilter(p, filter)).length
  const metrics = [
    { label: 'Na caixa de entrada', filter: 'Entrada', count: count('Entrada'), helper: 'Recebidos em aberto', icon: 'inbox', tone: 'bg-soft text-deep' },
    { label: 'Perto de vencer', filter: 'Até 3 dias', count: count('Até 3 dias'), helper: 'Hoje e próximos 3 dias', icon: 'clock', tone: 'bg-[#fff0d7] text-[#88510b]' },
    { label: 'Prazo vencido', filter: 'Vencidos', count: count('Vencidos'), helper: 'Em aberto na área', icon: 'alert', tone: 'bg-[#fce9e7] text-[#a1221a]' },
    { label: 'Atribuídos a mim', filter: 'Atribuídos a mim', count: count('Atribuídos a mim'), helper: 'Sob sua responsabilidade', icon: 'user', tone: 'bg-soft text-deep' },
  ] as const
  const statuses = [
    { label: 'Vencidos', count: count('Vencidos'), color: 'bg-[#a6352a]' },
    { label: 'Até 3 dias', count: count('Até 3 dias'), color: 'bg-[#9d640e]' },
    { label: 'Mais de 3 dias', count: count('Mais de 3 dias'), color: 'bg-brand' },
  ] as const
  const urgent = active.filter(p => (p.due ?? Infinity) <= 3).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity)).slice(0, 4)
  return <div className="grid gap-5">
    <section aria-label="Indicadores da área" className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
      {metrics.map(item => <button key={item.filter} onClick={() => openList(item.filter)} className={`${card} group grid gap-2 p-4 text-left hover:border-[#90bcb0] sm:p-5`}>
        <span className="flex items-center justify-between gap-2"><span className={`grid size-9 place-items-center rounded-lg ${item.tone}`}><Icon name={item.icon}/></span><Icon name="chevron" size={16} className="text-muted group-hover:text-brand"/></span>
        <span className="text-[31px] leading-none font-extrabold tracking-tight">{item.count}</span>
        <span className="text-sm font-bold">{item.label}</span><span className="text-sm text-muted">{item.helper}</span>
      </button>)}
    </section>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <section className={`${card} p-4 sm:p-5`} aria-labelledby="deadline-overview">
        <h2 id="deadline-overview" className="flex items-center gap-2 text-lg font-extrabold"><Icon name="dashboard" className="text-brand"/>Distribuição dos prazos</h2>
        <p className="mt-1 text-sm text-muted">{withDeadline} na área com prazo</p>
        <ul className="mt-3 grid gap-1">{statuses.map(status => <li key={status.label}><a href={listLink('Todos', status.label)} onClick={e => { e.preventDefault(); openList(status.label) }} className="group grid min-h-11 gap-1.5 rounded-lg px-2 py-2.5 text-sm hover:bg-mist"><span className="flex items-center justify-between gap-2"><span className="font-semibold group-hover:text-deep">{status.label}</span><span className="flex items-center gap-2 font-bold tabular-nums">{status.count}<Icon name="chevron" size={15} className="text-muted"/></span></span><span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-mist"><span className={`block h-full rounded-full ${status.color}`} style={{ width: `${withDeadline ? (status.count / withDeadline) * 100 : 0}%` }}/></span></a></li>)}</ul>
      </section>
      <section className={card} aria-labelledby="urgent-title">
        <div className="border-b border-line px-4 py-4 sm:px-5"><h2 id="urgent-title" className="flex items-center gap-2 text-lg font-extrabold"><Icon name="clock" className="text-brand"/>Prazos prioritários</h2><p className="mt-1 text-sm text-muted">Vencidos e com vencimento até os próximos 3 dias</p></div>
        {urgent.length ? <ul className="divide-y divide-line">{urgent.map(p => <li key={p.id}><a href={`#processos/${p.id}`} onClick={e => { e.preventDefault(); open(p) }} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-mist focus-visible:outline-offset-[-3px] sm:px-5"><span className="min-w-0"><span className="block font-mono text-sm font-bold text-deep">{p.id}</span><span className="text-sm font-bold">{p.subject}</span></span><Deadline process={p}/></a></li>)}</ul> : <p className="p-5 text-sm text-muted">Nenhum prazo prioritário na área.</p>}
      </section>
    </div>
    <section className={`${card} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5`} aria-labelledby="scheduled-title"><div><h2 id="scheduled-title" className="flex items-center gap-2 font-extrabold"><Icon name="history" className="text-brand"/>Retornos programados</h2><p className="mt-1 text-sm text-muted">{count('Com retorno')} {count('Com retorno') === 1 ? 'processo com data combinada' : 'processos com data combinada'} entre áreas. Não altera o prazo do órgão.</p></div><Button icon="chevron" onClick={() => openList('Com retorno')}>Ver retornos</Button></section>
  </div>
}
type Transfer = { targets: string[]; note: string; returnOn: string }
function ProcessComposer({ process, cancel, commit }: { process: Process; cancel: () => void; commit: (value: Transfer) => void }) {
  const [targets, setTargets] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [returnOn, setReturnOn] = useState('')
  const [schedule, setSchedule] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  return <form aria-labelledby="composer-title" className={`${card} mb-5 scroll-mt-4 border-t-2 border-t-brand`} onSubmit={e => { e.preventDefault(); if (targets.length && (!schedule || returnOn)) commit({ targets, note: note.trim(), returnOn: schedule ? returnOn : '' }) }}>
    <div className="border-b border-line px-4 py-4 sm:px-5"><h2 ref={heading} tabIndex={-1} id="composer-title" className="flex items-center gap-2 text-lg font-extrabold outline-none"><Icon name="send" className="text-brand"/>Encaminhar processo</h2><p className="mt-1 text-sm text-muted">Origem: {process.area}</p></div>
    <div className="grid gap-4 p-4 sm:p-5">
      <fieldset><legend className="mb-2 text-sm font-bold">Áreas de destino</legend><div className="grid gap-2 sm:grid-cols-2">{areas.filter(a => !assignedAreas(process).includes(a.code)).map(a => <label key={a.code} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm ${targets.includes(a.code) ? 'border-[#9bcbbf] bg-soft' : 'border-line hover:bg-mist'}`}><input type="checkbox" className="size-4 shrink-0 accent-brand" checked={targets.includes(a.code)} onChange={() => setTargets(old => old.includes(a.code) ? old.filter(code => code !== a.code) : [...old, a.code])}/><span className="min-w-0"><strong className="block wrap-anywhere">{a.code}</strong><span className="text-muted">{a.name}</span></span></label>)}</div></fieldset>
      <label className="text-sm font-bold">Orientação <span className="font-normal text-muted">(opcional · gera despacho)</span><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} className="mt-2 block w-full resize-y rounded-lg border border-line p-3 font-normal" placeholder="Ex.: Conferir as planilhas antes de devolver."/></label>
      <div className="grid gap-1 rounded-lg bg-mist px-3 py-1.5 sm:grid-cols-2"><label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-4 shrink-0 accent-brand" checked={schedule} onChange={e => setSchedule(e.target.checked)}/>Programar retorno</label>{schedule && <label className="pb-2 text-sm font-bold">Data de retorno<input type="date" required min={dateInput(today)} value={returnOn} onChange={e => setReturnOn(e.target.value)} className="mt-1 block min-h-11 w-full max-w-56 rounded-lg border border-line bg-panel px-2 font-normal"/></label>}</div>
    </div>
    <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3 sm:px-5"><Button type="submit" icon="send" tone="primary" disabled={!targets.length || (schedule && !returnOn)}>Encaminhar</Button><Button onClick={cancel}>Cancelar</Button></div>
  </form>
}
const richText = 'liame-text wrap-anywhere [&_b]:font-bold [&_strong]:font-bold [&_div]:min-h-[1em]'
const field = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-sm font-normal'
function cleanMarkup(value: string) {
  const body = new DOMParser().parseFromString(value, 'text/html').body
  const allowed = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'SPAN', 'DIV', 'P', 'BR', 'UL', 'OL', 'LI'])
  for (const el of [...body.querySelectorAll('*')].reverse()) {
    if (!allowed.has(el.tagName)) el.replaceWith(...el.childNodes)
    else {
      const align = el.getAttribute('align') || (el as HTMLElement).style.textAlign
      const format = el.getAttribute('data-format')
      for (const attr of [...el.attributes]) el.removeAttribute(attr.name)
      if (['left', 'center', 'right', 'justify'].includes(align)) (el as HTMLElement).style.textAlign = align
      if (el.tagName === 'OL' && ['decimal', 'alpha', 'roman'].includes(format ?? '')) el.setAttribute('data-format', format!)
      if (['P', 'DIV'].includes(el.tagName) && format === 'heading') el.setAttribute('data-format', format)
    }
  }
  return body.innerHTML
}
function DocumentEditor({ draft, process, change, numberFor, error, save, cancel }: { draft: Draft; process: Process; change: (draft: Draft) => void; numberFor: (kind: Kind) => string; error: string; save: (final: boolean) => void; cancel: () => void }) {
  const text = useRef<HTMLDivElement>(null)
  const selection = useRef<Range | null>(null)
  const [zoom, setZoom] = useState('100')
  useEffect(() => {
    selection.current = null
    if (!text.current) return
    if (draft.html) text.current.innerHTML = draft.html
    else text.current.textContent = draft.body
  }, [draft.kind])
  const sync = () => { if (text.current) change({ ...draft, body: text.current.innerText, html: cleanMarkup(text.current.innerHTML) }) }
  function remember() {
    const active = window.getSelection()
    if (active?.rangeCount && text.current?.contains(active.getRangeAt(0).commonAncestorContainer)) selection.current = active.getRangeAt(0).cloneRange()
  }
  function format(cmd: string, value?: string) {
    const editor = text.current
    if (!editor) return
    editor.focus()
    const active = window.getSelection()
    if (selection.current && editor.contains(selection.current.commonAncestorContainer)) { active?.removeAllRanges(); active?.addRange(selection.current) }
    const closest = (selector: string) => {
      const node = active?.anchorNode
      const found = (node?.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement)?.closest(selector)
      return found && editor.contains(found) && found !== editor ? found : undefined
    }
    if (cmd === 'listStyle') {
      if (!closest('ol')) document.execCommand('insertOrderedList')
      closest('ol')?.setAttribute('data-format', value ?? 'decimal')
    } else if (cmd === 'paragraphStyle') {
      if (!closest('p,div')) document.execCommand('formatBlock', false, 'p')
      const block = closest('p,div')
      if (value === 'heading') block?.setAttribute('data-format', 'heading')
      else block?.removeAttribute('data-format')
      document.execCommand(value === 'heading' ? 'justifyCenter' : value ?? 'justifyLeft')
    } else document.execCommand(cmd, false, value)
    remember()
    sync()
  }
  const kindChoices: Kind[] = ['Ofício', 'Despacho', 'Anexo']
  return <form className={`${card} overflow-hidden`} onSubmit={e => { e.preventDefault(); save(true) }}>
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
      {!draft.n && !draft.reply ? <fieldset><legend className="sr-only">Tipo de documento</legend><div className="flex flex-wrap gap-1.5">{kindChoices.map(kind => <label key={kind} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-sm font-bold focus-within:outline-2 focus-within:outline-brand sm:px-3 ${kind === draft.kind ? 'border-brand bg-soft text-deep' : 'border-line hover:bg-mist'}`}><input type="radio" name="kind" className="sr-only" checked={kind === draft.kind} onChange={() => change({ ...draft, kind, serial: numberFor(kind), recipient: kind === 'Despacho' ? dr01 : process.bucket === 'Recebidos' ? process.origin : '', body: kind === 'Anexo' || draft.kind === 'Anexo' ? '' : draft.body, html: kind === 'Anexo' ? undefined : draft.html })}/><span className="flex items-center gap-1.5"><Icon name={kindIcon(kind)} size={16}/>{kind}</span></label>)}</div></fieldset> : <span className="self-center rounded-md bg-soft px-2.5 py-1.5 text-sm font-bold text-deep">{draft.kind} · {draft.draft ? 'Minuta' : draft.n ? 'Sem assinatura' : 'Novo'}</span>}
      <div className="flex flex-wrap gap-2"><Button icon="arrow" tone="quiet" onClick={cancel}>Voltar</Button>{draft.kind !== 'Anexo' && (!draft.n || draft.draft) && <Button icon="save" onClick={() => save(false)}>Salvar minuta</Button>}<Button type="submit" icon={draft.kind === 'Anexo' ? 'clip' : 'check'} tone="primary">{draft.kind === 'Anexo' ? 'Salvar anexo' : draft.n && !draft.draft ? 'Salvar alterações' : 'Finalizar'}</Button></div>
    </div>
    <div className="bg-desk p-3 sm:p-6">
      <div className="mx-auto max-w-[920px] overflow-hidden rounded-lg border border-line bg-panel">
        {draft.kind !== 'Anexo' && <div role="group" aria-label="Formatação do texto" className="flex flex-wrap items-center gap-1 border-b border-line bg-mist px-2 py-1.5 sm:px-4">
          <select aria-label="Estilo de parágrafo ou lista" value="" onChange={e => { const [cmd, value] = e.target.value.split(':'); if (cmd) format(cmd, value) }} className="min-h-11 max-w-full rounded-md border border-line bg-panel px-2 text-sm font-semibold">
            <option value="" disabled>Estilo de parágrafo</option>
            <optgroup label="Alinhamento"><option value="paragraphStyle:justifyLeft">Alinhado à esquerda</option><option value="paragraphStyle:justifyCenter">Centralizado</option><option value="paragraphStyle:justifyRight">Alinhado à direita</option><option value="paragraphStyle:justifyFull">Justificado</option><option value="paragraphStyle:heading">Título centralizado</option></optgroup>
            <optgroup label="Listas"><option value="listStyle:decimal">Parágrafo numerado (1, 1.1)</option><option value="listStyle:alpha">Alínea (a, b, c)</option><option value="listStyle:roman">Inciso (I, II, III)</option><option value="insertUnorderedList">Marcadores</option></optgroup>
          </select>
          <select aria-label="Zoom da edição" value={zoom} onChange={e => setZoom(e.target.value)} className="min-h-11 rounded-md border border-line bg-panel px-2 text-sm">{['100', '125', '150'].map(v => <option key={v} value={v}>{v}%</option>)}</select>
          {[['bold', 'Negrito'], ['italic', 'Itálico'], ['underline', 'Sublinhar'], ['indent', 'Mais recuo'], ['outdent', 'Menos recuo'], ['undo', 'Desfazer'], ['redo', 'Refazer']].map(([cmd, label]) => <button type="button" key={cmd} onMouseDown={e => e.preventDefault()} onClick={() => format(cmd)} className="min-h-11 rounded-md px-2 text-sm font-bold hover:bg-soft">{label}</button>)}
        </div>}
        <article className="px-4 py-6 sm:px-12 sm:py-8">
          <header className="border-b border-line pb-4 text-center"><span className="mx-auto mb-2 grid size-10 place-items-center rounded-lg bg-soft text-brand"><Icon name="building" size={22}/></span><p className="font-extrabold">{org}</p><p className="text-sm text-muted">Unidade HEAL · {draft.issuer}</p></header>
          <div className="my-5 grid gap-3 text-sm"><div><p><strong>Processo Liame:</strong> {process.id}</p><p><strong>Assunto:</strong> {process.subject}</p></div>{draft.kind !== 'Anexo' && <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <label className="font-bold">{draft.kind === 'Ofício' ? 'Ente / área destinatária' : 'Área destinatária'}{draft.kind === 'Ofício' ? <input list="entes-destinatarios" value={draft.recipient} onChange={e => change({ ...draft, recipient: e.target.value })} className={field} placeholder="Selecione ou digite a área do ente"/> : <select value={draft.recipient} onChange={e => change({ ...draft, recipient: e.target.value })} className={field}>{Array.from(new Set([draft.recipient, ...areas.map(a => a.code)])).map(a => <option key={a}>{a}</option>)}</select>}</label>
            <label className="font-bold">{draft.kind === 'Ofício' ? 'Número do ofício' : 'Número do despacho'}<input value={draft.serial} readOnly={draft.kind === 'Despacho'} maxLength={13} placeholder="001/2026" onChange={e => change({ ...draft, serial: e.target.value })} className={`${field} ${draft.kind === 'Despacho' ? 'bg-mist text-muted' : ''}`}/>{draft.kind === 'Despacho' && <span className="mt-1 block font-normal text-muted">Automático · {shortArea(draft.issuer)}</span>}</label>
          </div>}</div>
          <datalist id="entes-destinatarios">{externalUnits.map(unit => <option key={unit} value={unit}/>)}</datalist>
          <h2 className="my-5 text-center text-lg font-extrabold">{draft.kind === 'Anexo' ? 'Anexo ao processo' : `${draft.kind} nº ${draft.serial}`}</h2>
          {draft.kind === 'Anexo' ? <div className="grid gap-3"><label className="text-sm font-bold">Arquivo<input type="file" onChange={e => { const file = e.target.files?.[0]; if (file) change({ ...draft, file }) }} className={`${field} py-2 file:mr-2 file:font-bold`}/></label>{draft.file && <p className="text-sm font-semibold text-deep wrap-anywhere">{draft.file.name}</p>}<label className="text-sm font-bold">Descrição (opcional)<input value={draft.body} onChange={e => change({ ...draft, body: e.target.value })} className={field}/></label></div> : <><p id="document-body-label" className="mb-1 text-sm font-bold">Texto do documento</p><div key={draft.kind} ref={text} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="document-body-label" aria-invalid={Boolean(error)} onBlur={remember} onSelect={remember} onInput={() => { remember(); sync() }} onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); remember(); sync() }} style={{ fontSize: `${Number(zoom) / 100}rem` }} className={`${richText} min-h-48 whitespace-pre-wrap rounded-md border border-line px-3 py-3 leading-relaxed outline-brand sm:min-h-64`}/></>}
          {error && <p role="alert" className="mt-3 rounded-md bg-[#fce9e7] p-2 text-sm font-bold text-[#a1221a]">{error}</p>}
          <footer className="mt-6 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-sm text-muted"><span>{longDate(today)}</span><span>{draft.kind !== 'Anexo' ? `${me} · Sem assinatura` : process.id}</span></footer>
        </article>
      </div>
    </div>
  </form>
}
export default function App() {
  const [records, setRecords] = useState(seed)
  const [route, setRoute] = useState(readRoute)
  const { view, id } = route
  const process = records.find(p => p.id === id)
  const [selected, setSelected] = useState<number>()
  const [{ box, quick }, setList] = useState(readList)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<Mode>('ready')
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState<Draft>({ kind: 'Ofício', title: '', serial: '', body: '', issuer: gemod, recipient: dr01 })
  const [dark, setDark] = useState(() => window.localStorage.getItem('liame-theme') === 'dark')
  const [mailDoc, setMailDoc] = useState<Doc>()
  const [email, setEmail] = useState('')
  const [mailMessage, setMailMessage] = useState('')
  const [protocolMode, setProtocolMode] = useState<'existing' | 'new'>('existing')
  const [protocolNumber, setProtocolNumber] = useState('')
  const [action, setAction] = useState<'Atribuir' | null>(null)
  const [composer, setComposer] = useState(false)
  const [choice, setChoice] = useState('')
  const [editorError, setEditorError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const reader = useRef<HTMLDialogElement>(null)
  const activity = useRef<HTMLDialogElement>(null)
  const newProcess = useRef<HTMLDialogElement>(null)
  const shareDialog = useRef<HTMLDialogElement>(null)
  const mailDialog = useRef<HTMLDialogElement>(null)
  const processActions = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const doc = process?.docs.find(d => d.n === selected) ?? process?.docs.at(-1)
  const loading = useRef<number | undefined>(undefined)
  useEffect(() => {
    const sync = () => {
      const next = readRoute()
      setRoute(next)
      if (next.view === 'list') setList(readList())
      setSelected(undefined)
      setComposer(false)
      setMode('ready')
      window.clearTimeout(loading.current)
    }
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); window.clearTimeout(loading.current) }
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (action) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [action])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    window.localStorage.setItem('liame-theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    if (mailDoc) mailDialog.current?.showModal()
  }, [mailDoc])
  function go(next: View, nextId = id, listUrl = listLink(box, quick)) {
    window.clearTimeout(loading.current)
    setMode('ready')
    setComposer(false)
    setRoute({ view: next, id: nextId })
    const hash = next === 'dashboard' ? '#controle' : next === 'list' ? listUrl : `#processos/${nextId}`
    if (next !== 'editor' && window.location.hash !== hash) window.history.pushState(null, '', hash)
    window.scrollTo(0, 0)
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }))
  }
  function openList(nextFilter: Filter) {
    const nextBox = boxTabs.find(item => item.label === nextFilter)?.label ?? 'Todos'
    const nextQuick = quickFilters.find(item => item.label === nextFilter)?.label
    setList({ box: nextBox, quick: nextQuick })
    setQuery('')
    go('list', id, listLink(nextBox, nextQuick))
  }
  function changeList(nextBox: Box, nextQuick?: Quick) {
    setList({ box: nextBox, quick: nextQuick })
    const hash = listLink(nextBox, nextQuick)
    if (window.location.hash !== hash) window.history.pushState(null, '', hash)
    previewMode('ready')
  }
  function update(values: Partial<Process>, label: string, detail: string) {
    if (!process) return
    setRecords(previous => previous.map(p => p.id === process.id ? { ...p, ...values, events: [{ label, detail, date: new Date() }, ...p.events] } : p))
  }
  function open(p: Process) {
    if (p.fresh) setRecords(previous => previous.map(row => row.id !== p.id ? row : { ...row, fresh: false, events: [{ label: 'Recebimento registrado', detail: `${me} · ${p.area}`, date: new Date() }, ...row.events] }))
    setSelected(undefined)
    go('process', p.id)
  }
  function startEditor(reply = false, existing?: Doc) {
    if (!process || existing?.signed || existing?.original) return
    const serial = nextSerial(records, existing?.kind ?? 'Ofício', existing?.issuer ?? gemod)
    setDraft(existing ? { ...existing, serial: serialOf(existing) ?? serial, reply: reply || existing.reply, composeMail: reply } : { kind: 'Ofício', title: '', body: '', serial, issuer: gemod, recipient: process.bucket === 'Recebidos' ? process.origin : '', reply, composeMail: reply })
    setEditorError('')
    go('editor')
  }
  function save(final: boolean) {
    if (!process) return
    if (draft.kind === 'Anexo' && !draft.file) { setEditorError('Selecione o arquivo do anexo.'); return }
    if (final && draft.kind !== 'Anexo' && (!draft.body.trim() || !draft.recipient.trim())) { setEditorError('Preencha o destinatário e o texto do documento.'); return }
    const n = draft.n ?? (process.docs.at(-1)?.n ?? 0) + 1
    const serial = draft.serial.trim()
    if (draft.kind !== 'Anexo') {
      if (!/^\d{1,8}\/\d{4}$/.test(serial) || !Number(serial.split('/')[0])) { setEditorError('Use um número positivo seguido do ano, no formato 001/AAAA.'); return }
      const canonical = (value: string) => value.replace(/^0+(?=\d)/, '')
      if (records.some(p => p.docs.some(d => (p.id !== process.id || d.n !== n) && !d.original && d.issuer === draft.issuer && d.kind === draft.kind && canonical(serialOf(d) ?? '') === canonical(serial)))) { setEditorError('Este número já está em uso para esse tipo de documento na área emissora.'); return }
    }
    const title = draft.kind === 'Anexo' ? draft.file!.name : `${draft.kind} nº ${serial}`
    const saved: Doc = { n, kind: draft.kind, title, body: draft.body.trim(), html: draft.kind !== 'Anexo' ? draft.html : undefined, file: draft.kind === 'Anexo' ? draft.file : undefined, serial: draft.kind === 'Anexo' ? undefined : serial, draft: !final, date: process.docs.find(d => d.n === n)?.date ?? new Date(), issuer: draft.issuer, recipient: draft.recipient.trim() || (final ? gemod : ''), reply: draft.reply }
    const docs = [...process.docs.filter(d => d.n !== n), saved].sort((a, b) => a.n - b.n)
    update({ docs }, !final ? 'Minuta salva' : draft.n && !draft.draft ? 'Documento atualizado' : 'Documento incluído', `${title} · ${me}`)
    setSelected(n)
    setNotice(final ? 'Documento salvo.' : 'Minuta salva.')
    go('process')
    if (draft.composeMail && final) emailOficio(saved)
  }
  function emailOficio(official: Doc) {
    setEmail('')
    setProtocolMode(process?.bucket === 'Recebidos' ? 'existing' : 'new')
    setProtocolNumber('')
    setMailMessage('')
    setMailDoc(official)
  }
  function externalResponse() {
    if (!process) return
    const pending = [...process.docs].reverse().find(d => d.kind === 'Ofício' && !d.original && d.draft && d.reply)
    startEditor(true, pending)
  }
  function submitMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mailDoc || (protocolMode === 'existing' && !protocolNumber.trim())) return
    update({}, 'Envio de ofício simulado', `${mailDoc.title} · ${mailDoc.recipient} · ${email.trim()} · ${protocolInstruction}`)
    mailDialog.current?.close()
    setNotice('Simulação registrada no andamento. Nenhum e-mail foi enviado.')
  }
  function submitNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const subject = String(values.get('subject') ?? '').trim()
    if (!subject) { form.querySelector('input')?.focus(); return }
    const next = Math.max(...records.map(p => Number(p.id.split('.').at(-1)))) + 1
    const created: Process = { id: number(next), subject, origin: gemod, area: gemod, bucket: 'Gerados', fresh: false, owner: me, docs: [], events: [{ label: 'Processo iniciado', detail: `${me} · ${gemod}`, date: new Date() }] }
    setRecords(old => [...old, created])
    newProcess.current?.close()
    form.reset()
    setList({ box: 'Gerados', quick: undefined })
    open(created)
    setNotice('Processo iniciado em Gerados.')
  }
  function submitAction(event: FormEvent) {
    event.preventDefault()
    if (!action || !choice) return
    update({ owner: choice }, 'Responsável atribuído', `${choice} · ${process?.area}`)
    setNotice('Responsável atualizado.')
    setAction(null)
  }
  function closeComposer() {
    setComposer(false)
    processActions.current?.querySelector<HTMLButtonElement>('[data-action="send"] button')?.focus()
  }
  function commitComposer({ targets, note, returnOn }: Transfer) {
    if (!process || process.done || !targets.length || !assignedAreas(process).includes(gemod)) return
    const n = (process.docs.at(-1)?.n ?? 0) + 1
    const date = new Date()
    const serial = nextSerial(records, 'Despacho', gemod)
    const title = `Despacho nº ${serial}`
    const added: Doc = { n, kind: 'Despacho', serial, title, body: note, date, issuer: gemod, recipient: targets.join(' · ') }
    const events: Entry[] = []
    events.push({ label: 'Processo enviado', detail: `${gemod} → ${targets.join(', ')}${returnOn ? ` · Retorno em ${returnLabel(returnOn)}` : ''}`, date, from: gemod, to: targets })
    if (note) events.push({ label: 'Despacho incluído', detail: `${title} · ${me}`, date })
    const nextAreas = [...new Set([...targets, ...assignedAreas(process).filter(a => a !== gemod)])]
    setRecords(old => old.map(p => p.id !== process.id ? p : { ...p, area: nextAreas[0], parallel: nextAreas.slice(1), owner: '', returnOn: returnOn || undefined, docs: note ? [...p.docs, added] : p.docs, events: [...events, ...p.events] }))
    if (note) setSelected(n)
    setNotice(targets.length ? `Encaminhado para ${targets.length} ${targets.length === 1 ? 'área' : 'áreas'}${returnOn ? ' com retorno programado' : ''}.` : 'Despacho registrado no processo.')
    openList('Encaminhados')
  }
  function processUrl() {
    const url = new URL(window.location.href)
    url.hash = `processos/${id}`
    return url.href
  }
  async function copy() {
    try { await navigator.clipboard.writeText(processUrl()); setNotice('Link copiado.') }
    catch { setNotice('Não foi possível copiar. Use o endereço da página para compartilhar.') }
  }
  function previewMode(next: Mode) {
    window.clearTimeout(loading.current)
    setMode(next)
  }
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const matchingQuery = records.filter(p => normalize(`${p.id} ${p.subject} ${p.origin} ${p.docs.map(d => d.title).join(' ')}`).includes(normalize(query.trim())))
  const inBox = matchingQuery.filter(p => matchesFilter(p, box))
  const visible = inBox.filter(p => !quick || matchesFilter(p, quick)).sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)) || (a.due ?? Infinity) - (b.due ?? Infinity))
  function retry() { setMode('loading'); loading.current = window.setTimeout(() => setMode('ready'), 450) }
  function resetList() { setQuery(''); changeList(quick || query ? box : 'Todos') }
  const screen = (mode === 'ready' ? undefined : mode)
  const original = process?.docs.find(d => d.original && d.kind === 'Ofício')
  const requestSummary = original?.body.split('\n\n')[0]
  const actionable = Boolean(process && !process.done && assignedAreas(process).includes(gemod) && !screen)
  const canSendDoc = actionable && doc?.kind === 'Ofício' && !doc.original && !doc.draft && Boolean(doc.recipient.trim() && serialOf(doc))
  const protocolInstruction = protocolMode === 'new' ? 'Abrir novo processo' : `Incluir no processo nº ${protocolNumber.trim() || '…'}`
  const outgoingSubject = mailDoc ? `${mailDoc.title} — ${protocolInstruction}` : ''
  const outgoingMessage = mailDoc ? `À ${mailDoc.recipient},\n\n${protocolMode === 'new' ? 'Solicitamos a abertura de novo processo para o ofício em anexo.' : `Solicitamos a inclusão do ofício em anexo no processo nº ${protocolNumber.trim() || '…'}.`}${mailMessage.trim() ? `\n\n${mailMessage.trim()}` : ''}\n\nAtenciosamente,\n${me}` : ''
  return <div className="min-h-screen lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
    <aside className="flex flex-col bg-[#102822] text-white lg:sticky lg:top-0 lg:h-screen">
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 lg:border-b lg:border-white/10 lg:px-6 lg:py-[21px]">
        <a href="#controle" onClick={e => { e.preventDefault(); go('dashboard') }} className="inline-flex min-h-11 items-center gap-2.5 rounded-lg"><span className="grid size-9 place-items-center rounded-[10px] bg-[#176457]"><Logo/></span><span className="text-[25px] font-extrabold tracking-[-.055em]">Liame</span></a>
        <span className="rounded-md border border-[#416a60] px-2 py-1 text-xs font-bold text-[#d4e9e3] lg:hidden">Demonstração</span>
      </div>
      <div className="px-3 pb-3 lg:px-3.5 lg:pt-6">
        <p className="mb-2 hidden px-2.5 text-xs font-bold tracking-[.14em] text-[#b5d0c8] lg:block">ESPAÇO DE TRABALHO</p>
        <nav aria-label="Navegação principal" className="flex flex-wrap gap-2 lg:grid lg:gap-1">
          <a href="#controle" aria-current={view === 'dashboard' ? 'page' : undefined} onClick={e => { e.preventDefault(); go('dashboard') }} className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold ${view === 'dashboard' ? 'bg-[#20574b] text-white' : 'text-[#d7e7e3] hover:bg-[#1c4037]'}`}><Icon name="dashboard"/>Controle de Processos</a>
          <a href={listLink(box, quick)} aria-current={view === 'list' ? 'page' : view !== 'dashboard' ? 'location' : undefined} onClick={e => { e.preventDefault(); go('list') }} className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold ${view !== 'dashboard' ? 'bg-[#20574b] text-white' : 'text-[#d7e7e3] hover:bg-[#1c4037]'}`}><Icon name="inbox"/>Caixa de processos</a>
        </nav>
      </div>
      <div className="mt-auto hidden p-3.5 lg:block">
        <div className="rounded-lg border border-[#38554d] bg-[#19342d] p-3.5"><div className="flex items-center gap-2 text-sm font-bold"><Icon name="building" size={17} className="text-[#81d6c3]"/>Unidade HEAL</div><p className="mt-1.5 text-sm text-[#bbd5cd]">{gemod}</p></div>
        <div className="mt-4 flex items-center gap-2 px-1 text-xs font-semibold text-[#bbd5cd]"><span className="size-2 rounded-full bg-[#76d6bc]"/>Demonstração · Dados fictícios</div>
      </div>
    </aside>
    <div className="min-w-0">
      <header className="flex min-h-[68px] items-center justify-between gap-3 border-b border-line bg-panel px-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3"><span className="hidden size-10 shrink-0 place-items-center rounded-lg bg-soft text-brand sm:grid"><Icon name="building"/></span><div><p className="text-sm font-bold leading-snug">{org}</p><p className="mt-0.5 text-sm text-muted">Unidade HEAL</p></div></div>
        <div className="flex shrink-0 items-center gap-2.5"><Button icon={dark ? 'sun' : 'moon'} tone="quiet" onClick={() => setDark(!dark)}>{dark ? 'Modo claro' : 'Modo escuro'}</Button><div className="hidden text-right sm:block"><p className="text-sm font-bold">{me}</p><p className="text-sm text-muted">Gestão de processos</p></div><span className="hidden size-10 place-items-center rounded-full bg-soft text-sm font-extrabold text-deep sm:grid" aria-label={me}>CM</span></div>
      </header>
      <main ref={main} tabIndex={-1} className="mx-auto max-w-[1560px] px-4 pt-3 pb-8 outline-none sm:px-8 sm:pt-4">
        <nav aria-label="Localização" className="mb-2 flex min-h-11 flex-wrap items-center gap-1.5 text-sm text-muted sm:gap-2">
          {view === 'list' || view === 'dashboard' ? <span className="font-semibold">Espaço de trabalho</span> : <a href={listLink(box, quick)} onClick={e => { e.preventDefault(); go('list') }} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-deep hover:underline"><Icon name="arrow" size={16}/>Caixa de processos</a>}
          <Icon name="chevron" size={14}/><span className="font-semibold text-ink" aria-current={view === 'editor' ? undefined : 'page'}>{view === 'dashboard' ? 'Controle de Processos' : view === 'list' ? 'Caixa de processos' : id}</span>
          {view === 'editor' && <><Icon name="chevron" size={14}/><span aria-current="page">Novo documento</span></>}
        </nav>
        {view === 'dashboard' ? <>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><p className="mb-2 text-xs font-extrabold tracking-[.15em] text-brand">{gemod} · VISÃO DA ÁREA</p><h1 className="text-[28px] leading-tight font-extrabold tracking-[-.035em] sm:text-[34px]">Controle de Processos</h1><p className="mt-2 text-sm text-muted">Indicadores da caixa de entrada, prazos e responsabilidades da sua área.</p></div><Button icon="inbox" tone="primary" onClick={() => openList('Entrada')}>Abrir caixa de entrada</Button></div>
          {screen ? <StatePanel mode={screen} view={view} reset={screen === 'error' ? retry : () => setMode('ready')} add={() => openList('Entrada')}/> : <AreaDashboard records={records} openList={openList} open={open}/>}
        </> : view === 'list' ? <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-[28px] leading-tight font-extrabold tracking-[-.035em] sm:text-[34px]">Caixa de processos</h1><Button icon="plus" tone="primary" onClick={() => newProcess.current?.showModal()}>Iniciar processo</Button></div>
          <section className={`${card} mb-4`} aria-label="Filtros de processos">
            <nav aria-label="Caixas de processos" className="grid grid-cols-2 gap-1 rounded-t-xl border-b border-line bg-mist p-1.5 sm:flex sm:flex-wrap sm:gap-2 sm:px-3">
              {boxTabs.map(tab => <a key={tab.key} href={listLink(tab.label)} aria-current={box === tab.label ? 'page' : undefined} onClick={e => { e.preventDefault(); changeList(tab.label) }} className={`${control} justify-start px-2 sm:px-3.5 ${box === tab.label ? 'bg-panel text-deep shadow-sm ring-1 ring-inset ring-line' : 'text-muted hover:bg-panel'}`}><Icon name={tab.icon} size={17}/><span>{tab.label}</span><span className="rounded-md bg-soft px-1.5 py-0.5 text-xs font-bold text-deep">{records.filter(p => matchesFilter(p, tab.label)).length}</span></a>)}
            </nav>
            <div className="grid gap-3 p-3 sm:p-4">
              <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-muted focus-within:ring-2 focus-within:ring-brand"><Icon name="search"/><span className="sr-only">Buscar processos na caixa selecionada</span><input type="search" value={query} onChange={e => { setQuery(e.target.value); previewMode('ready') }} className="min-h-11 min-w-0 flex-1 text-sm text-ink outline-none focus-visible:outline-none" placeholder="Buscar por número, ofício ou assunto"/></label>
              <div aria-label="Filtros rápidos" role="group" className="flex flex-wrap items-center gap-2"><span className="mr-1 text-sm font-bold text-muted">Filtrar por</span>{quickFilters.map(item => <button key={item.key} type="button" aria-pressed={quick === item.label} onClick={() => changeList(box, quick === item.label ? undefined : item.label)} className={`${control} border ${quick === item.label ? 'border-[#9bcbbf] bg-soft text-deep' : 'border-line text-muted hover:bg-mist'}`}><Icon name={item.icon} size={16}/>{item.label}<span className="rounded-md bg-mist px-1.5 py-0.5 text-xs font-bold text-muted">{inBox.filter(p => matchesFilter(p, item.label)).length}</span></button>)}</div>
            </div>
          </section>
          {screen || !visible.length ? <StatePanel mode={screen ?? 'empty'} view={view} reset={screen === 'error' ? retry : resetList} add={resetList}/> : <section className={`${card} overflow-hidden`} aria-label="Resultados da caixa">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3 sm:px-5"><h2 className="font-extrabold">{quick ?? box}</h2><span role="status" className="rounded-md bg-mist px-2 py-1 text-sm font-bold text-muted">{visible.length} {visible.length === 1 ? 'processo' : 'processos'}</span></div>
            <ul className="divide-y divide-line">{visible.map(p => <li key={p.id}><a href={`#processos/${p.id}`} onClick={e => { e.preventDefault(); open(p) }} className="grid gap-3 px-4 py-4 hover:bg-mist focus-visible:outline-offset-[-3px] sm:grid-cols-[minmax(0,1fr)_auto_18px] sm:items-center sm:px-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,0.85fr)_10rem_18px]">
              <div className="min-w-0"><div className="mb-1 flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-bold text-deep">{p.id}</span>{p.fresh && <span className="rounded-md bg-soft px-2 py-1 text-xs font-bold text-deep">Novo na área</span>}</div><h3 className="font-bold wrap-anywhere">{p.subject}</h3>{p.bucket === 'Recebidos' && <p className="mt-1 text-sm text-muted wrap-anywhere">Recebido de <strong className="font-semibold">{p.origin}</strong></p>}</div>
              <div className="row-start-2 grid gap-1 text-sm text-muted sm:col-start-1 xl:col-start-2 xl:row-start-1">{!assignedAreas(p).includes(gemod) && <span className="inline-flex max-w-full items-start gap-1.5 wrap-anywhere"><Icon name="send" size={15} className="mt-0.5"/><span>Com <strong>{assignedAreas(p).map(shortArea).join(', ')}</strong></span></span>}{assignedAreas(p).includes(gemod) && <span className="inline-flex items-center gap-1.5"><Icon name="user" size={15}/>{p.owner || 'Sem responsável'}</span>}{p.returnOn && <span className="inline-flex items-center gap-1.5 font-semibold text-deep"><Icon name="history" size={15}/>Retorno em {returnLabel(p.returnOn)}</span>}</div>
              <div className="grid w-fit gap-1 sm:col-start-2 sm:row-start-1 sm:justify-self-end sm:justify-items-end xl:col-start-3"><Deadline process={p}/>{p.due !== undefined && <span className="text-sm text-muted">{dateLabel(dateAt(p.due))}</span>}</div><Icon name="chevron" className="hidden text-muted sm:col-start-3 sm:row-start-1 sm:block xl:col-start-4"/>
            </a></li>)}</ul>
          </section>}
        </> : !process ? <>
          <h1 className="mb-5 text-3xl font-extrabold">Processo não encontrado</h1><StatePanel mode="error" view="process" reset={() => go('list')} add={() => go('list')}/>
        </> : view === 'editor' ? <>
          <h1 className="mb-4 text-[28px] font-extrabold tracking-[-.035em]">{draft.n ? 'Editar documento' : draft.reply ? 'Preparar Ofício para o ente' : 'Incluir documento'}</h1>
          {screen ? <StatePanel mode={screen} view={view} reset={retry} add={() => startEditor()}/> : <DocumentEditor draft={draft} process={process} change={next => { setDraft(next); if (editorError) setEditorError('') }} numberFor={kind => nextSerial(records, kind, draft.issuer)} error={editorError} save={save} cancel={() => go('process')}/>}
        </> : <>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <div className="min-w-0"><div className="mb-2.5 flex flex-wrap items-center gap-2.5"><span className="font-mono text-sm font-bold text-brand">{process.id}</span><span className="inline-flex items-center gap-1.5 rounded-md bg-soft px-2 py-1 text-xs font-bold text-deep"><span className="size-1.5 rounded-full bg-brand"/>{process.done ? 'Concluído' : 'Em tramitação'}</span></div><h1 className="text-[27px] leading-[1.15] font-extrabold tracking-[-.04em] sm:text-[34px]">{process.subject}</h1></div>
            <Button icon="share" onClick={() => shareDialog.current?.showModal()}>Compartilhar</Button>
          </div>
          <section aria-labelledby="request-title" className={`${card} mb-4 overflow-hidden`}>
            <div className={`grid gap-3 border-l-4 border-brand p-3.5 sm:px-5 ${original ? 'lg:grid-cols-[minmax(0,1fr)_16rem]' : ''}`}>
              {original ? <div className="min-w-0">
                <p className="mb-1.5 flex items-center gap-2 text-sm font-bold text-deep"><Icon name="building" size={17}/>Recebido de {process.origin}</p>
                <h2 id="request-title" className="text-lg font-extrabold">O que o órgão pede</h2>
                {requestSummary && <p className="mt-1.5 max-w-[75ch] text-sm leading-relaxed text-muted">{requestSummary}</p>}
                {original && !screen && <button type="button" onClick={() => { setSelected(original.n); requestAnimationFrame(() => document.getElementById('document-view')?.focus()) }} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-deep hover:underline"><Icon name="file" size={16}/>Ler ofício recebido<Icon name="chevron" size={15}/></button>}
              </div> : <h2 id="request-title" className="sr-only">Dados da tramitação</h2>}
              {(original || process.due !== undefined || process.returnOn) && <div className={`grid content-start gap-3 text-sm ${original ? 'rounded-lg bg-mist p-3.5' : ''}`}>
                {process.due !== undefined && <div><p className="mb-1 flex items-center gap-2 font-bold"><Icon name="clock" size={16} className="text-brand"/>{original ? 'Prazo do ente' : 'Prazo do processo'}</p><div className="flex flex-wrap items-center gap-2"><span className="font-bold">{dateLabel(dateAt(process.due))}</span>{!process.done && <Deadline process={process}/>}</div></div>}
                {process.returnOn && <p className="flex items-center gap-2 font-bold text-deep"><Icon name="history" size={16}/>Retorno em {returnLabel(process.returnOn)}</p>}
                {process.due === undefined && !process.returnOn && <span className="text-muted">Sem prazo definido</span>}
              </div>}
              {!original && process.due === undefined && !process.returnOn && <span className="text-sm text-muted">Demanda interna</span>}
            </div>
            <div className="flex flex-wrap items-start gap-x-6 gap-y-2 border-t border-line px-4 py-3 text-sm sm:px-5"><span className="flex min-w-0 flex-wrap items-center gap-2 text-muted"><Icon name="folder" size={16}/> {assignedAreas(process).length === 1 ? 'Área atual' : 'Áreas atuais'} {assignedAreas(process).map(area => <strong key={area} className="rounded-md bg-mist px-2 py-0.5 text-ink wrap-anywhere">{area}</strong>)}</span><span className="flex flex-wrap items-center gap-2 text-muted"><Icon name="user" size={16}/>Responsável <strong className="text-ink">{process.owner || 'Sem responsável'}</strong></span></div>
          </section>
          <div ref={processActions} role="group" aria-label="Ações do processo" className="mb-5 flex flex-wrap gap-2">
            {actionable && <><Button icon="plus" tone="primary" onClick={() => startEditor()}>Incluir documento</Button><span data-action="send"><Button icon="send" expanded={composer} onClick={() => composer ? closeComposer() : setComposer(true)}>Encaminhar</Button></span><Button icon="mail" onClick={externalResponse}>{original ? 'Responder ao ente' : 'Enviar ofício ao ente'}</Button><Button icon="assign" onClick={() => { setChoice(process.owner || me); setAction('Atribuir') }}>Atribuir</Button></>}
            {!screen && assignedAreas(process).includes(gemod) && <Button icon={process.done ? 'history' : 'check'} onClick={() => { if (composer) closeComposer(); update({ done: !process.done }, process.done ? 'Processo reaberto' : 'Processo concluído na área', `${me} · ${process.area}`); setNotice(process.done ? 'Processo reaberto.' : 'Processo concluído.') }}>{process.done ? 'Reabrir' : 'Concluir'}</Button>}
            {!screen && <Button icon="history" onClick={() => activity.current?.showModal()}>Andamento</Button>}
          </div>
          {screen ? <StatePanel mode={screen} view={view} reset={retry} add={() => startEditor()}/> : <>
            {composer && <ProcessComposer key={process.id} process={process} cancel={closeComposer} commit={commitComposer}/>}
            <div className="grid items-start gap-4 md:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)]">
              <DocumentTree process={process} current={doc} select={setSelected}/>
              <div className="min-w-0 scroll-mt-4 outline-none" id="document-view" tabIndex={-1}>{doc ? <DocumentPreview doc={doc} process={process} edit={assignedAreas(process).includes(gemod) ? () => startEditor(false, doc) : undefined} expand={() => reader.current?.showModal()} send={canSendDoc ? () => emailOficio(doc) : undefined}/> : actionable ? <StatePanel mode="empty" view={view} reset={retry} add={() => startEditor()}/> : <p className={`${card} p-5 text-sm text-muted`}>Nenhum documento neste processo.</p>}</div>
            </div>
            <dialog ref={activity} aria-labelledby="history-title" className="fixed inset-y-0 right-0 left-auto my-auto h-dvh max-h-dvh w-full max-w-xl overflow-y-auto border-l border-line bg-panel text-ink shadow-2xl backdrop:bg-[#102822]/55">
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-3"><h2 id="history-title" className="flex items-center gap-2 font-extrabold"><Icon name="history" className="text-brand"/>Andamento do processo</h2><Button icon="close" onClick={() => activity.current?.close()}>Fechar</Button></div>
              <ol className="p-5">{process.events.map((entry, i) => <li key={`${entry.label}-${i}`} className="relative ml-2 flex flex-wrap justify-between gap-x-4 gap-y-1 border-l border-line pb-4 pl-5 last:border-transparent last:pb-0"><span aria-hidden="true" className="absolute top-1.5 left-[-5px] size-[9px] rounded-full bg-brand"/><div className="min-w-0"><p className="text-sm font-bold">{entry.label}</p><p className="mt-0.5 text-sm text-muted wrap-anywhere">{entry.detail}</p></div><time className="text-sm text-muted" dateTime={entry.date.toISOString()}>{dateLabel(entry.date)}</time></li>)}</ol>
            </dialog>
          </>}
        </>}
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-x-4 rounded-lg border-t border-line pt-2 text-sm text-muted">
          <p>Dados fictícios · Alterações apenas nesta sessão</p>
          <label className="flex min-h-11 flex-wrap items-center gap-x-2"><Icon name="help" size={16}/> Estado de demonstração <select value={mode} onChange={e => previewMode(e.target.value as Mode)} className="min-h-11 rounded-lg px-2 font-semibold text-deep"><option value="ready">Padrão</option><option value="loading">Carregando</option><option value="empty">Vazio</option><option value="error">Erro</option></select></label>
        </footer>
      </main>
    </div>
    <dialog ref={dialog} aria-labelledby="action-title" onClose={() => setAction(null)} onCancel={() => setAction(null)} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-panel p-5 text-ink shadow-xl backdrop:bg-[#102822]/55">
      <form onSubmit={submitAction}><h2 id="action-title" className="text-xl font-extrabold">Atribuir responsável</h2><label className="mt-4 block text-sm font-bold">Responsável<select autoFocus required value={choice} onChange={e => setChoice(e.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-line px-2 font-normal">{[me, 'Marina Lopes', 'Roberto Lima'].map(option => <option key={option}>{option}</option>)}</select></label><div className="mt-5 flex flex-wrap gap-2"><Button type="submit" tone="primary" icon="assign">Atribuir</Button><Button onClick={() => setAction(null)}>Cancelar</Button></div></form>
    </dialog>
    {view === 'process' && doc && process && <dialog ref={reader} aria-labelledby="reader-title" className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-[1100px] overflow-y-auto rounded-xl border border-line bg-mist text-ink shadow-xl backdrop:bg-[#102822]/55"><div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2"><h2 id="reader-title" className="font-extrabold">Leitura ampliada</h2><Button icon="close" onClick={() => reader.current?.close()}>Fechar</Button></div><DocumentPreview doc={doc} process={process}/></dialog>}
    <dialog ref={newProcess} aria-labelledby="new-title" className={modal}><form onSubmit={submitNew} className="grid gap-3"><h2 id="new-title" className="text-xl font-extrabold">Iniciar processo</h2><label className="text-sm font-bold">Assunto<input autoFocus required name="subject" maxLength={180} className={field}/></label><div className="flex flex-wrap gap-2"><Button type="submit" icon="plus" tone="primary">Iniciar processo</Button><Button onClick={() => newProcess.current?.close()}>Cancelar</Button></div></form></dialog>
    <dialog ref={shareDialog} aria-labelledby="share-title" className={modal}><h2 id="share-title" className="text-xl font-extrabold">Compartilhar processo</h2><p className="mt-2 text-sm text-muted">Compartilha apenas o link, não os documentos. Processos criados na demonstração só abrem nesta sessão.</p><div className="mt-4 flex flex-wrap gap-2"><a href={`https://wa.me/?text=${encodeURIComponent(processUrl())}`} target="_blank" rel="noreferrer" className={`${control} ${buttonStyles.primary}`}><Icon name="share"/>WhatsApp</a><Button icon="link" onClick={() => { shareDialog.current?.close(); void copy() }}>Copiar link</Button><Button onClick={() => shareDialog.current?.close()}>Fechar</Button></div></dialog>
    <dialog ref={mailDialog} aria-labelledby="mail-title" onClose={() => setMailDoc(undefined)} className={`${modal} sm:max-w-xl`}><form className="grid gap-4" onSubmit={submitMail}>
      <div><h2 id="mail-title" className="text-xl font-extrabold">Enviar ofício por e-mail</h2><p className="mt-1 text-sm text-muted wrap-anywhere">Destinatário no ofício: <strong>{mailDoc?.recipient}</strong></p></div>
      <label className="text-sm font-bold">E-mail do protocolo<input autoFocus type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="protocolo@ente.example" className={field}/></label>
      <fieldset><legend className="mb-1.5 text-sm font-bold">Instrução ao protocolo do ente</legend><div className="grid gap-2 sm:grid-cols-2">{([['existing', 'Processo existente'], ['new', 'Novo processo']] as const).map(([value, label]) => <label key={value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${value === protocolMode ? 'border-brand bg-soft text-deep' : 'border-line'}`}><input type="radio" name="protocolMode" value={value} checked={protocolMode === value} onChange={() => setProtocolMode(value)} className="accent-brand"/>{label}</label>)}</div></fieldset>
      {protocolMode === 'existing' && <label className="text-sm font-bold">Número do processo no ente<input required maxLength={80} value={protocolNumber} onChange={e => setProtocolNumber(e.target.value)} className={field} placeholder="Número externo (não é o número Liame)"/></label>}
      <label className="text-sm font-bold">Complemento da mensagem <span className="font-normal text-muted">(opcional)</span><textarea rows={2} value={mailMessage} onChange={e => setMailMessage(e.target.value)} className={`${field} py-2`}/></label>
      <section aria-label="Prévia do e-mail" className="grid gap-2 rounded-lg border border-line bg-mist p-3 text-sm wrap-anywhere"><p><strong>Assunto:</strong> {outgoingSubject}</p><p className="whitespace-pre-wrap">{outgoingMessage}</p><p className="inline-flex items-center gap-2 font-bold"><Icon name="clip" size={16}/>{mailDoc?.title}</p></section>
      <p className="text-sm text-muted">Demonstração: nenhum e-mail real será enviado.</p><div className="flex flex-wrap gap-2"><Button type="submit" icon="mail" tone="primary" disabled={protocolMode === 'existing' && !protocolNumber.trim()}>Simular envio</Button><Button onClick={() => mailDialog.current?.close()}>Cancelar</Button></div>
    </form></dialog>
    <div role="status" className={notice ? 'fixed right-4 bottom-4 left-4 z-10 flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-lg bg-[#10382f] px-4 py-3 text-sm font-semibold text-white shadow-lg sm:left-auto' : 'sr-only'}>{notice && <><Icon name="check"/>{notice}</>}</div>
  </div>
}
