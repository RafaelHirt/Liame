const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  iso = (d) => {
    let t = new Date();
    t.setDate(t.getDate() + d);
    return [
      t.getFullYear(),
      String(t.getMonth() + 1).padStart(2, "0"),
      String(t.getDate()).padStart(2, "0"),
    ].join("-");
  },
  fmt = (s) => s.split("-").reverse().slice(0, 2).join("/"),
  units = ["HEAL", "HNS"],
  areas = ["GEMOD", "Financeiro", "Assistência"],
  people = ["Ana Lima", "João Reis", "Lia Alves"],
  mon = ["Clara Luz", "Rui Dias"],
  opts = (a, v) =>
    a
      .map(
        (x) => "<option " + (x === v ? "selected" : "") + ">" + x + "</option>",
      )
      .join(""),
  key = "liame.v1";
let page = 0,
  unit = "",
  filter = 0,
  q = "",
  data;
function seed() {
  return [
    [
      "Prestação de contas do convênio",
      1,
      1,
      -2,
      "Falta a nota fiscal do fornecedor.",
    ],
    [
      "Plano de aplicação do repasse",
      0,
      0,
      0,
      "A direção precisa validar o orçamento.",
    ],
    [
      "Escala da equipe de enfermagem",
      0,
      2,
      1,
      "Conferir os plantões de sábado.",
    ],
    ["Produção ambulatorial", 1, 2, 2, "Consolidar os atendimentos do mês."],
    ["Aquisição de monitores cardíacos", 0, 1, 5, "Comparar as três cotações."],
    [
      "Revisão das metas assistenciais",
      0,
      0,
      -1,
      "Resposta protocolada.",
      true,
    ],
  ].map(([title, u, a, d, next, done], i) => ({
    title,
    id: 181 - i,
    docs: [
      "Ofício SES nº " + (181 - i) + " · " + title,
      ...(i === 1
        ? ["Nota técnica · Custos e metas consolidados pela GEMOD."]
        : []),
      ...(done ? ["Protocolo DEMO-176"] : []),
    ],
    block:
      i === 1
        ? "Autorizar o orçamento para enviar o plano até o fim do dia."
        : null,
    unit: units[u],
    area: areas[a],
    owner: people[a],
    due: iso(d),
    next,
    done,
    log: [
      "Protocolo recebeu o ofício da SES.",
      "Protocolo → " + units[u] + " / " + areas[a],
      "Direção informada. " + people[a] + " assumiu a demanda.",
      ...(i === 1
        ? [
            "Ana Lima incluiu Nota técnica.",
            "Monitor da Liame solicitou decisão da direção.",
          ]
        : []),
      ...(done ? ["Protocolo DEMO-176 registrado."] : []),
    ],
  }));
}
try {
  data = JSON.parse(localStorage.getItem(key));
} catch {}
data = data || seed();
function go(p) {
  page = p;
  filter = 0;
  q = "";
  render();
}
function stage(x) {
  return x.done
    ? "Concluído"
    : x.block
      ? "Na diretoria"
      : x.pending
        ? "A receber"
        : x.support
          ? "Em consulta"
          : "Em análise";
}
function ref(x) {
  return "PR-" + String(x.id).padStart(4, "0");
}
function address(x) {
  return x.unit + " / " + x.area;
}
function stamp() {
  return new Date().toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function render() {
  $("nav").innerHTML = ["Processos", "Huddle diária", "Diretoria"]
    .map(
      (x, i) =>
        `<button class="${page === i ? "active" : ""}" onclick="go(${i})">${x}</button>`,
    )
    .join("");
  let rows = data.filter((x) => !unit || x.unit === unit),
    open = rows.filter((x) => !x.done),
    late = open.filter((x) => x.due < iso(0)),
    closed = rows.filter((x) => x.done),
    sets = [
      page === 2 ? rows : open,
      late,
      open.filter((x) => x.block),
      closed,
    ];
  $("app").innerHTML =
    `<div class=row><div><small>REDE HORIZONTE &nbsp; / &nbsp; ${unit || "2 UNIDADES"} &nbsp; · &nbsp; ${fmt(iso(0))}</small><h1>${["Gestão de processos", "Huddle diária", "Relatório da diretoria"][page]}</h1></div><select aria-label="Unidade" class=push onchange="unit=this.selectedIndex?this.value:'';go(page)">${opts(["Todas as unidades", ...units], unit)}</select><button onclick="manual()">＋ Novo processo</button><button class=cta onclick="receive()">Simular recebimento</button></div>
${
  page === 1
    ? `<div class=note><b>Monitores da Liame · 10 minutos</b> · ${units
        .filter((u) => !unit || u === unit)
        .map((u) => u + " com " + mon[units.indexOf(u)])
        .join(
          " · ",
        )}<br>Comece pelos atrasos. Abra cada pendência e registre quem vai resolver o bloqueio e até quando.</div>`
    : `<div class=stats>${[page === 2 ? "Total de processos" : "Em andamento", "Em atraso", "Aguardando decisão", "Concluídos"].map((s, i) => `<button class="${i === filter ? "sel" : ""}" onclick="filter=${i};render()">${s}<b class="${["", "red", "amber", "green"][i]}">${sets[i].length}</b></button>`).join("")}</div>`
}
${
  page === 2
    ? units
        .filter((u) => !unit || u === unit)
        .map(
          (u) =>
            `<p class=note><b>${u}</b> · ${open.filter((x) => x.unit === u).length} em aberto · ${late.filter((x) => x.unit === u).length} em atraso · ${open.filter((x) => x.unit === u && x.block).length} aguardando decisão · Monitor da Liame — ${mon[units.indexOf(u)]}</p>`,
        )
        .join("")
    : ""
}
<section><div class="row pad"><h2>${page === 1 ? "Pauta por prazo" : [page === 2 ? "Todos os processos" : "Processos em andamento", "Processos em atraso", "Decisão pendente", "Processos concluídos"][filter]}</h2>${page === 2 ? '<button onclick="window.print()">Imprimir / PDF</button>' : ""}<input id=query class=push type=search placeholder="Buscar processo ou pessoa" value="${esc(q)}" oninput="q=this.value;list()"></div><div class="line head"><span>Processo / Origem</span><span>Unidade</span><span>Responsável</span><span>Prazo</span><span>Etapa</span></div><div id=rows></div></section>
<footer class=row>Dados fictícios · Simulação local, sem envio externo. <button class=push onclick="if(confirm('Restaurar os exemplos e apagar suas alterações locais?')){data=seed();unit='';save()}">Reiniciar demo</button></footer>`;
  window.current = sets[filter];
  list();
}
function list() {
  $("rows").innerHTML =
    current
      .filter((x) =>
        [
          ref(x),
          stage(x),
          x.title,
          x.owner,
          x.area,
          x.number || x.id,
          x.unit,
          x.source || "SES",
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
      )
      .sort(
        (a, b) =>
          (page === 2 && Number(!!b.block) - Number(!!a.block)) ||
          a.due.localeCompare(b.due),
      )
      .map(
        (x) =>
          `<button class=line onclick="detail(${x.id})"><span><b>${esc(x.title)}</b><small>${ref(x)} · ${esc(x.source || "SES")} · ${esc(x.number || x.id)}</small></span><span>${x.unit}<small>${x.area}</small></span><span>${x.owner}</span><span class="${!x.done && x.due < iso(0) ? "red" : ""}">${fmt(x.due)}<small>${x.done ? "Encerrado" : x.due < iso(0) ? "Em atraso" : x.due === iso(0) ? "Hoje" : x.due === iso(1) ? "Amanhã" : x.due.slice(0, 4)}</small></span><span class="tag ${x.done ? "green" : x.block ? "amber" : ""}">${stage(x)}</span><span class=arrow>›</span>${x.block ? '<span class=red style="grid-column:1/-1">Decisão pendente · ' + esc(x.block) + "</span>" : ""}${page ? ' <span style="grid-column:1/-1" class=muted>' + esc(x.next) + "</span>" : ""}</button>`,
      )
      .join("") || "<p class=pad>Nenhum processo nesta seleção.</p>";
}
function show(title, html) {
  $("modal").innerHTML =
    "<div class=row><b>" +
    title +
    '</b><button class=push onclick="modal.close()">Fechar ×</button></div>' +
    html;
  if (!$("modal").open) $("modal").showModal();
  $("modal").scrollTop = 0;
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    alert(
      "O navegador impediu o armazenamento local. As alterações só valem nesta sessão.",
    );
  }
  $("modal").close();
  go(page);
}
function manual() {
  show(
    "Novo processo · Use apenas exemplos fictícios",
    `<form id="register">
<label>Órgão ou área de origem<input required id="source" value="SES" maxlength="60"></label>
<label>Referência de origem (ofício, pedido interno ou outro)<input required id="num" placeholder="182/2026" maxlength="24"></label>
<label>Assunto<input required id="title" maxlength="100"></label>
<div class="row"><label>Unidade<select id="u">${opts(units, unit)}</select></label>
<label>Área técnica<select id="a" onchange="$('o').selectedIndex=this.selectedIndex">${opts(areas)}</select></label>
<label>Responsável<select id="o">${opts(people)}</select></label></div>
<label>Prazo do processo<input type="date" id="due" required value="${iso(1)}"></label>
<label>Próximo passo<input required maxlength="160" id="next"></label>
<p class="red" role="alert" id="warn"></p><button class="cta">Registrar e informar a direção</button></form>`,
  );
  $("register").onsubmit = (e) => {
    e.preventDefault();
    const [source, number, title, unitName, area, owner, due, next] = [
      "source",
      "num",
      "title",
      "u",
      "a",
      "o",
      "due",
      "next",
    ].map((k) => $(k).value.trim());
    if (!source || !number || !title || !next) {
      $("warn").textContent = "Preencha os campos sem deixar apenas espaços.";
      return;
    }
    if (
      data.some(
        (x) =>
          (x.source || "SES").toLowerCase() === source.toLowerCase() &&
          String(x.number || x.id).toLowerCase() === number.toLowerCase(),
      )
    ) {
      $("warn").textContent = "Este número já existe para o órgão informado.";
      return;
    }
    let id = Math.max(...data.map((x) => x.id)) + 1;
    data.push({
      id,
      source,
      number,
      title,
      unit: unitName,
      area,
      owner,
      due,
      next,
      log: [
        source + " · Registro manual em " + fmt(iso(0)),
        stamp() +
          " · " +
          unitName +
          " / " +
          area +
          " · " +
          owner +
          " assumiu o processo.",
      ],
    });
    unit = unitName;
    save();
    detail(id);
  };
}
function receive() {
  let id = Math.max(...data.map((x) => x.id)) + 1;
  while (data.some((x) => String(x.number) === String(id))) id++;
  show(
    "Entrada simulada · SES · Ofício nº " + id,
    `<h2>Ampliação de leitos de UTI</h2><p class=paper>Solicitamos à unidade ${unit || "HEAL"} o envio do plano de ampliação de leitos, com estimativa de custos e metas de atendimento, até ${fmt(iso(1))}.</p><div class=note>Leitura simulada · Confira o destino sugerido antes de encaminhar. A diretoria acompanha automaticamente.</div><label>Unidade<select id=u>${opts(units, unit)}</select></label><label>Área técnica<select id=a onchange="o.selectedIndex=this.selectedIndex">${opts(areas)}</select></label><label>Responsável<select id=o>${opts(people)}</select></label><label>Prazo<input id=d type=date value="${iso(1)}"></label><button class=cta id=route>Encaminhar e informar a direção</button>`,
  );
  $("route").onclick = () => {
    if (!$("d").value) return $("d").focus();
    let x = {
      id,
      title: "Ampliação de leitos de UTI",
      unit: $("u").value,
      area: $("a").value,
      owner: $("o").value,
      due: $("d").value,
      next: "Preparar plano, custos e metas de atendimento.",
      docs: [
        "Ofício SES " +
          id +
          " · Plano de ampliação de leitos, custos e metas de atendimento.",
      ],
      log: [
        "Ofício recebido da SES.",
        stamp() +
          " · " +
          $("u").value +
          " · Encaminhado para " +
          $("o").value +
          " em " +
          $("a").value +
          ".",
      ],
    };
    data.push(x);
    unit = x.unit;
    save();
    detail(id);
  };
}
function documentRef(x) {
  return (x.source || "SES") + " · " + (x.number || x.id) + " · " + x.title;
}
function detail(id) {
  let x = data.find((v) => v.id === id);
  const docs = x.docs || [documentRef(x)];
  show(
    ref(x) + " &nbsp; / &nbsp; " + stage(x),
    `
    <h2>${esc(x.title)}</h2><p>Rede Horizonte / ${address(x)} · ${x.owner} · Prazo ${fmt(x.due)}</p>
    <div class=note><b>${x.done ? "Conclusão" : x.block ? "Decisão pendente" : "Próximo passo"}</b><br>${esc(x.block || x.next)}</div>
    <div class=columns><div><h3>Documentos · ${docs.length}</h3>${docs.map((d) => "<div class=doc>" + esc(d) + "</div>").join("")}</div>
    <div><h3>Histórico de tramitação</h3><ol>${x.log
      .slice()
      .reverse()
      .map((t) => "<li>" + esc(t) + "</li>")
      .join("")}</ol></div></div>
    ${x.done ? "" : x.pending ? "<button class=cta id=accept>Receber processo em " + address(x) + "</button>" : `<label>Ação<select id=act onchange="actionFields()"><option>Registrar compromisso da huddle</option><option>Solicitar apoio à unidade ${units.find((u) => u !== x.unit)}</option><option>Registrar protocolo e concluir</option><option>Levar bloqueio à diretoria</option><option>Registrar decisão da diretoria</option><option>Tramitar processo</option><option>Incluir documento</option></select></label><div id=fields></div><button class=cta id=commit>Salvar registro</button>`}`,
  );
  if (x.pending) {
    $("accept").onclick = () => {
      x.pending = false;
      x.log.push(stamp() + " · " + x.owner + " recebeu em " + address(x));
      save();
      detail(id);
    };
    return;
  }
  if (x.done) return;
  window.actionFields = () => {
    let i = $("act").selectedIndex;
    if (i === 5) {
      $("fields").innerHTML =
        `<div class=row><label>Unidade de destino<select id=dest>${opts(units, x.unit)}</select></label><label>Área de destino<select id=area onchange="$('person').selectedIndex=this.selectedIndex"> ${opts(areas, x.area)}</select></label><label>Responsável<select id=person>${opts(people, x.owner)}</select></label></div><label>Despacho<textarea id=msg maxlength=600 placeholder="Indique o que a área deve fazer"></textarea></label>`;
      return;
    }
    if (i === 6) {
      $("fields").innerHTML =
        "<label>Tipo<select id=kind>" +
        opts(["Parecer", "Ofício", "Nota técnica", "Memorando", "Resposta"]) +
        "</select></label><label>Texto do documento fictício<textarea id=msg maxlength=1500></textarea></label>";
      return;
    }
    $("fields").innerHTML =
      (i === 0
        ? "<label>Responsável<select id=who>" +
          opts(people, x.owner) +
          "</select></label>"
        : "") +
      "<label>" +
      [
        "Ação combinada e horário",
        "Mensagem para a outra unidade",
        "Número do protocolo de envio",
        "Qual decisão está faltando?",
        "Decisão e próximo passo",
      ][i] +
      '<input id=msg maxlength=180 placeholder="' +
      [
        "Ex. Revisar custos até 14h",
        "Ex. Enviar orçamento dos leitos",
        "Ex. SES-2034",
        "Ex. Autorizar a compra",
        "Ex. Compra aprovada. Enviar plano.",
      ][i] +
      '"></label>';
  };
  actionFields();
  $("commit").onclick = () => {
    let i = $("act").selectedIndex,
      m = $("msg").value.trim();
    if (!m) return $("msg").focus();
    const at = stamp() + " · ";
    if ([2, 5].includes(i) && (x.block || x.support))
      return alert(
        "Registre a decisão ou o retorno pendente antes de prosseguir.",
      );
    if (i === 6) {
      x.docs ??= [documentRef(x)];
      const doc = $("kind").value + " · " + m;
      x.docs.push(doc);
      x.log.push(
        at + x.owner + " incluiu " + $("kind").value + " em " + address(x),
      );
    }
    if (i === 5) {
      const from = address(x),
        author = x.owner;
      if (from === $("dest").value + " / " + $("area").value)
        return alert("Escolha outra área ou unidade.");
      x.unit = $("dest").value;
      x.area = $("area").value;
      x.owner = $("person").value;
      x.pending = true;
      x.next = m;
      x.log.push(
        at +
          author +
          " · " +
          from +
          " → " +
          address(x) +
          " · " +
          x.owner +
          " — " +
          m,
      );
      x.docs ??= [documentRef(x)];
      x.docs.push("Despacho de " + author + " · " + m);
      unit = x.unit;
    }
    if (!i) {
      x.owner = $("who").value;
      x.next = m;
      x.log.push(
        at +
          "Huddle com monitor da Liame · " +
          mon[units.indexOf(x.unit)] +
          " · " +
          x.owner +
          " — " +
          m,
      );
    }
    if (i === 1) {
      if (x.support) return alert("Aguarde o retorno da unidade.");
      x.support = units.find((u) => u !== x.unit);
      x.next = "Aguardando " + x.support + " — " + m;
      x.log.push(at + "Pedido de apoio a " + x.support + " — " + m);
    }
    if (i === 3) {
      x.block = m;
      x.log.push(at + "Monitor da Liame solicitou decisão da direção — " + m);
    }
    if (i === 4) {
      delete x.block;
      x.next = m;
      x.log.push(at + "Decisão da direção — " + m);
    }
    if (i === 2) {
      delete x.block;
      x.done = true;
      x.docs ??= [documentRef(x)];
      x.docs.push("Protocolo · " + m);
      x.next = "Protocolo " + m;
      x.log.push(
        at + x.owner + " registrou a resposta em " + fmt(iso(0)) + " · " + m,
      );
    }
    save();
    detail(id);
  };
  if (x.support && !x.done) {
    let b = document.createElement("button");
    b.textContent = "Simular retorno de " + x.support;
    b.onclick = () => {
      let m = prompt("Resposta de " + x.support);
      if (m?.trim()) {
        x.log.push(stamp() + " · " + x.support + " respondeu — " + m);
        x.next = "Revisar retorno de " + x.support + " — " + m;
        delete x.support;
        save();
        detail(id);
      }
    };
    $("modal").append(b);
  }
}
render();
