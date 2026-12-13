/*
 * 011 Barbearia Studio — prévia (demonstração)
 * Sem servidor: a seleção fica no sessionStorage e os agendamentos no
 * localStorage deste navegador. O pagamento é só visual: nada é enviado.
 */
(function () {
  "use strict";

  var D = window.DATA_011;
  if (!D) return;

  var PREFIX = "011demo.";
  var KEY_BOOK = PREFIX + "agendamentos";
  var KEY_SEL = PREFIX + "selecao";
  var KEY_PRE = PREFIX + "preEscolha";
  var KEY_PLANO = PREFIX + "plano";
  var KEY_SESSAO = PREFIX + "sessao";
  var KEY_BLOQ = PREFIX + "bloqueios";
  var KEY_CFG = PREFIX + "config";
  var KEY_SVC = PREFIX + "servicos";
  var KEY_AJ = PREFIX + "ajustes";
  var NB = " ";

  /* ------------------------------------------------------------------
   * Utilidades
   * ------------------------------------------------------------------ */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n, cents) {
    if (cents === false && Number.isInteger(n)) return "R$" + NB + n;
    return "R$" + NB + n.toFixed(2).replace(".", ",");
  }
  function norm(s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function plural(n, um, varios) { return n + " " + (n === 1 ? um : varios); }

  function makeStore(type) {
    var s = null;
    try {
      s = window[type];
      s.setItem(PREFIX + "teste", "1");
      s.removeItem(PREFIX + "teste");
    } catch (e) { s = null; }
    return {
      ok: !!s,
      get: function (k, def) {
        if (!s) return def;
        try { var v = s.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
      },
      set: function (k, v) {
        if (!s) return false;
        try { s.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
      },
      del: function (k) { if (s) { try { s.removeItem(k); } catch (e) { /* ignora */ } } },
      clearPrefix: function () {
        if (!s) return;
        try {
          var ks = [];
          for (var i = 0; i < s.length; i++) { var k = s.key(i); if (k && k.indexOf(PREFIX) === 0) ks.push(k); }
          ks.forEach(function (k) { s.removeItem(k); });
        } catch (e) { /* ignora */ }
      },
    };
  }
  var local = makeStore("localStorage");
  var session = makeStore("sessionStorage");

  // Ajustes feitos pelo administrador (salvos neste navegador) por cima dos dados de exemplo.
  window.DATA_011_PADRAO = JSON.parse(JSON.stringify({ horarios: D.agenda.horarios, intervalo: D.agenda.intervalo, servicos: D.servicos }));
  var cfgSalva = local.get(KEY_CFG, null);
  if (cfgSalva && cfgSalva.horarios) D.agenda.horarios = cfgSalva.horarios;
  if (cfgSalva && cfgSalva.intervalo) D.agenda.intervalo = cfgSalva.intervalo;
  D.agenda.pausa = (cfgSalva && cfgSalva.pausa) || 0;
  var byId = {};
  function setServicos(list) {
    D.todosServicos = list;
    D.servicos = list.filter(function (s) { return s.ativo !== false; });
    Object.keys(byId).forEach(function (k) { delete byId[k]; });
    list.forEach(function (s) { byId[s.id] = s; });
  }
  var svcSalvos = local.get(KEY_SVC, null);
  setServicos(Array.isArray(svcSalvos) && svcSalvos.length ? svcSalvos : D.servicos);
  function ativo(id) { return byId[id] && byId[id].ativo !== false; }
  function sessao() { return local.get(KEY_SESSAO, null); }
  var catById = {};
  D.categorias.forEach(function (c) { catById[c.id] = c; });

  function priceHtml(s) {
    return (s.aPartirDe ? "<small>a partir de</small>" : "") + money(s.preco, false);
  }

  /* ------------------------------------------------------------------
   * Datas e agenda
   * ------------------------------------------------------------------ */
  var WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  var WDC = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  function parseDate(str) { var p = str.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function toMin(h) { var p = h.split(":").map(Number); return p[0] * 60 + p[1]; }
  function hhmm(m) { return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
  function fmtShort(str) { var d = parseDate(str); return WDC[d.getDay()] + ", " + pad(d.getDate()) + "/" + pad(d.getMonth() + 1); }
  function monthLabel(str) { var d = parseDate(str); var m = MESES[d.getMonth()]; return m.charAt(0).toUpperCase() + m.slice(1) + " de " + d.getFullYear(); }

  function startDate() {
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return t;
  }
  // hoje + os próximos 15 dias (janela de agendamento)
  var DIAS_JANELA = D.agenda.diasAntecedencia + 1;
  function hoursFor(str) {
    var h = D.agenda.horarios[parseDate(str).getDay()] || null;
    if (h && bloqueios().some(function (b) { return b.diaInteiro && b.data === str; })) return null;
    return h;
  }

  // Gerador pseudoaleatório com semente: o mesmo dia sempre gera as mesmas ocupações.
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var a = seed;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function todayStr() { return ymd(new Date()); }
  function addDays(str, n) { var d = parseDate(str); d.setDate(d.getDate() + n); return ymd(d); }

  // Clientes de exemplo: mesmo dia, mesma agenda (semente pela data). Nomes fictícios, só para a demonstração.
  var NOMES = ["Rafael", "Lucas", "Thiago", "Bruno", "Mateus", "Gabriel", "Felipe", "Diego", "Caio", "Vinícius", "André", "Rodrigo", "Leonardo", "Gustavo", "Henrique", "Daniel", "Pedro", "João", "Marcelo", "Eduardo"];
  var INICIAIS = "ABCDFGLMNOPRSTV";
  function exampleBookings(str) {
    var h = hoursFor(str);
    if (!h || !D.agenda.ocupacaoExemplo || !D.servicos.length) return [];
    var r = rng(hash("011|" + str)), today = todayStr();
    var step = D.agenda.intervalo, open = toMin(h[0]), close = toMin(h[1]);
    var out = [], t = open, i = 0;
    while (t < close) {
      var a = r(), b = r(), c = r(), d = r(), e = r(), f = r(), g = r();
      if (a < D.agenda.ocupacaoExemplo) {
        var s = D.servicos[Math.floor(b * D.servicos.length)];
        if (t + s.duracao > close) break;
        var m = c < 0.5 ? "pix" : c < 0.8 ? "cartao" : "sinal";
        var past = str < today, k = Math.floor(e * 5);
        out.push({
          id: "ex-" + str + "-" + i, exemplo: true, data: str, hora: hhmm(t), duracao: s.duracao,
          servicos: [{ id: s.id, nome: s.nome, preco: s.preco, duracao: s.duracao }], total: s.preco,
          pagamento: m, parcelas: m === "cartao" && g < 0.4 ? 2 : 1,
          valorPago: m === "sinal" ? Math.min(D.pagamento.sinal, s.preco) : s.preco,
          status: m === "sinal" ? "Sinal pago" : "Pago",
          nome: NOMES[Math.floor(d * NOMES.length)] + " " + INICIAIS.charAt(Math.floor(f * INICIAIS.length)) + ".",
          atendimento: past ? (g < 0.9 ? "atendido" : "faltou") : "agendado",
          pagoEm: past ? addDays(str, -k) : addDays(today, -Math.min(k, 3)),
        });
        i++;
        t += Math.ceil((s.duracao + D.agenda.pausa) / step) * step;
      } else {
        t += step;
      }
    }
    return out;
  }

  function bookings() { var v = local.get(KEY_BOOK, []); return Array.isArray(v) ? v : []; }
  function saveBookings(list) { return local.set(KEY_BOOK, list); }
  function ajustes() { var v = local.get(KEY_AJ, {}); return v && typeof v === "object" ? v : {}; }
  function setAjuste(id, patch) {
    var aj = ajustes(), cur = aj[id] || {};
    Object.keys(patch).forEach(function (k) { if (patch[k] == null) delete cur[k]; else cur[k] = patch[k]; });
    if (Object.keys(cur).length) aj[id] = cur; else delete aj[id];
    return local.set(KEY_AJ, aj);
  }
  function withAj(b, aj) { var a = aj[b.id]; return a ? Object.assign({}, b, a) : b; }
  function realBookings() {
    return bookings().map(function (b) {
      return Object.assign({ atendimento: "agendado", pagoEm: b.criadoEm ? ymd(new Date(b.criadoEm)) : b.data }, b);
    });
  }
  // Todos os atendimentos de um dia: exemplos + feitos no site, já com remarcações e status do administrador.
  function appointmentsOn(str) {
    var aj = ajustes(), list = exampleBookings(str).concat(realBookings());
    Object.keys(aj).forEach(function (id) {
      if (id.indexOf("ex-") !== 0 || aj[id].data !== str) return;
      var orig = id.slice(3, 13);
      if (orig === str) return;
      var ex = exampleBookings(orig).filter(function (b) { return b.id === id; })[0];
      if (ex) list.push(ex);
    });
    return list.map(function (b) { return withAj(b, aj); })
      .filter(function (b) { return b.data === str; })
      .sort(function (x, y) { return toMin(x.hora) - toMin(y.hora); });
  }
  function bloqueios() { var v = local.get(KEY_BLOQ, []); return Array.isArray(v) ? v : []; }
  function blocksOn(str) { return bloqueios().filter(function (b) { return b.todoDia || b.data === str; }); }

  function busyFor(str, exceptId) {
    var pausa = D.agenda.pausa || 0;
    return appointmentsOn(str)
      .filter(function (b) { return b.atendimento !== "cancelado" && b.id !== exceptId; })
      .map(function (b) { return { ini: toMin(b.hora), fim: toMin(b.hora) + Number(b.duracao || 0) + pausa }; })
      .concat(blocksOn(str).filter(function (b) { return !b.diaInteiro; }).map(function (b) { return { ini: toMin(b.ini), fim: toMin(b.fim) }; }));
  }

  // Todos os horários de início do dia, com o motivo quando não está livre.
  function slotsFor(str, dur, exceptId) {
    var h = hoursFor(str);
    if (!h) return null;
    var open = toMin(h[0]), close = toMin(h[1]), step = D.agenda.intervalo, pausa = D.agenda.pausa || 0;
    var busy = busyFor(str, exceptId);
    var now = new Date(), isToday = ymd(now) === str, nowMin = now.getHours() * 60 + now.getMinutes();
    var out = [];
    for (var t = open; t < close; t += step) {
      var motivo = null;
      var startsBusy = busy.some(function (b) { return t >= b.ini && t < b.fim; });
      if (startsBusy) motivo = "ocupado";
      else if (isToday && t <= nowMin + 30) motivo = "já passou";
      else if (t + dur > close) motivo = "não cabe antes do fechamento";
      else if (busy.some(function (b) { return t < b.fim && b.ini < t + dur + pausa; })) motivo = "não cabe antes do próximo horário ocupado";
      out.push({ ini: t, hora: hhmm(t), livre: !motivo, motivo: motivo });
    }
    return out;
  }
  function isFree(str, hora, dur) {
    var sl = slotsFor(str, dur);
    if (!sl) return false;
    return sl.some(function (s) { return s.hora === hora && s.livre; });
  }
  function calendarDays(n) {
    var d = startDate(), out = [];
    for (var i = 0; i < n; i++) { out.push(ymd(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  function openDays(n) {
    var d = startDate(), out = [];
    for (var i = 0; i < DIAS_JANELA && out.length < n; i++) { var s = ymd(d); if (hoursFor(s)) out.push(s); d.setDate(d.getDate() + 1); }
    return out;
  }
  function fmtH(h) { var p = h.split(":"); return Number(p[0]) + "h" + (p[1] !== "00" ? p[1] : ""); }
  function horariosTexto() {
    var groups = [];
    [2, 3, 4, 5, 6, 0, 1].forEach(function (wd) {
      var h = D.agenda.horarios[wd], key = h ? h[0] + "-" + h[1] : "x", g = groups[groups.length - 1];
      if (g && g.key === key) g.dias.push(wd); else groups.push({ key: key, dias: [wd], h: h });
    });
    return groups.map(function (g) {
      var a = WDC[g.dias[0]], b = WDC[g.dias[g.dias.length - 1]].toLowerCase();
      var lab = g.dias.length === 1 ? a : g.dias.length === 2 ? a + " e " + b : a + " a " + b;
      return [lab, g.h ? fmtH(g.h[0]) + "–" + fmtH(g.h[1]) : "fechado"];
    });
  }
  function periodOf(min) { return min < 12 * 60 ? "Manhã" : min < 18 * 60 ? "Tarde" : "Noite"; }

  /* ------------------------------------------------------------------
   * Seleção de serviços
   * ------------------------------------------------------------------ */
  var memSel = [];
  function getSel() {
    var v = session.ok ? session.get(KEY_SEL, []) : memSel;
    return (Array.isArray(v) ? v : []).filter(ativo);
  }
  function setSel(a) { memSel = a.slice(); session.set(KEY_SEL, a); }
  function toggleSel(id) {
    var s = getSel(), i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1); else s.push(id);
    setSel(s);
    return s;
  }
  function totals(sel) {
    return sel.reduce(function (acc, id) {
      var s = byId[id];
      acc.preco += s.preco; acc.duracao += s.duracao; acc.aPartirDe = acc.aPartirDe || !!s.aPartirDe;
      return acc;
    }, { preco: 0, duracao: 0, aPartirDe: false });
  }
  function comboTip(sel) {
    for (var i = 0; i < D.combos.length; i++) {
      var c = D.combos[i];
      if (sel.indexOf(c.id) >= 0 || !ativo(c.id) || !c.inclui.every(ativo)) continue;
      if (c.inclui.every(function (id) { return sel.indexOf(id) >= 0; })) {
        var sep = c.inclui.reduce(function (a, id) { return a + byId[id].preco; }, 0);
        var eco = sep - byId[c.id].preco;
        if (eco > 0) return { combo: byId[c.id], inclui: c.inclui, economia: eco };
      }
    }
    return null;
  }
  function applyCombo(tip) {
    var s = getSel().filter(function (id) { return tip.inclui.indexOf(id) < 0; });
    s.push(tip.combo.id);
    setSel(s);
  }
  function tipHtml(tip) {
    return "<span>Trocando por <b>" + esc(tip.combo.nome) + "</b> você paga " + money(tip.combo.preco, false) +
      " — economiza " + money(tip.economia, false) + ".</span>" +
      '<button type="button" class="btn btn-ghost" data-combo>Trocar pelo combo</button>';
  }

  var ICONS = {
    tesoura: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#c9ced6" stroke-width="1.7" aria-hidden="true"><circle cx="6" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M8.5 7.5L20 18M8.5 16.5L20 6"/></svg>',
    navalha: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#c9ced6" stroke-width="1.7" aria-hidden="true"><path d="M3 17l9-9 3 3-9 9H3z"/><path d="M12 8l3-3 4 4-3 3"/></svg>',
    coroa: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4d9dff" stroke-width="1.7" aria-hidden="true"><path d="M3 9l3 8h12l3-8-5 4-4-7-4 7z"/></svg>',
    frasco: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#c9ced6" stroke-width="1.7" aria-hidden="true"><path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 001.3 2h11.4a1.5 1.5 0 001.3-2L14 9V3"/><path d="M7.5 14h9"/></svg>',
    gota: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#c9ced6" stroke-width="1.7" aria-hidden="true"><path d="M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z"/></svg>',
  };

  /* ------------------------------------------------------------------
   * Partes comuns
   * ------------------------------------------------------------------ */
  function preloadFonts() {
    // Carrega as fontes logo na abertura, para nada ser baixado no meio do pagamento.
    if (!document.fonts || !document.fonts.load) return;
    var txt = "AaÁÃÇçãéêíóõú0123456789R$,.–·:!→‹";
    ["400 16px Inter", "500 16px Inter", "600 16px Inter", "700 16px Inter", "400 16px Anton"].forEach(function (f) {
      document.fonts.load(f, txt).catch(function () {});
    });
  }

  function initNav() {
    var tg = $(".nav-toggle"), menu = $("#menu");
    var page = document.body.getAttribute("data-page");
    var cur = { home: "index.html", servicos: "servicos.html", meus: "meus-agendamentos.html", clube: "clube.html" }[page];
    if (cur) $$('.nav-menu a[href="' + cur + '"]').forEach(function (a) { a.setAttribute("aria-current", "page"); });
    var ses = sessao(), sair = $(".nav-menu a[data-sair]");
    if (ses && ses.perfil === "admin" && sair) {
      var li = document.createElement("li");
      li.innerHTML = '<a href="admin.html">Painel</a>';
      sair.parentNode.parentNode.insertBefore(li, sair.parentNode);
    }
    if (!tg || !menu) return;
    function close(focus) {
      tg.setAttribute("aria-expanded", "false"); tg.setAttribute("aria-label", "Abrir menu");
      menu.classList.remove("open");
      if (focus) tg.focus();
    }
    tg.addEventListener("click", function () {
      var open = tg.getAttribute("aria-expanded") !== "true";
      tg.setAttribute("aria-expanded", String(open)); tg.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
      menu.classList.toggle("open", open);
    });
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) close(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && menu.classList.contains("open")) close(true); });
  }

  function updateCtas() {
    var n = getSel().length;
    $$("[data-agendar]").forEach(function (a) { a.setAttribute("href", n ? "agendar.html?passo=2" : "agendar.html"); });
    $$("[data-sel-count]").forEach(function (s) { s.textContent = n ? " · " + plural(n, "serviço", "serviços") : ""; });
  }

  function openDialog(dlg) {
    if (dlg && typeof dlg.showModal === "function") { dlg.showModal(); return true; }
    return false;
  }
  function askDialog(dlg, fallbackText) {
    return new Promise(function (resolve) {
      if (!openDialog(dlg)) { resolve(window.confirm(fallbackText)); return; }
      var ok = $("[data-confirm]", dlg), no = $("[data-dismiss]", dlg);
      function finish(v) {
        ok.removeEventListener("click", yes); no.removeEventListener("click", nope); dlg.removeEventListener("cancel", nope);
        if (dlg.open) dlg.close();
        resolve(v);
      }
      function yes() { finish(true); }
      function nope() { finish(false); }
      ok.addEventListener("click", yes); no.addEventListener("click", nope); dlg.addEventListener("cancel", nope);
    });
  }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3800);
  }

  /* ------------------------------------------------------------------
   * Home
   * ------------------------------------------------------------------ */
  function renderHomeCards() {
    var el = $("#home-services");
    if (!el) return;
    var sel = getSel();
    el.innerHTML = D.home.map(function (h) {
      if (h.servico) {
        var s = byId[h.servico], on = sel.indexOf(s.id) >= 0;
        return '<article class="card' + (h.destaque ? " card-feat" : "") + '">' +
          (h.destaque ? '<span class="tag">Mais pedido</span>' : "") +
          "<h3>" + esc(s.nome) + "</h3><p>" + esc(s.descricao) + "</p>" +
          '<div><div class="price">' + priceHtml(s) + '</div><div class="dur">' + s.duracao + " min</div></div>" +
          '<button type="button" class="add" data-add="' + s.id + '" aria-pressed="' + on + '" aria-label="Adicionar ' + esc(s.nome) + ' ao agendamento">' +
          (on ? "✓" : "+") + "</button></article>";
      }
      var items = h.grupo.map(function (id) { return byId[id]; });
      var minP = Math.min.apply(null, items.map(function (s) { return s.preco; }));
      var minD = Math.min.apply(null, items.map(function (s) { return s.duracao; }));
      return '<article class="card"><h3>' + esc(h.nome) + "</h3><p>" + esc(h.descricao) + "</p>" +
        '<div><div class="price"><small>a partir de</small>' + money(minP, false) + '</div><div class="dur">a partir de ' + minD + " min</div></div>" +
        '<a class="add" href="servicos.html?cat=' + h.categoria + '" aria-label="Ver opções de ' + esc(h.nome) + '">→</a></article>';
    }).join("");
  }

  var hc = { date: null, time: null };
  function renderHomeCal() {
    var root = $("#home-cal");
    if (!root) return;
    var sel = getSel();
    var ids = sel.length ? sel : ["corte-barba"];
    var t = totals(ids);
    $("#hc-svc").textContent = ids.map(function (id) { return byId[id].nome; }).join(" + ") + " · " + t.duracao + " min";
    var days = openDays(6);
    if (!hc.date || days.indexOf(hc.date) < 0) hc.date = days[Math.min(2, days.length - 1)];
    $("#hc-month").textContent = monthLabel(hc.date);
    $("#hc-days").innerHTML = days.map(function (d) {
      var dt = parseDate(d);
      return '<button type="button" class="day" data-hc-day="' + d + '" aria-pressed="' + (d === hc.date) + '" aria-label="' + fmtShort(d) + '">' +
        WD[dt.getDay()] + "<b>" + pad(dt.getDate()) + "</b></button>";
    }).join("");
    var all = slotsFor(hc.date, t.duracao) || [];
    var pick = [];
    var n = Math.min(10, all.length);
    for (var i = 0; i < n; i++) {
      var s = all[Math.round((i * (all.length - 1)) / Math.max(1, n - 1))];
      if (pick.indexOf(s) < 0) pick.push(s);
    }
    if (hc.time && !all.some(function (s) { return s.hora === hc.time && s.livre; })) hc.time = null;
    $("#hc-slots").innerHTML = pick.map(function (s) {
      return '<button type="button" class="slot" data-hc-slot="' + s.hora + '" aria-pressed="' + (s.hora === hc.time) + '"' +
        (s.livre ? "" : ' disabled aria-label="' + s.hora + ", " + s.motivo + '"') + ">" + s.hora + "</button>";
    }).join("");
    $("#hc-when").textContent = hc.time ? fmtShort(hc.date) + " às " + hc.time : "Total";
    $("#hc-total").innerHTML = (t.aPartirDe ? '<small style="font-family:var(--font);font-size:13px;color:var(--mut)">a partir de </small>' : "") + money(t.preco);
    $("#hc-go").textContent = hc.time ? "Continuar para pagamento →" : "Escolher horário →";
  }

  function initHome() {
    renderHomeCards();
    renderHomeCal();
    renderPlans();
    function renderPlans() {
    var plans = $("#plans");
    if (plans) {
      var ativo = local.get(KEY_PLANO, null);
      plans.innerHTML = D.planos.map(function (p, i) {
        return '<article class="plan' + (p.destaque ? " plan-feat" : "") + '"><span class="tag">' + esc(p.selo) + "</span>" +
          "<h3>" + esc(p.nome) + '</h3><div class="price">' + money(p.preco, false) + "<span> /mês</span></div>" +
          "<ul>" + p.itens.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" +
          (ativo && ativo.nome === p.nome
            ? '<a class="btn btn-ghost" href="meus-agendamentos.html">✓ Plano ativo</a>'
            : '<button type="button" class="btn btn-primary" data-clube="' + i + '">' + (ativo ? "Trocar para este plano" : "Assinar o Clube") + "</button>") + "</article>";
      }).join("");
    }
    }
    var hor = $("#horarios");
    if (hor) {
      var th = horariosTexto();
      hor.innerHTML = "<b>" + esc(th[0][0]) + " · " + esc(th[0][1]) + "</b>" +
        th.slice(1).map(function (r) { return "<span>" + esc(r[0]) + " · " + esc(r[1]) + "</span>"; }).join("");
    }
    $$("[data-maps]").forEach(function (a) { a.href = D.negocio.mapsUrl; });

    document.addEventListener("click", function (e) {
      var add = e.target.closest("[data-add]");
      if (add && $("#home-services")) {
        toggleSel(add.getAttribute("data-add"));
        var id = add.getAttribute("data-add");
        renderHomeCards(); renderHomeCal(); updateCtas();
        var again = $('[data-add="' + id + '"]');
        if (again) again.focus();
        return;
      }
      var day = e.target.closest("[data-hc-day]");
      if (day) { hc.date = day.getAttribute("data-hc-day"); hc.time = null; renderHomeCal(); var b = $('[data-hc-day="' + hc.date + '"]'); if (b) b.focus(); return; }
      var slot = e.target.closest("[data-hc-slot]");
      if (slot && !slot.disabled) { hc.time = slot.getAttribute("data-hc-slot"); renderHomeCal(); var s2 = $('[data-hc-slot="' + hc.time + '"]'); if (s2) s2.focus(); return; }
      if (e.target.closest("#hc-go")) {
        e.preventDefault();
        if (!getSel().length) setSel(["corte-barba"]);
        session.set(KEY_PRE, { data: hc.date, hora: hc.time || null });
        location.href = hc.time ? "agendar.html?passo=3" : "agendar.html?passo=2";
        return;
      }
      var cb = e.target.closest("[data-clube]");
      if (cb) {
        var plano = D.planos[Number(cb.getAttribute("data-clube"))];
        $("#dlg-clube-plano").textContent = plano.nome + " · " + money(plano.preco, false) + "/mês, cobrança mensal no cartão.";
        askDialog($("#dlg-clube"), "Assinar " + plano.nome + "?").then(function (ok) {
          if (!ok) return;
          var saved = local.set(KEY_PLANO, { nome: plano.nome, preco: plano.preco, desde: new Date().toISOString(), status: "Ativo" });
          renderPlans();
          toast(saved ? "Plano " + plano.nome + " ativo (demonstração). Veja em Meus agendamentos." : "Plano confirmado, mas este navegador não permite salvar.");
        });
        return;
      }
    });
  }

  /* ------------------------------------------------------------------
   * Serviços
   * ------------------------------------------------------------------ */
  var svcState = { cat: "todos", q: "" };

  function svcCard(s, on) {
    return '<article class="sv' + (on ? " on" : "") + '" data-id="' + s.id + '" data-cat="' + s.categoria + '" data-search="' + esc(norm(s.nome + " " + s.descricao + " " + catById[s.categoria].nome)) + '">' +
      '<div class="t"><div class="sv-head"><div class="ic">' + (ICONS[s.icone] || "") + "</div>" +
      "<h3>" + esc(s.nome) + (s.maisPedido ? '<span class="pop">Mais pedido</span>' : "") + "</h3></div>" +
      "<p>" + esc(s.descricao) + "</p>" +
      '<div class="m"><div class="price">' + priceHtml(s) + '</div><span class="du">' + s.duracao + " min</span>" +
      '<button type="button" class="add" data-svc-add="' + s.id + '" aria-pressed="' + on + '">' +
      (on ? "✓ Adicionado" : "+ Adicionar") + '<span class="sr"> ' + esc(s.nome) + "</span></button></div></div></article>";
  }

  function renderSvcList() {
    var sel = getSel();
    $("#cats").innerHTML = '<div class="cat-grid">' + D.categorias.map(function (c) {
      var list = D.servicos.filter(function (s) { return s.categoria === c.id; });
      return '<section class="cat' + (list.length > 2 ? " cat-wide" : "") + '" data-cat-sec="' + c.id + '" id="cat-' + c.id + '" aria-labelledby="ct-' + c.id + '">' +
        '<h2 id="ct-' + c.id + '">' + esc(c.nome) + " <span>" + plural(list.length, "serviço", "serviços") + "</span></h2>" +
        "<p>" + esc(c.descricao) + '</p><div class="svc-list">' + list.map(function (s) { return svcCard(s, sel.indexOf(s.id) >= 0); }).join("") + "</div></section>";
    }).join("") + '</div><div class="no-results" id="no-results" hidden><p id="no-results-t"></p><button type="button" class="btn btn-ghost" id="clear-search">Limpar busca</button></div>' +
      '<p class="note svc-note">Lista, valores e durações de exemplo, a serem definidos com a barbearia.</p>';
    applyFilter(false);
  }

  function applyFilter(announce) {
    var q = norm(svcState.q.trim());
    var shown = 0;
    $$(".sv").forEach(function (el) {
      var ok = !q || el.getAttribute("data-search").indexOf(q) >= 0;
      el.hidden = !ok;
      if (ok) shown++;
    });
    $$("[data-cat-sec]").forEach(function (sec) { sec.hidden = !$$(".sv", sec).some(function (el) { return !el.hidden; }); });
    var nr = $("#no-results");
    if (nr) {
      nr.hidden = shown > 0;
      $("#no-results-t").textContent = "Nenhum serviço encontrado para “" + svcState.q.trim() + "”.";
    }
    if (announce) $("#svc-status").textContent = shown ? plural(shown, "serviço encontrado", "serviços encontrados") : "Nenhum serviço encontrado";
  }

  function renderSide() {
    var side = $("#side");
    if (!side) return;
    var sel = getSel(), t = totals(sel), tip = comboTip(sel);
    side.hidden = !sel.length;
    document.body.classList.toggle("has-side", sel.length > 0);
    var lay = $(".svc-layout"); if (lay) lay.classList.toggle("with-side", sel.length > 0);
    var totalTxt = (t.aPartirDe ? "a partir de " : "") + money(t.preco);
    $("#side-items").innerHTML = sel.length
      ? sel.map(function (id) {
        var s = byId[id];
        return '<li><div><b>' + esc(s.nome) + "</b><span>" + s.duracao + ' min</span></div><div class="li-right"><b>' + money(s.preco, false) + "</b>" +
          '<button type="button" class="rm" data-svc-add="' + s.id + '" aria-label="Remover ' + esc(s.nome) + '">×</button></div></li>';
      }).join("")
      : '<li class="side-empty">Nenhum serviço escolhido ainda.</li>';
    $("#side-dur").textContent = "Total · " + t.duracao + " min";
    $("#side-total").textContent = totalTxt;
    $("#mini-label").textContent = sel.length ? plural(sel.length, "serviço", "serviços") + " · " + t.duracao + " min" : "Escolha os serviços";
    $("#mini-total").textContent = totalTxt;
    var tipEl = $("#side-tip");
    tipEl.hidden = !tip;
    tipEl.innerHTML = tip ? tipHtml(tip) : "";
    document.body.classList.toggle("tip-on", !!tip && sel.length > 0);
  }

  function initServicos() {
    renderSvcList();
    renderSide();

    $("#busca").addEventListener("input", function (e) { svcState.q = e.target.value; applyFilter(true); });
    document.addEventListener("click", function (e) {
      var add = e.target.closest("[data-svc-add]");
      if (add) {
        var id = add.getAttribute("data-svc-add");
        var fromSide = add.classList.contains("rm");
        var sel = toggleSel(id);
        var on = sel.indexOf(id) >= 0;
        var card = $('.sv[data-id="' + id + '"]');
        if (card) {
          card.classList.toggle("on", on);
          var b = $("[data-svc-add]", card);
          b.setAttribute("aria-pressed", String(on));
          b.innerHTML = (on ? "✓ Adicionado" : "+ Adicionar") + '<span class="sr"> ' + esc(byId[id].nome) + "</span>";
        }
        renderSide(); updateCtas();
        if (fromSide) {
          var h = $("#side h2");
          if (h && !$("#side").hidden) { h.setAttribute("tabindex", "-1"); h.focus(); }
          else { var cb2 = $('[data-svc-add="' + id + '"].add'); if (cb2) cb2.focus(); }
        }
        return;
      }
      if (e.target.closest("[data-combo]")) {
        var tip = comboTip(getSel());
        if (tip) { applyCombo(tip); renderSvcList(); renderSide(); updateCtas(); }
        return;
      }
      if (e.target.closest("#clear-search")) {
        svcState.q = ""; $("#busca").value = ""; applyFilter(true); $("#busca").focus();
      }
    });
  }

  /* ------------------------------------------------------------------
   * Agendamento
   * ------------------------------------------------------------------ */
  function qrSvg(seedStr) {
    var N = 25, r = rng(hash(seedStr)), s = "";
    function finder(x, y) {
      return '<rect x="' + x + '" y="' + y + '" width="7" height="7"/><rect x="' + (x + 1) + '" y="' + (y + 1) + '" width="5" height="5" fill="#fff"/><rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3"/>';
    }
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var inF = (x < 8 && y < 8) || (x > N - 9 && y < 8) || (x < 8 && y > N - 9);
        if (!inF && r() < 0.47) s += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
      }
    }
    return '<svg class="qr" viewBox="0 0 ' + N + " " + N + '" role="img" aria-label="QR code ilustrativo, sem valor real" shape-rendering="crispEdges"><g fill="#000">' +
      s + finder(0, 0) + finder(N - 7, 0) + finder(0, N - 7) + "</g></svg>";
  }

  var PIX_FAKE = "00020126DEMONSTRACAO.011BARBEARIA.SEM-VALOR-REAL5204000053039865802BR5913DEMONSTRACAO6304DEMO";

  function initAgendar() {
    var st = { step: 1, date: null, time: null, done: false };
    var params = new URLSearchParams(location.search);
    var wanted = Number(params.get("passo")) || 1;
    var pre = session.get(KEY_PRE, null);
    session.del(KEY_PRE);

    var els = {
      back: $("#back"), foot: $("#foot"), footInfo: $("#foot-info"), footTotal: $("#foot-total"),
      footBtn: $("#foot-btn"), footErr: $("#foot-err"), status: $("#flow-status"), title: $("#flow-title"),
    };

    function sel() { return getSel(); }
    function tot() { return totals(sel()); }
    function payMethod() { var r = $('input[name="pay"]:checked'); return r ? r.value : "pix"; }
    function amountNow() {
      var t = tot().preco;
      return payMethod() === "sinal" ? Math.min(D.pagamento.sinal, t) : t;
    }
    function announce(msg) { els.status.textContent = ""; setTimeout(function () { els.status.textContent = msg; }, 30); }

    /* ---------- passo 1 ---------- */
    function renderPick() {
      var s = sel();
      $("#svc-pick").innerHTML = D.categorias.map(function (c) {
        var list = D.servicos.filter(function (x) { return x.categoria === c.id; });
        return '<p class="cat-mini" id="pk-' + c.id + '">' + esc(c.nome) + '</p><div role="group" aria-labelledby="pk-' + c.id + '">' +
          list.map(function (x) {
            return '<label class="it"><input type="checkbox" value="' + x.id + '"' + (s.indexOf(x.id) >= 0 ? " checked" : "") + '><span class="ck" aria-hidden="true"></span>' +
              '<span class="t"><b>' + esc(x.nome) + '</b><span class="d">' + x.duracao + " min" + (x.categoria === "combos" ? " · combo" : "") + "</span></span>" +
              '<span class="pr">' + (x.aPartirDe ? "<small>a partir de</small>" : "") + money(x.preco, false) + "</span></label>";
          }).join("") + "</div>";
      }).join("");
      renderTip();
    }
    function renderTip() {
      var tip = comboTip(sel()), el = $("#flow-tip");
      el.hidden = !tip;
      el.innerHTML = tip ? tipHtml(tip) : "";
    }

    /* ---------- passo 2 ---------- */
    function dayInfo(d) {
      var sl = slotsFor(d, tot().duracao);
      if (!sl) return { closed: true, free: 0 };
      return { closed: false, free: sl.filter(function (x) { return x.livre; }).length };
    }
    function ensureDate() {
      var days = calendarDays(DIAS_JANELA);
      if (st.date && days.indexOf(st.date) >= 0 && dayInfo(st.date).free > 0) return;
      st.date = null;
      for (var i = 0; i < days.length; i++) { if (dayInfo(days[i]).free > 0) { st.date = days[i]; break; } }
    }
    function renderDays() {
      ensureDate();
      var days = calendarDays(DIAS_JANELA);
      $("#month").textContent = monthLabel(st.date || days[0]);
      $("#dur-label").textContent = sel().map(function (id) { return byId[id].nome; }).join(" + ") + " · " + tot().duracao + " min";
      $("#days").innerHTML = days.map(function (d) {
        var info = dayInfo(d), dt = parseDate(d);
        var label = fmtShort(d) + (info.closed ? ", fechado" : info.free ? ", " + plural(info.free, "horário livre", "horários livres") : ", lotado");
        var dis = info.closed || !info.free;
        return '<button type="button" class="day" data-day="' + d + '" data-weekday="' + dt.getDay() + '" aria-pressed="' + (d === st.date) + '" aria-label="' + label + '"' + (dis ? " disabled" : "") + ">" +
          WD[dt.getDay()] + "<b>" + pad(dt.getDate()) + "</b>" + (info.closed ? "<em>fechado</em>" : !info.free ? "<em>lotado</em>" : "") + "</button>";
      }).join("");
      var on = $('.day[aria-pressed="true"]');
      if (on && on.scrollIntoView) {
        var box = $("#days");
        box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 8);
      }
      renderSlots();
    }
    function renderSlots() {
      var box = $("#slots");
      if (!st.date) { box.innerHTML = '<p class="empty-slots">Nenhum dia com horário livre para essa duração. Tente menos serviços.</p>'; return; }
      var sl = slotsFor(st.date, tot().duracao) || [];
      if (st.time && !sl.some(function (x) { return x.hora === st.time && x.livre; })) st.time = null;
      var groups = {};
      ["Manhã", "Tarde", "Noite"].forEach(function (g) { groups[g] = []; });
      sl.forEach(function (x) { groups[periodOf(x.ini)].push(x); });
      box.innerHTML = Object.keys(groups).filter(function (g) { return groups[g].length; }).map(function (g) {
        var id = "pg-" + norm(g);
        return '<p class="slot-group-label" id="' + id + '">' + g + '</p><div class="slots" role="group" aria-labelledby="' + id + '">' +
          groups[g].map(function (x) {
            return '<button type="button" class="slot" data-slot="' + x.hora + '" aria-pressed="' + (x.hora === st.time) + '"' +
              (x.livre ? ' aria-label="' + x.hora + ', livre"' : ' disabled aria-label="' + x.hora + ", " + x.motivo + '" title="' + x.motivo + '"') + ">" + x.hora + "</button>";
          }).join("") + "</div>";
      }).join("");
    }

    /* ---------- passo 3 ---------- */
    function renderPay() {
      var t = tot(), m = payMethod();
      $("#pay-pix-t").textContent = "Pix · " + money(t.preco);
      var resto = Math.max(0, t.preco - D.pagamento.sinal);
      $("#pay-sinal-d").textContent = "Garante o horário · " + money(resto) + " no local";
      $("#panel-pix").hidden = m === "cartao";
      $("#panel-card").hidden = m !== "cartao";
      $("#pix-amount").textContent = money(amountNow());
      $("#qr-holder").innerHTML = qrSvg(st.date + st.time + m);
      var sel2 = $("#f-parcelas");
      var cur = sel2.value || "1";
      sel2.innerHTML = "";
      for (var i = 1; i <= D.pagamento.parcelasCartao; i++) {
        var o = document.createElement("option");
        o.value = String(i);
        o.textContent = i + "x de " + money(t.preco / i) + (i > 1 ? " sem juros" : "");
        sel2.appendChild(o);
      }
      sel2.value = cur;
      $("#sum3").innerHTML =
        "<div><dt>Quando</dt><dd>" + fmtShort(st.date) + " às " + st.time + "</dd></div>" +
        "<div><dt>Serviços</dt><dd>" + esc(sel().map(function (id) { return byId[id].nome; }).join(" + ")) + "</dd></div>" +
        "<div><dt>Duração</dt><dd>" + t.duracao + " min</dd></div>" +
        "<div><dt>Total</dt><dd>" + (t.aPartirDe ? "a partir de " : "") + money(t.preco) + "</dd></div>";
    }

    function maskPhone(v) {
      var d = v.replace(/\D/g, "").slice(0, 11);
      if (!d) return "";
      if (d.length <= 2) return "(" + d;
      if (d.length <= 7) return "(" + d.slice(0, 2) + ") " + d.slice(2);
      return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
    }
    var validators = {
      "f-nome": function (v) { v = v.trim(); return v.length >= 2 && /[A-Za-zÀ-ÿ]/.test(v) ? "" : "Informe seu nome."; },
      "f-zap": function (v) { return /^\([1-9]\d\) 9\d{4}-\d{4}$/.test(v) ? "" : "Informe um WhatsApp válido, ex.: (11) 91234-5678."; },
    };
    var touched = {};
    function validateField(id) {
      var input = $("#" + id), msg = validators[id](input.value);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
      $("#e-" + id.slice(2)).textContent = msg;
      return !msg;
    }
    function validateForm() {
      var first = null;
      Object.keys(validators).forEach(function (id) { touched[id] = true; if (!validateField(id) && !first) first = id; });
      if (first) { $("#" + first).focus(); return false; }
      return true;
    }

    /* ---------- rodapé e navegação ---------- */
    function renderFootSum() {
      var box = $("#foot-sum");
      if (!box) return;
      var s = sel();
      var html = s.length
        ? '<ul class="items">' + s.map(function (id) {
          var x = byId[id];
          return "<li><div><b>" + esc(x.nome) + "</b><span>" + x.duracao + " min</span></div><b>" + (x.aPartirDe ? "a partir de " : "") + money(x.preco, false) + "</b></li>";
        }).join("") + "</ul>"
        : '<p class="side-empty">Nenhum serviço escolhido ainda.</p>';
      if (st.step >= 2 && st.date) {
        html += '<div class="when"><span>Quando</span><b>' + (st.time ? fmtShort(st.date) + " às " + st.time : "escolha o horário") + "</b></div>";
      }
      if (st.step === 3) {
        var m = payMethod();
        html += '<div class="when"><span>Pagamento</span><b>' + (m === "cartao" ? "Cartão de crédito" : m === "sinal" ? "Sinal via Pix" : "Pix") + "</b></div>";
      }
      box.innerHTML = html;
    }

    function updateFoot() {
      var t = tot(), n = sel().length;
      els.footErr.textContent = "";
      renderFootSum();
      if (st.step === 1) {
        els.footInfo.textContent = n ? plural(n, "serviço", "serviços") + " · " + t.duracao + " min" : "Nenhum serviço escolhido";
        els.footTotal.textContent = (t.aPartirDe ? "a partir de " : "") + money(t.preco);
        els.footBtn.textContent = "Escolher horário →";
      } else if (st.step === 2) {
        els.footInfo.textContent = st.time ? fmtShort(st.date) + " às " + st.time : "Escolha um horário";
        els.footTotal.textContent = money(t.preco);
        els.footBtn.textContent = "Ir para pagamento →";
      } else if (st.step === 3) {
        els.footInfo.textContent = "🔒 Pagamento via Mercado Pago · demonstração";
        els.footTotal.textContent = money(amountNow());
        els.footBtn.textContent = "Confirmar e pagar";
      }
    }

    function show(step, opts) {
      opts = opts || {};
      st.step = step;
      [1, 2, 3, 4].forEach(function (i) { $("#step-" + i).hidden = i !== step; });
      $$("#prog li").forEach(function (li, i) {
        li.classList.toggle("on", i < Math.min(step, 3));
      });
      $("#prog").setAttribute("aria-label", step < 4 ? "Passo " + step + " de 3" : "Agendamento concluído");
      els.back.hidden = step === 4;
      els.foot.hidden = step === 4;
      document.body.classList.toggle("is-done", step === 4);
      els.title.textContent = step === 3 ? "Pagamento" : step === 4 ? "Confirmado" : "Agendar horário";
      if (step === 1) renderPick();
      if (step === 2) renderDays();
      if (step === 3) renderPay();
      updateFoot();
      document.title = (step === 4 ? "Horário confirmado" : "Agendar horário · passo " + step + " de 3") + " — 011 Barbearia Studio";
      if (opts.push) history.pushState({ step: step, pushed: true }, "", "#passo-" + step);
      else if (opts.replace) history.replaceState({ step: step, pushed: !!(history.state && history.state.pushed), done: step === 4 }, "", "#passo-" + step);
      if (!opts.noFocus) {
        window.scrollTo(0, 0);
        var h = $("#step-" + step + " h2");
        if (h) h.focus({ preventScroll: true });
      }
    }

    function canGo(step) {
      if (step >= 2 && !sel().length) { return "Escolha pelo menos 1 serviço para continuar."; }
      if (step >= 3 && !(st.date && st.time && isFree(st.date, st.time, tot().duracao))) { return "Escolha um dia e um horário livre para continuar."; }
      return "";
    }

    function next() {
      var target = st.step + 1;
      var err = canGo(target);
      if (err) { els.footErr.textContent = err; return; }
      show(target, { push: true });
    }

    async function confirmPay() {
      if (!validateForm()) { els.footErr.textContent = "Confira seus dados acima."; return; }
      if (!isFree(st.date, st.time, tot().duracao)) {
        st.time = null;
        show(2, { replace: true });
        els.footErr.textContent = "Esse horário não está mais livre. Escolha outro.";
        return;
      }
      var btn = els.footBtn;
      btn.disabled = true; btn.setAttribute("aria-busy", "true");
      btn.textContent = "Confirmando pagamento…";
      announce("Confirmando pagamento…");
      await wait(1000);

      var t = tot(), m = payMethod(), parcelas = m === "cartao" ? Number($("#f-parcelas").value || 1) : 1;
      var bk = {
        id: "011-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
        servicos: sel().map(function (id) { var s = byId[id]; return { id: s.id, nome: s.nome, preco: s.preco, duracao: s.duracao }; }),
        data: st.date,
        hora: st.time,
        duracao: t.duracao,
        total: t.preco,
        pagamento: m,
        parcelas: parcelas,
        valorPago: m === "sinal" ? Math.min(D.pagamento.sinal, t.preco) : t.preco,
        nome: $("#f-nome").value.trim(),
        whatsapp: $("#f-zap").value,
        status: m === "sinal" ? "Sinal pago" : "Pago",
        criadoEm: new Date().toISOString(),
      };
      var list = bookings();
      list.push(bk);
      var saved = local.ok && saveBookings(list);
      setSel([]);
      renderDone(bk, saved);
      btn.disabled = false; btn.removeAttribute("aria-busy");
      st.done = true;
      show(4, { replace: true });
      announce("Horário confirmado. Pagamento aprovado.");
    }

    function payLabel(bk) {
      if (bk.pagamento === "cartao") return "Pago no cartão (" + bk.parcelas + "x)";
      if (bk.pagamento === "sinal") return "Sinal pago via Pix";
      return "Pago via Pix";
    }

    function renderDone(bk, saved) {
      $("#done-warn").hidden = !!saved;
      var rows = [
        ["Quando", fmtShort(bk.data) + " · " + bk.hora],
        ["Serviços", bk.servicos.map(function (s) { return s.nome; }).join(" + ")],
        ["Duração", bk.duracao + " min"],
        ["Barbeiro", D.negocio.barbeiro],
        ["Local", D.negocio.endereco + " – " + D.negocio.bairro],
        ["Nome", bk.nome],
      ];
      var html = rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("");
      if (bk.pagamento === "sinal") html += "<div><dt>Restante no local</dt><dd>" + money(bk.total - bk.valorPago) + "</dd></div>";
      html += '<div class="total"><dt>' + payLabel(bk) + "</dt><dd>" + money(bk.valorPago) + "</dd></div>";
      $("#done-list").innerHTML = html;
    }

    /* ---------- eventos ---------- */
    $("#svc-pick").addEventListener("change", function (e) {
      if (e.target.type !== "checkbox") return;
      var s = sel(), id = e.target.value, i = s.indexOf(id);
      if (e.target.checked && i < 0) s.push(id);
      if (!e.target.checked && i >= 0) s.splice(i, 1);
      setSel(s);
      renderTip(); updateFoot();
    });
    $("#flow-tip").addEventListener("click", function (e) {
      if (!e.target.closest("[data-combo]")) return;
      var tip = comboTip(sel());
      if (tip) { applyCombo(tip); renderPick(); updateFoot(); var cb = $('#svc-pick input[value="' + tip.combo.id + '"]'); if (cb) cb.focus(); announce(tip.combo.nome + " adicionado no lugar dos serviços separados."); }
    });
    $("#days").addEventListener("click", function (e) {
      var b = e.target.closest("[data-day]");
      if (!b || b.disabled) return;
      st.date = b.getAttribute("data-day"); st.time = null;
      $$("#days .day").forEach(function (d) { d.setAttribute("aria-pressed", String(d === b)); });
      $("#month").textContent = monthLabel(st.date);
      renderSlots(); updateFoot();
    });
    $("#slots").addEventListener("click", function (e) {
      var b = e.target.closest("[data-slot]");
      if (!b || b.disabled) return;
      st.time = b.getAttribute("data-slot");
      $$("#slots .slot").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      updateFoot();
      announce(fmtShort(st.date) + " às " + st.time + " escolhido.");
    });
    $("#pay-form").addEventListener("change", function (e) {
      if (e.target.name === "pay") { renderPay(); updateFoot(); }
    });
    $("#pay-form").addEventListener("submit", function (e) { e.preventDefault(); confirmPay(); });
    var zap = $("#f-zap");
    zap.addEventListener("input", function () { zap.value = maskPhone(zap.value); if (touched["f-zap"]) validateField("f-zap"); });
    $("#f-nome").addEventListener("input", function () { if (touched["f-nome"]) validateField("f-nome"); });
    Object.keys(validators).forEach(function (id) {
      $("#" + id).addEventListener("blur", function () {
        if (!$("#" + id).value && !touched[id]) return;
        touched[id] = true; validateField(id);
      });
    });
    $("#copy-pix").addEventListener("click", function () {
      var msg = "Código de exemplo copiado. É só demonstração: esse código não paga nada.";
      function fallback() {
        var ta = document.createElement("textarea");
        ta.value = PIX_FAKE; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
        document.body.removeChild(ta);
        $("#copy-status").textContent = ok ? msg : "Não deu pra copiar automaticamente. Nesta demonstração o código é fictício.";
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(PIX_FAKE).then(function () { $("#copy-status").textContent = msg; }, fallback);
      } else fallback();
    });
    els.footBtn.addEventListener("click", function () {
      if (st.step === 3) confirmPay();
      else next();
    });
    els.back.addEventListener("click", function () {
      if (st.step === 1) {
        var ref = document.referrer;
        if (ref && ref.indexOf(location.origin) === 0 && history.length > 1) history.back();
        else location.href = "index.html";
        return;
      }
      if (history.state && history.state.pushed) history.back();
      else show(st.step - 1, { replace: true });
    });
    window.addEventListener("popstate", function (e) {
      if (st.done) { location.href = "index.html"; return; }
      var step = (e.state && e.state.step) || 1;
      if (canGo(step)) step = 1;
      show(step, {});
    });

    // Estado inicial
    $("#pix-code").textContent = PIX_FAKE.slice(0, 22) + "…";
    var start = 1;
    if (wanted >= 2 && sel().length) {
      start = 2;
      if (pre && pre.data && hoursFor(pre.data)) {
        st.date = pre.data;
        if (pre.hora && isFree(pre.data, pre.hora, tot().duracao)) {
          st.time = pre.hora;
          if (wanted >= 3) start = 3;
        }
      }
    }
    show(start, { replace: true, noFocus: true });
  }

  /* ------------------------------------------------------------------
   * Meus agendamentos
   * ------------------------------------------------------------------ */
  function bookingDate(b) { var d = parseDate(b.data), m = toMin(b.hora); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return d; }

  function bookingCard(b, past) {
    var svc = (b.servicos || []).map(function (s) { return s.nome; }).join(" + ");
    var pago = b.pagamento === "cartao" ? "no cartão (" + b.parcelas + "x)" : "via Pix";
    return '<li class="bk' + (past ? " bk-past" : "") + '" data-id="' + esc(b.id) + '"><div>' +
      '<div class="bk-top"><span class="bk-when">' + fmtShort(b.data) + " · " + esc(b.hora) + '</span><span class="status' + (b.pagamento === "sinal" ? " sinal" : "") + '">' + esc(b.status) + "</span></div>" +
      '<p class="bk-svc">' + esc(svc) + "</p>" +
      '<div class="bk-meta"><span>Duração <b>' + b.duracao + " min</b></span><span>Total <b>" + money(b.total) + "</b></span>" +
      "<span>Pago <b>" + money(b.valorPago) + " " + pago + "</b></span>" +
      (b.nome ? "<span>Nome <b>" + esc(b.nome) + "</b></span>" : "") + "</div></div>" +
      (past ? "" : '<div class="bk-actions"><button type="button" class="btn btn-ghost btn-small" data-cancel-id="' + esc(b.id) + '">Cancelar<span class="sr"> agendamento de ' + fmtShort(b.data) + " às " + esc(b.hora) + "</span></button></div>") +
      "</li>";
  }

  function renderPlano() {
    var box = $("#mine-plano");
    if (!box) return;
    var p = local.get(KEY_PLANO, null);
    box.innerHTML = p
      ? '<div class="plan-active"><div><span>Clube 011 · plano mensal ativo</span><b>' + esc(p.nome) + "</b><span>" + money(p.preco, false) +
        '/mês · cobrança mensal no cartão (demonstração)</span></div><button type="button" class="btn btn-ghost btn-small" id="cancel-plano">Cancelar plano</button></div>'
      : "";
  }

  function renderMine() {
    renderPlano();
    var root = $("#mine-list");
    var aj = ajustes(), now = new Date();
    var ROT = { cancelado: "Cancelado pela barbearia", atendido: "Atendido", faltou: "Não compareceu" };
    var list = realBookings().map(function (b) { b = withAj(b, aj); if (ROT[b.atendimento]) { b.status = ROT[b.atendimento]; b.encerrado = true; } return b; });
    var prox = list.filter(function (b) { return !b.encerrado && bookingDate(b) >= now; }).sort(function (a, b) { return bookingDate(a) - bookingDate(b); });
    var ant = list.filter(function (b) { return b.encerrado || bookingDate(b) < now; }).sort(function (a, b) { return bookingDate(b) - bookingDate(a); });
    if (!list.length) {
      root.innerHTML = '<div class="mine-empty"><p>Nenhum agendamento salvo neste navegador.</p><a class="btn btn-primary" href="agendar.html" data-agendar>Agendar horário</a></div>';
      updateCtas();
      return;
    }
    var html = '<h2 id="h-prox">Próximos <span class="note">(' + prox.length + ")</span></h2>";
    html += prox.length ? '<ul class="bk-list" aria-labelledby="h-prox">' + prox.map(function (b) { return bookingCard(b, false); }).join("") + "</ul>" : '<p class="note">Nenhum agendamento futuro.</p>';
    if (ant.length) html += '<h2 id="h-ant">Anteriores <span class="note">(' + ant.length + ')</span></h2><ul class="bk-list" aria-labelledby="h-ant">' + ant.map(function (b) { return bookingCard(b, true); }).join("") + "</ul>";
    root.innerHTML = html;
  }

  function initMine() {
    $("#mine-warn").hidden = local.ok;
    renderMine();
    document.addEventListener("click", function (e) {
      var c = e.target.closest("[data-cancel-id]");
      if (c) {
        var id = c.getAttribute("data-cancel-id");
        var b = bookings().filter(function (x) { return x.id === id; })[0];
        if (!b) return;
        $("#dlg-cancel-t2").textContent = fmtShort(b.data) + " às " + b.hora + " · " + (b.servicos || []).map(function (s) { return s.nome; }).join(" + ");
        askDialog($("#dlg-cancel"), "Cancelar este agendamento?").then(function (ok) {
          if (!ok) return;
          saveBookings(bookings().filter(function (x) { return x.id !== id; }));
          renderMine();
          $("#mine-title").focus();
          toast("Agendamento cancelado. O horário ficou livre de novo.");
        });
        return;
      }
      if (e.target.closest("#cancel-plano")) {
        askDialog($("#dlg-plano"), "Cancelar o plano?").then(function (ok) {
          if (!ok) return;
          local.del(KEY_PLANO); renderPlano(); $("#mine-title").focus();
          toast("Plano cancelado.");
        });
        return;
      }
      if (e.target.closest("#clear-demo")) {
        askDialog($("#dlg-clear"), "Limpar todos os dados da demonstração?").then(function (ok) {
          if (!ok) return;
          var ses = sessao();
          local.clearPrefix(); session.clearPrefix(); memSel = [];
          if (ses) local.set(KEY_SESSAO, ses);
          renderMine(); updateCtas();
          $("#mine-title").focus();
          toast("Dados da demonstração apagados.");
        });
      }
    });
  }

  /* ------------------------------------------------------------------
   * Painel do administrador
   * ------------------------------------------------------------------ */
  var PAG = { pix: "Pix", cartao: "Cartão", sinal: "Sinal" };
  var ST = { agendado: "Agendado", atendido: "Atendido", faltou: "Não compareceu", cancelado: "Cancelado" };
  function weekStart(str) { var d = parseDate(str); d.setDate(d.getDate() - d.getDay()); return ymd(d); }
  function payText(b) {
    if (b.pagamento === "sinal") {
      var falta = Number(b.total) - Number(b.valorPago);
      return "Sinal de " + money(b.valorPago, false) + " pago" + (falta > 0 ? " · falta " + money(falta, false) + " no local" : "");
    }
    return "Pago no " + (b.pagamento === "cartao" ? "cartão" + (b.parcelas > 1 ? " em " + b.parcelas + "x" : "") : "Pix");
  }

  function initAdmin() {
    var st = { tab: "agenda", view: "dia", date: todayStr() };
    var tabs = $$('[role="tab"]');

    function showTab(name, focus) {
      st.tab = name;
      tabs.forEach(function (t) {
        var on = t.id === "tab-" + name;
        t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
        $("#" + t.getAttribute("aria-controls")).hidden = !on;
        if (on && focus) t.focus();
      });
      ({ agenda: renderAgenda, bloqueios: renderBloqueios, horarios: renderHorarios, servicos: renderServicos, recebimentos: renderRecebimentos })[name]();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { showTab(t.id.slice(4)); });
      t.addEventListener("keydown", function (e) {
        var k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (e.key === "Home") k = -i; if (e.key === "End") k = tabs.length - 1 - i;
        if (k == null) return;
        e.preventDefault();
        showTab(tabs[(i + k + tabs.length) % tabs.length].id.slice(4), true);
      });
    });

    /* ---------- Agenda ---------- */
    function apCard(b) {
      var ini = toMin(b.hora), fim = ini + Number(b.duracao), svc = (b.servicos || []).map(function (x) { return x.nome; }).join(" + ");
      var start = parseDate(b.data); start.setMinutes(ini);
      var futuro = start > new Date(), quem = " de " + esc(b.nome) + " às " + esc(b.hora);
      var acts = "";
      if (b.atendimento === "agendado") {
        if (!futuro) acts += '<button type="button" class="btn btn-small btn-ok" data-ap="atendido" data-id="' + esc(b.id) + '">Atendido<span class="sr">' + quem + "</span></button>" +
          '<button type="button" class="btn btn-ghost btn-small" data-ap="faltou" data-id="' + esc(b.id) + '">Não compareceu<span class="sr">' + quem + "</span></button>";
        else acts += '<button type="button" class="btn btn-ghost btn-small" data-ap="remarcar" data-id="' + esc(b.id) + '">Remarcar<span class="sr">' + quem + "</span></button>" +
          '<button type="button" class="btn btn-ghost btn-small btn-danger" data-ap="cancelar" data-id="' + esc(b.id) + '">Cancelar<span class="sr">' + quem + "</span></button>";
      } else {
        acts += '<button type="button" class="link-quiet" data-ap="desfazer" data-id="' + esc(b.id) + '">Desfazer<span class="sr"> status' + quem + "</span></button>";
      }
      return '<li class="ap ap-' + b.atendimento + '">' +
        '<div class="ap-time"><b>' + esc(b.hora) + "</b><span>até " + hhmm(fim) + "</span></div>" +
        '<div class="ap-main"><b class="ap-name">' + esc(b.nome || "Cliente") + "</b>" + (b.exemplo ? '<span class="mini-tag">exemplo</span>' : '<span class="mini-tag mini-site">pelo site</span>') +
        '<span class="ap-svc">' + esc(svc) + " · " + b.duracao + " min · " + money(Number(b.total), false) + "</span>" +
        '<span class="ap-pay pay-' + b.pagamento + '">' + payText(b) + "</span></div>" +
        '<div class="ap-side"><span class="badge st-' + b.atendimento + '">' + ST[b.atendimento] + '</span><div class="ap-actions">' + acts + "</div></div></li>";
    }
    function blockRow(b) {
      return '<li class="ap ap-bloq"><div class="ap-time"><b>' + esc(b.ini) + "</b><span>até " + esc(b.fim) + '</span></div><div class="ap-main"><b>' + esc(b.motivo) + "</b><span class=\"ap-svc\">Horário bloqueado" + (b.todoDia ? " (todos os dias)" : "") + "</span></div></li>";
    }
    function dayHtml(str, withHead) {
      var h = hoursFor(str), aps = appointmentsOn(str), blq = h ? blocksOn(str).filter(function (b) { return !b.diaInteiro; }) : [];
      var full = bloqueios().filter(function (b) { return b.diaInteiro && b.data === str; })[0];
      var ativos = aps.filter(function (b) { return b.atendimento !== "cancelado"; });
      var head = withHead ? '<h3 class="ag-day">' + fmtShort(str) + (str === todayStr() ? " · hoje" : "") + "<span>" +
        (h ? plural(ativos.length, "cliente", "clientes") : full ? esc(full.motivo) : "Fechado") + "</span></h3>" : "";
      var items = aps.map(function (b) { return { t: toMin(b.hora), html: apCard(b) }; })
        .concat(blq.map(function (b) { return { t: toMin(b.ini), html: blockRow(b) }; }))
        .sort(function (a, b) { return a.t - b.t; }).map(function (x) { return x.html; }).join("");
      var empty = !h ? (full ? "Dia bloqueado: " + esc(full.motivo) + "." : "Barbearia fechada neste dia.") : "Nenhum cliente marcado.";
      return head + (items ? '<ul class="ap-list">' + items + "</ul>" : '<p class="ap-empty">' + empty + "</p>");
    }
    function renderAgenda() {
      $$("[data-view]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-view") === st.view)); });
      var days = [];
      if (st.view === "dia") days = [st.date];
      else { var w0 = weekStart(st.date); for (var i = 0; i < 7; i++) days.push(addDays(w0, i)); }
      $("#ag-label").textContent = st.view === "dia"
        ? fmtShort(st.date) + (st.date === todayStr() ? " · hoje" : "")
        : "Semana de " + fmtShort(days[0]).slice(5) + " a " + fmtShort(days[6]).slice(5);
      var all = [];
      days.forEach(function (d) { all = all.concat(appointmentsOn(d)); });
      var vivos = all.filter(function (b) { return b.atendimento !== "cancelado"; });
      var previsto = vivos.reduce(function (a, b) { return a + Number(b.total); }, 0);
      var pago = vivos.reduce(function (a, b) { return a + Number(b.valorPago); }, 0);
      $("#ag-resumo").innerHTML = "<b>" + plural(vivos.length, "cliente", "clientes") + "</b> · " + money(previsto, false) + " em serviços · " +
        money(pago, false) + " já pago online" + (previsto > pago ? " · " + money(previsto - pago, false) + " a receber no local" : "");
      $("#ag-list").innerHTML = days.map(function (d) { return '<div class="ag-block">' + dayHtml(d, st.view === "semana") + "</div>"; }).join("");
    }
    function findAp(id) {
      var orig = id.indexOf("ex-") === 0 ? id.slice(3, 13) : null, aj = ajustes()[id] || {};
      var cands = [aj.data, orig, st.date].filter(Boolean);
      for (var i = 0; i < cands.length; i++) { var f = appointmentsOn(cands[i]).filter(function (b) { return b.id === id; })[0]; if (f) return f; }
      var r = realBookings().filter(function (b) { return b.id === id; })[0];
      return r ? withAj(r, ajustes()) : null;
    }
    function confirmar(titulo, msg, botao) {
      $("#dc-t").textContent = titulo; $("#dc-msg").textContent = msg; $("#dc-ok").textContent = botao;
      return askDialog($("#dlg-confirm"), titulo + " " + msg);
    }
    function remarcar(b) {
      var dSel = $("#rm-data"), hSel = $("#rm-hora");
      $("#rm-info").textContent = b.nome + " · " + (b.servicos || []).map(function (x) { return x.nome; }).join(" + ") + " · " + b.duracao + " min. Hoje marcado para " + fmtShort(b.data) + " às " + b.hora + ".";
      var dias = calendarDays(DIAS_JANELA).filter(function (d) { return hoursFor(d); });
      dSel.innerHTML = dias.map(function (d) { return '<option value="' + d + '"' + (d === b.data ? " selected" : "") + ">" + fmtShort(d) + "</option>"; }).join("");
      function fillHoras() {
        var livres = (slotsFor(dSel.value, Number(b.duracao), b.id) || []).filter(function (x) { return x.livre; });
        hSel.innerHTML = livres.length ? livres.map(function (x) { return '<option value="' + x.hora + '">' + x.hora + "</option>"; }).join("") : '<option value="">Sem horário livre neste dia</option>';
      }
      dSel.onchange = fillHoras; fillHoras();
      askDialog($("#dlg-remarcar"), "Remarcar?").then(function (ok) {
        if (!ok) return;
        if (!hSel.value) { toast("Esse dia não tem horário livre para " + b.duracao + " min. Escolha outro dia."); return; }
        setAjuste(b.id, { data: dSel.value, hora: hSel.value });
        st.date = dSel.value; renderAgenda();
        toast("Remarcado para " + fmtShort(dSel.value) + " às " + hSel.value + ".");
      });
    }
    $("#p-agenda").addEventListener("click", function (e) {
      var v = e.target.closest("[data-view]");
      if (v) { st.view = v.getAttribute("data-view"); renderAgenda(); return; }
      var n = e.target.closest("[data-nav]");
      if (n) {
        var k = Number(n.getAttribute("data-nav"));
        st.date = k === 0 ? todayStr() : addDays(st.date, k * (st.view === "dia" ? 1 : 7));
        renderAgenda(); return;
      }
      var a = e.target.closest("[data-ap]");
      if (!a) return;
      var id = a.getAttribute("data-id"), acao = a.getAttribute("data-ap"), b = findAp(id);
      if (!b) return;
      if (acao === "atendido" || acao === "faltou") { setAjuste(id, { atendimento: acao }); renderAgenda(); toast(b.nome + ": " + ST[acao].toLowerCase() + "."); }
      else if (acao === "desfazer") { setAjuste(id, { atendimento: b.exemplo ? "agendado" : null }); renderAgenda(); toast("Status desfeito: voltou para agendado."); }
      else if (acao === "remarcar") remarcar(b);
      else if (acao === "cancelar") {
        confirmar("Cancelar este horário?", b.nome + " · " + fmtShort(b.data) + " às " + b.hora + ". O horário volta a ficar livre no site.", "Cancelar horário").then(function (ok) {
          if (!ok) return;
          setAjuste(id, { atendimento: "cancelado" }); renderAgenda(); toast("Horário cancelado. Ele já aparece livre no site.");
        });
      }
    });

    /* ---------- Bloqueios ---------- */
    var bqData = $("#bq-data");
    bqData.min = todayStr(); bqData.max = addDays(todayStr(), 90); bqData.value = todayStr();
    function bqSync() {
      var todo = $('input[name="bq-quando"]:checked').value === "todo-dia";
      $("#bq-data-f").hidden = todo;
      if (todo) $("#bq-inteiro").checked = false;
      $("#bq-inteiro").disabled = todo;
      $("#bq-horas").hidden = $("#bq-inteiro").checked;
    }
    $("#bq-motivo").addEventListener("change", function (e) {
      var m = e.target.value;
      if (m === "Almoço") { $("#bq-inteiro").checked = false; $("#bq-ini").value = "12:00"; $("#bq-fim").value = "13:00"; }
      if (m === "Folga" || m === "Feriado") { $$('input[name="bq-quando"]')[0].checked = true; $("#bq-inteiro").checked = true; }
      bqSync();
    });
    $$('input[name="bq-quando"]').concat([$("#bq-inteiro")]).forEach(function (el) { el.addEventListener("change", bqSync); });
    function renderBloqueios() {
      bqSync();
      var list = bloqueios().slice().sort(function (a, b) { return (a.todoDia ? "0" : a.data || "").localeCompare(b.todoDia ? "0" : b.data || "") || (a.ini || "").localeCompare(b.ini || ""); });
      $("#bq-list").innerHTML = list.length ? list.map(function (b) {
        var quando = b.todoDia ? "Todos os dias" : fmtShort(b.data);
        var horas = b.diaInteiro ? "dia inteiro" : b.ini + "–" + b.fim;
        return '<li><div><b>' + esc(b.motivo) + "</b><span>" + quando + " · " + horas + '</span></div><button type="button" class="btn btn-ghost btn-small" data-bq-del="' + esc(b.id) + '">Remover<span class="sr"> bloqueio ' + esc(b.motivo) + ", " + quando + "</span></button></li>";
      }).join("") : '<li class="ap-empty">Nenhum horário bloqueado.</li>';
    }
    $("#bq-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#bq-err"); err.textContent = "";
      var todo = $('input[name="bq-quando"]:checked').value === "todo-dia", inteiro = $("#bq-inteiro").checked;
      var b = { id: "bq-" + Date.now().toString(36), motivo: $("#bq-motivo").value, todoDia: todo, diaInteiro: inteiro, data: todo ? null : bqData.value, ini: $("#bq-ini").value, fim: $("#bq-fim").value };
      if (!todo && (!b.data || b.data < todayStr())) { err.textContent = "Escolha uma data de hoje em diante."; bqData.focus(); return; }
      if (!inteiro && (!b.ini || !b.fim || b.ini >= b.fim)) { err.textContent = "O horário final precisa ser depois do inicial."; $("#bq-fim").focus(); return; }
      if (inteiro) { b.ini = "00:00"; b.fim = "23:59"; }
      var conflito = 0;
      if (!todo) conflito = appointmentsOn(b.data).filter(function (a) {
        if (a.atendimento === "cancelado") return false;
        var i = toMin(a.hora), f = i + Number(a.duracao);
        return i < toMin(b.fim) && toMin(b.ini) < f;
      }).length;
      var list = bloqueios(); list.push(b); local.set(KEY_BLOQ, list);
      renderBloqueios();
      toast("Bloqueado: " + b.motivo + (conflito ? ". Atenção: " + plural(conflito, "cliente já marcado continua", "clientes já marcados continuam") + " na agenda — remarque ou cancele." : ". O site já não oferece esse horário."));
    });
    $("#bq-list").addEventListener("click", function (e) {
      var d = e.target.closest("[data-bq-del]");
      if (!d) return;
      local.set(KEY_BLOQ, bloqueios().filter(function (b) { return b.id !== d.getAttribute("data-bq-del"); }));
      renderBloqueios(); $("#bq-form h2").setAttribute("tabindex", "-1"); $("#bq-form h2").focus();
      toast("Bloqueio removido. O horário voltou para o site.");
    });

    /* ---------- Horário de funcionamento ---------- */
    var PADRAO = JSON.parse(JSON.stringify(window.DATA_011_PADRAO || {}));
    function renderHorarios() {
      [0, 1, 2, 3, 4, 5, 6].forEach(function (wd) {
        var h = D.agenda.horarios[wd], open = $("#hr-open-" + wd);
        open.checked = !!h;
        $("#hr-ini-" + wd).value = h ? h[0] : "09:00"; $("#hr-fim-" + wd).value = h ? h[1] : "18:00";
        $("#hr-ini-" + wd).disabled = $("#hr-fim-" + wd).disabled = !h;
      });
      $("#hr-intervalo").value = String(D.agenda.intervalo); $("#hr-pausa").value = String(D.agenda.pausa || 0);
    }
    $("#hr-form").addEventListener("change", function (e) {
      var m = /^hr-open-(\d)$/.exec(e.target.id);
      if (m) $("#hr-ini-" + m[1]).disabled = $("#hr-fim-" + m[1]).disabled = !e.target.checked;
    });
    $("#hr-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#hr-err"), hs = {}; err.textContent = "";
      for (var wd = 0; wd < 7; wd++) {
        if (!$("#hr-open-" + wd).checked) { hs[wd] = null; continue; }
        var a = $("#hr-ini-" + wd).value, b = $("#hr-fim-" + wd).value;
        if (!a || !b || a >= b) { err.textContent = "Confira " + $('tr[data-wd="' + wd + '"] th').textContent + ": o horário de fechar precisa ser depois do de abrir."; $("#hr-fim-" + wd).focus(); return; }
        hs[wd] = [a, b];
      }
      var cfg = { horarios: hs, intervalo: Number($("#hr-intervalo").value), pausa: Number($("#hr-pausa").value) };
      local.set(KEY_CFG, cfg);
      D.agenda.horarios = hs; D.agenda.intervalo = cfg.intervalo; D.agenda.pausa = cfg.pausa;
      toast("Horários salvos. O site já usa os novos horários.");
    });
    $("#hr-reset").addEventListener("click", function () {
      local.del(KEY_CFG);
      D.agenda.horarios = JSON.parse(JSON.stringify(PADRAO.horarios)); D.agenda.intervalo = PADRAO.intervalo; D.agenda.pausa = 0;
      renderHorarios(); toast("Horários padrão restaurados.");
    });

    /* ---------- Serviços e preços ---------- */
    $("#sv-cat").innerHTML = D.categorias.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + "</option>"; }).join("");
    function salvarServicos(list) { local.set(KEY_SVC, list); setServicos(list); }
    function renderServicos() {
      $("#sv-list").innerHTML = D.categorias.map(function (c) {
        var list = D.todosServicos.filter(function (x) { return x.categoria === c.id; });
        if (!list.length) return "";
        return '<h3 class="sv-cat-t">' + esc(c.nome) + "</h3>" + list.map(function (x) {
          var pausado = x.ativo === false, id = esc(x.id);
          return '<form class="sv-row' + (pausado ? " paused" : "") + '" data-sv="' + id + '" novalidate>' +
            '<div class="sv-f sv-f-nome"><label for="n-' + id + '">Nome</label><input id="n-' + id + '" type="text" maxlength="40" value="' + esc(x.nome) + '"></div>' +
            '<div class="sv-f"><label for="p-' + id + '">Preço (R$)</label><input id="p-' + id + '" type="number" min="1" step="1" inputmode="numeric" value="' + x.preco + '"></div>' +
            '<div class="sv-f"><label for="d-' + id + '">Duração (min)</label><input id="d-' + id + '" type="number" min="5" step="5" inputmode="numeric" value="' + x.duracao + '"></div>' +
            '<div class="sv-btns">' + (pausado ? '<span class="badge st-pausado">Pausado</span>' : "") +
            '<button type="submit" class="btn btn-primary btn-small">Salvar<span class="sr"> ' + esc(x.nome) + "</span></button>" +
            '<button type="button" class="btn btn-ghost btn-small" data-sv-toggle="' + id + '">' + (pausado ? "Reativar" : "Pausar") + '<span class="sr"> ' + esc(x.nome) + "</span></button></div></form>";
        }).join("");
      }).join("");
    }
    function numOk(v, min) { var n = Number(v); return v !== "" && isFinite(n) && n >= min ? Math.round(n) : null; }
    $("#sv-list").addEventListener("submit", function (e) {
      var f = e.target.closest("[data-sv]");
      if (!f) return;
      e.preventDefault();
      var id = f.getAttribute("data-sv"), nome = $("#n-" + id).value.trim(), preco = numOk($("#p-" + id).value, 1), dur = numOk($("#d-" + id).value, 5);
      if (!nome || preco == null || dur == null) { toast("Confira nome, preço (mínimo R$ 1) e duração (mínimo 5 min)."); return; }
      salvarServicos(D.todosServicos.map(function (x) { return x.id === id ? Object.assign({}, x, { nome: nome, preco: preco, duracao: dur }) : x; }));
      toast(nome + " salvo: " + money(preco, false) + " · " + dur + " min.");
    });
    $("#sv-list").addEventListener("click", function (e) {
      var t = e.target.closest("[data-sv-toggle]");
      if (!t) return;
      var id = t.getAttribute("data-sv-toggle"), x = byId[id], pausar = x.ativo !== false;
      if (pausar && D.servicos.length <= 1) { toast("Deixe pelo menos um serviço ativo."); return; }
      salvarServicos(D.todosServicos.map(function (y) { return y.id === id ? Object.assign({}, y, { ativo: !pausar }) : y; }));
      renderServicos();
      var again = $('[data-sv-toggle="' + id + '"]'); if (again) again.focus();
      toast(x.nome + (pausar ? " pausado: não aparece mais no site." : " reativado: voltou para o site."));
    });
    $("#sv-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#sv-err"); err.textContent = "";
      var nome = $("#sv-nome").value.trim(), preco = numOk($("#sv-preco").value, 1), dur = numOk($("#sv-dur").value, 5), cat = $("#sv-cat").value;
      if (!nome) { err.textContent = "Dê um nome ao serviço."; $("#sv-nome").focus(); return; }
      if (preco == null) { err.textContent = "Informe o preço (mínimo R$ 1)."; $("#sv-preco").focus(); return; }
      if (dur == null) { err.textContent = "Informe a duração (mínimo 5 min)."; $("#sv-dur").focus(); return; }
      var novo = { id: "sv-" + Date.now().toString(36), categoria: cat, nome: nome, descricao: $("#sv-desc").value.trim() || " ", duracao: dur, preco: preco,
        icone: cat === "barba" ? "navalha" : cat === "combos" ? "coroa" : "tesoura" };
      salvarServicos(D.todosServicos.concat([novo]));
      e.target.reset(); renderServicos();
      toast(nome + " adicionado. Já aparece no site.");
    });
    $("#sv-reset").addEventListener("click", function () {
      confirmar("Restaurar serviços originais?", "Os preços, durações e serviços voltam ao que eram no começo da demonstração.", "Restaurar").then(function (ok) {
        if (!ok) return;
        local.del(KEY_SVC); setServicos(JSON.parse(JSON.stringify(PADRAO.servicos))); renderServicos(); toast("Serviços originais restaurados.");
      });
    });

    /* ---------- Recebimentos ---------- */
    function renderRecebimentos() {
      var hoje = todayStr(), mes = hoje.slice(0, 8) + "01", sem = weekStart(hoje);
      var ini = sem < mes ? sem : mes, fim = addDays(hoje, DIAS_JANELA), all = [];
      for (var d = ini; d <= fim; d = addDays(d, 1)) all = all.concat(appointmentsOn(d));
      var vistos = {};
      all = all.filter(function (b) { if (vistos[b.id] || b.atendimento === "cancelado") return false; vistos[b.id] = 1; return true; });
      function soma(desde) {
        var r = { total: 0, n: 0, pix: 0, cartao: 0, sinal: 0 };
        all.forEach(function (b) { if (b.pagoEm >= desde && b.pagoEm <= hoje) { r.total += Number(b.valorPago); r[b.pagamento] += Number(b.valorPago); r.n++; } });
        return r;
      }
      var cards = [["Hoje", soma(hoje)], ["Esta semana", soma(sem)], ["Este mês", soma(mes)]];
      $("#rc-cards").innerHTML = cards.map(function (c) {
        var r = c[1];
        return '<article class="rc-card"><h2>' + c[0] + '</h2><p class="rc-total">' + money(r.total) + '</p><p class="note">' + plural(r.n, "pagamento", "pagamentos") + "</p>" +
          '<ul class="rc-rows"><li><span><i class="dot pix"></i>Pix</span><b>' + money(r.pix) + '</b></li><li><span><i class="dot cartao"></i>Cartão</span><b>' + money(r.cartao) +
          '</b></li><li><span><i class="dot sinal"></i>Sinais</span><b>' + money(r.sinal) + "</b></li></ul></article>";
      }).join("");
      var aReceber = all.filter(function (b) { return b.pagamento === "sinal" && b.atendimento === "agendado" && b.data >= hoje; })
        .reduce(function (a, b) { return a + Number(b.total) - Number(b.valorPago); }, 0);
      $("#rc-note").textContent = "Conta pela data do pagamento online. Cancelados não entram. Restante dos sinais a receber no local nos próximos dias: " + money(aReceber) +
        ". Valores de exemplo somados aos agendamentos feitos neste navegador.";
    }

    var ses = sessao();
    if (ses && ses.nome) $("#adm-title").textContent = "Olá, " + ses.nome;
    showTab("agenda");
  }

  /* ------------------------------------------------------------------
   * Início
   * ------------------------------------------------------------------ */
  function initLogin() {
    var form = $("#login-form"), err = $("#l-err"), em = $("#l-email"), pw = $("#l-senha");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      err.textContent = "";
      var email = em.value.trim().toLowerCase(), senha = pw.value;
      if (!email || !senha) { err.textContent = "Preencha o e-mail e a senha."; (email ? pw : em).focus(); return; }
      var acc = (D.acessos || []).filter(function (a) { return a.email === email && a.senha === senha; })[0];
      if (!acc) { err.textContent = "E-mail ou senha incorretos."; pw.value = ""; pw.focus(); return; }
      if (!local.set(KEY_SESSAO, { perfil: acc.perfil, email: acc.email, nome: acc.nome })) {
        err.textContent = "Este navegador não permite salvar dados (modo privado?). Abra em uma janela normal."; return;
      }
      location.href = acc.perfil === "admin" ? "admin.html" : "index.html";
    });
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-sair]")) local.del(KEY_SESSAO);
  });

  function initTheme() {
    var root = document.documentElement;
    var SUN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
    var MOON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/></svg>';
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "theme-btn";
    function paint() {
      var light = root.getAttribute("data-theme") === "light";
      btn.innerHTML = light ? MOON : SUN;
      btn.setAttribute("aria-label", light ? "Ativar tema escuro" : "Ativar tema claro");
      btn.title = btn.getAttribute("aria-label");
      var mc = $('meta[name="theme-color"]'); if (mc) mc.content = light ? "#f5f8fd" : "#07090c";
    }
    btn.addEventListener("click", function () {
      var light = root.getAttribute("data-theme") !== "light";
      root.classList.add("no-tr"); setTimeout(function () { root.classList.remove("no-tr"); }, 60);
      if (light) root.setAttribute("data-theme", "light"); else root.removeAttribute("data-theme");
      try { localStorage.setItem("011tema", light ? "claro" : "escuro"); } catch (e) { /* ignora */ }
      paint();
    });
    paint();
    var spot = $(".nav-toggle") || $(".flow-bar .logo") || $("[data-theme-spot]");
    if (spot) spot.parentNode.insertBefore(btn, spot);
    else if ($(".login-card")) $(".login-card").appendChild(btn);
  }

  preloadFonts();
  initTheme();
  initNav();
  if (document.body.getAttribute("data-page") === "login") initLogin();
  var page = document.body.getAttribute("data-page");
  if (page === "home" || page === "clube") initHome();
  if (page === "servicos") initServicos();
  if (page === "agendar") initAgendar();
  if (page === "meus") initMine();
  if (page === "admin") initAdmin();
  updateCtas();

  // Exposto só para o verify-site.cjs conferir a agenda de exemplo.
  window.__agenda011 = { slotsFor: slotsFor, calendarDays: calendarDays, totals: totals, bookings: bookings, appointmentsOn: appointmentsOn };
})();
