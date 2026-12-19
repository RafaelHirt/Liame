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
      "SES enviou o ofício.",
      "Direção informada. " + people[a] + " assumiu a demanda.",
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
function render() {
  $("nav").innerHTML = ["Visão geral", "Huddle diária", "Diretoria"]
    .map(
      (x, i) =>
        `<button class="${page === i ? "active" : ""}" onclick="go(${i})">${x}</button>`,
    )
    .join("");
  let rows = data.filter((x) => !unit || x.unit === unit),
    open = rows.filter((x) => !x.done),
    late = open.filter((x) => x.due < iso(0)),
    soon = open.filter((x) => x.due >= iso(0) && x.due <= iso(2)),
    closed = rows.filter((x) => x.done),
    sets = [open, late, soon, closed];
  $("app").innerHTML =
    `<div class=row><div><small>REDE HORIZONTE &nbsp; / &nbsp; ${unit || "2 UNIDADES"} &nbsp; · &nbsp; ${fmt(iso(0))}</small><h1>${["Painel de ofícios", "Huddle diária", "Visão da diretoria"][page]}</h1></div><select aria-label="Unidade" class=push onchange="unit=this.selectedIndex?this.value:'';go(page)">${opts(["Todas as unidades", ...units], unit)}</select><button onclick="manual()">＋ Novo ofício</button><button class=cta onclick="receive()">Simular recebimento</button></div>
${
  page === 1
    ? `<div class=note><b>Reunião de 10 minutos</b> · ${units
        .filter((u) => !unit || u === unit)
        .map((u) => u + " com " + mon[units.indexOf(u)])
        .join(
          " · ",
        )}<br>Comece pelos atrasos. Abra cada pendência e registre quem vai resolver o bloqueio e até quando.</div>`
    : `<div class=stats>${["Em aberto", "Em atraso", "Hoje e próximos 2 dias", "Respondidos"].map((s, i) => `<button class="${i === filter ? "sel" : ""}" onclick="filter=${i};render()">${s}<b class="${["", "red", "amber", "green"][i]}">${sets[i].length}</b></button>`).join("")}</div>`
}
${
  page === 2
    ? units
        .filter((u) => !unit || u === unit)
        .map(
          (u) =>
            `<p class=note><b>${u}</b> · ${open.filter((x) => x.unit === u).length} em aberto · ${late.filter((x) => x.unit === u).length} em atraso · ${open.filter((x) => x.unit === u && x.block).length} aguardando decisão · Monitor responsável — ${mon[units.indexOf(u)]}</p>`,
        )
        .join("")
    : ""
}
<section><div class="row pad"><h2>${page === 1 ? "Pauta por prazo" : ["Ofícios em aberto", "Ofícios em atraso", "Prazos próximos", "Respostas registradas"][filter]}</h2><input id=query class=push type=search placeholder="Buscar ofício ou responsável" value="${esc(q)}" oninput="q=this.value;list()"></div><div class="line head"><span>Assunto / Origem</span><span>Unidade</span><span>Responsável</span><span>Prazo</span><span>Situação</span></div><div id=rows></div></section>
<footer class=row>Dados fictícios · Simulação local, sem envio externo. <button class=push onclick="if(confirm('Restaurar os exemplos e apagar suas alterações locais?')){data=seed();unit='';save()}">Reiniciar demo</button></footer>`;
  window.current = sets[filter];
  list();
}
function list() {
  $("rows").innerHTML =
    current
      .filter((x) =>
        [x.title, x.owner, x.area, x.number || x.id, x.unit, x.source || "SES"]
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
          `<button class=line onclick="detail(${x.id})"><span><b>${esc(x.title)}</b><small>${esc(x.source || "SES")} · Ofício nº ${esc(x.number || x.id)}</small></span><span>${x.unit}<small>${x.area}</small></span><span>${x.owner}</span><span>${fmt(x.due)}<small>${x.due === iso(0) ? "Hoje" : x.due === iso(1) ? "Amanhã" : x.due.slice(0, 4)}</small></span><span class="tag ${x.done ? "green" : x.due < iso(0) ? "red" : x.due <= iso(2) ? "amber" : ""}">${x.done ? "Respondido" : x.due < iso(0) ? "Em atraso" : x.due <= iso(2) ? "Prioritário" : "Em análise"}</span><span class=arrow>›</span>${x.block ? '<span class=red style="grid-column:1/-1">Decisão pendente · ' + esc(x.block) + "</span>" : ""}${page ? ' <span style="grid-column:1/-1" class=muted>' + esc(x.next) + "</span>" : ""}</button>`,
      )
      .join("") || "<p class=pad>Nenhum ofício nesta seleção.</p>";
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
    "Novo ofício · Use apenas exemplos fictícios",
    `<form id="register">
<label>Órgão de origem<input required id="source" value="SES" maxlength="60"></label>
<label>Número do ofício<input required id="num" placeholder="182/2026" maxlength="24"></label>
<label>Assunto<input required id="title" maxlength="100"></label>
<div class="row"><label>Unidade<select id="u">${opts(units, unit)}</select></label>
<label>Área técnica<select id="a" onchange="$('o').selectedIndex=this.selectedIndex">${opts(areas)}</select></label>
<label>Responsável<select id="o">${opts(people)}</select></label></div>
<label>Prazo oficial<input type="date" id="due" required value="${iso(1)}"></label>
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
        owner + " assumiu a demanda. Direção informada.",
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
      log: [
        "Ofício recebido da SES.",
        "Direção informada. Encaminhado para " +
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
function detail(id) {
  let x = data.find((v) => v.id === id);
  show(
    esc(x.source || "SES") + " · Ofício nº " + esc(x.number || id),
    `<h2>${esc(x.title)}</h2><p>Horizonte / ${x.unit} / ${x.area} · ${x.owner} · Prazo ${fmt(x.due)}</p>${x.block ? '<p class="note red">Decisão pendente · ' + esc(x.block) + "</p>" : ""}<div class=note><b>${x.done ? "Respondido" : "Próximo passo"}</b><br>${esc(x.next)}</div><h3>Histórico compartilhado</h3><ol>${x.log.map((t) => "<li>" + esc(t) + "</li>").join("")}</ol>${x.done ? "" : `<label>Ação<select id=act onchange="actionFields()"><option>Registrar compromisso da huddle</option><option>Solicitar apoio à unidade ${units.find((u) => u !== x.unit)}</option><option>Registrar resposta ao órgão</option><option>Levar bloqueio à diretoria</option><option>Registrar decisão da diretoria</option></select></label><div id=fields></div><button class=cta id=commit>Salvar registro</button>`}`,
  );
  if (x.done) return;
  window.actionFields = () => {
    let i = $("act").selectedIndex;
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
    if (!i) {
      x.owner = $("who").value;
      x.next = m;
      x.log.push(
        "Huddle com " +
          mon[units.indexOf(x.unit)] +
          " · " +
          x.owner +
          " — " +
          m,
      );
    }
    if (i === 1) {
      x.support = units.find((u) => u !== x.unit);
      x.next = "Aguardando " + x.support + " — " + m;
      x.log.push("Pedido de apoio a " + x.support + " — " + m);
    }
    if (i === 3) {
      x.block = m;
      x.log.push("Monitor solicitou decisão da direção — " + m);
    }
    if (i === 4) {
      delete x.block;
      x.next = m;
      x.log.push("Decisão da direção — " + m);
    }
    if (i === 2) {
      delete x.block;
      x.done = true;
      x.next = "Protocolo " + m;
      x.log.push(
        x.owner + " registrou a resposta em " + fmt(iso(0)) + " · " + m,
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
        x.log.push(x.support + " respondeu — " + m);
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
