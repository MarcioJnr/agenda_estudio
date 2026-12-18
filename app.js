(function () {
  "use strict";

  // ---------- Espaço desta página (definido em espaco.js) ----------
  const ESPACO = window.AGENDA_ESPACO;
  const SLUG_PADRAO = "estudio";

  // ---------- Constantes ----------
  // Horário padrão até o banco responder; o valor real vem de dados_espaco
  const horario = { abre: 6, fecha: 23 };
  const MINUTOS_POR_HORA = 60;
  const PASSO_INICIO_MIN = 15;          // opções de início a cada 15 min
  const PASSO_CLIQUE_MIN = 30;          // toque na grade arredonda para 30 min
  const DURACAO_PADRAO_MIN = ESPACO.duracaoPadrao;
  const DURACOES_RAPIDAS_MIN = ESPACO.duracoesRapidas;
  const DURACOES_MIN = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
  const ROTULO_OUTRA = "Outra";
  const CENTAVOS_POR_REAL = 100;
  const MAX_DIGITOS_VALOR = 7;          // até R$ 99.999,99
  const DIAS_SEMANA = 7;
  const LARGURA_MINIMA_SEMANA = 760;    // acima disso mostra a semana inteira
  const TAMANHO_PIN = 4;
  const INTERVALO_ATUALIZACAO_MS = 30000;
  const DURACAO_AVISO_MS = 3500;
  const CHAVE_SESSAO = "agendaEstudio.sessao" + (ESPACO.slug === SLUG_PADRAO ? "" : "." + ESPACO.slug);
  const CANAL_TEMPO_REAL = "agenda-" + ESPACO.slug;
  const EVENTO_MUDANCA = "mudou";
  const ERRO_SESSAO = "SESSAO_INVALIDA";
  const FUNCAO_LEMBRETES = "enviar-lembretes";
  const ANTECEDENCIAS_MIN = [60, 120];
  const ARQUIVO_SW = "sw.js";
  const CORES = [
    { fundo: "var(--p1)", borda: "var(--p1-borda)" },
    { fundo: "var(--p2)", borda: "var(--p2-borda)" }
  ];

  // ---------- Utilidades ----------
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const fmtDiaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
  const fmtDiaMes = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
  const fmtMes = new Intl.DateTimeFormat("pt-BR", { month: "long" });
  const fmtCompleto = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  const hhmm = (d) => pad(d.getHours()) + ":" + pad(d.getMinutes());
  const minutosParaHHMM = (m) => pad(Math.floor(m / MINUTOS_POR_HORA)) + ":" + pad(m % MINUTOS_POR_HORA);
  const dataISO = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const mesmoDia = (a, b) => dataISO(a) === dataISO(b);

  function addDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function inicioDoDia(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function inicioSemana(d) { const x = inicioDoDia(d); x.setDate(x.getDate() - ((x.getDay() + 6) % DIAS_SEMANA)); return x; }
  function dataDeISO(s, minutos) { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d, 0, minutos || 0); }
  function minutosDoDia(d) { return d.getHours() * MINUTOS_POR_HORA + d.getMinutes(); }
  function parseValor(txt) {
    const limpo = String(txt || "").replace(/[^\d,.-]/g, "").trim();
    if (!limpo) return null;
    const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
    const n = Number(normal);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  }
  // Máscara de moeda: só aceita dígitos e preenche da direita (8000 -> 80,00)
  const fmtValorCampo = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function formatarValorCampo(valor) { return valor === null || valor === undefined ? "" : fmtValorCampo.format(valor); }
  function mascararValor(e) {
    const digitos = e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_DIGITOS_VALOR);
    e.target.value = digitos ? formatarValorCampo(Number(digitos) / CENTAVOS_POR_REAL) : "";
  }

  function el(tag, props, filhos) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === "text") e.textContent = v;
      else if (k === "class") e.className = v;
      else if (k === "style") Object.entries(v).forEach(([p, val]) => e.style.setProperty(p, val));
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    });
    (filhos || []).forEach((f) => f && e.append(f));
    return e;
  }
  const armazenamento = {
    ler() { try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO)); } catch (e) { return null; } },
    gravar(v) { try { localStorage.setItem(CHAVE_SESSAO, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } },
    limpar() { try { localStorage.removeItem(CHAVE_SESSAO); } catch (e) { /* sem armazenamento */ } }
  };

  let timerAviso;
  function aviso(msg) {
    const a = $("aviso");
    a.textContent = msg; a.hidden = false;
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => { a.hidden = true; }, DURACAO_AVISO_MS);
  }

  // ---------- Supabase ----------
  const cfg = window.AGENDA_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: false } });
  let canal = null;

  async function rpc(nome, args) {
    const { data, error } = await sb.rpc(nome, args || {});
    if (error) {
      if ((error.message || "").includes(ERRO_SESSAO)) { encerrarSessao(); throw new Error("Sua sessão expirou. Entre de novo."); }
      throw new Error(error.message || "Não foi possível falar com o servidor.");
    }
    return data;
  }

  // ---------- Estado ----------
  const estado = {
    sessao: null,           // { token, id, nome, taxa }
    profissionais: [],
    semana: inicioSemana(new Date()),
    diaSel: inicioDoDia(new Date()),
    agendamentos: [],
    editandoId: null,
    pin: "", pinPessoa: null, pinModo: "entrar", pinPrimeiro: ""
  };
  const nomeDe = (id) => (estado.profissionais.find((p) => p.id === id) || {}).nome || "";
  // Cor pela ordem da profissional no espaço (1ª = p1, 2ª = p2)
  function corDe(id) {
    const i = Math.max(0, estado.profissionais.findIndex((p) => p.id === id));
    return CORES[i % CORES.length];
  }

  const horaDe = (hhmm) => Number(String(hhmm).split(":")[0]);
  let opcoesMontadas = false;
  async function carregarEspaco() {
    const d = await rpc("dados_espaco", { p_slug: ESPACO.slug });
    if (!d) throw new Error("Espaço não encontrado.");
    estado.profissionais = d.profissionais;
    horario.abre = horaDe(d.hora_abertura);
    horario.fecha = horaDe(d.hora_fechamento);
    if (!opcoesMontadas) { montarOpcoesModal(); opcoesMontadas = true; }
  }

  // ---------- Entrada por PIN ----------
  async function mostrarEntrada() {
    $("telaAgenda").hidden = true;
    $("telaEntrada").hidden = false;
    $("areaPin").hidden = true;
    $("listaProfissionais").hidden = false;
    $("entradaSub").textContent = "Quem está entrando?";
    try {
      await carregarEspaco();
    } catch (e) { $("entradaSub").textContent = e.message; return; }
    const unica = estado.profissionais.length === 1;
    $("btnTrocarPessoa").hidden = unica;
    if (unica) { abrirPin(estado.profissionais[0]); return; }
    const lista = $("listaProfissionais");
    lista.replaceChildren(...estado.profissionais.map((p) => el("button", {
      type: "button", class: "pessoa", onclick: () => abrirPin(p)
    }, [
      el("span", { class: "bola", text: p.nome.charAt(0), style: { background: corDe(p.id).fundo, "border": "2px solid " + corDe(p.id).borda } }),
      el("span", {}, [document.createTextNode(p.nome), el("small", { text: p.possui_pin ? "Entrar com PIN" : "Primeiro acesso: criar PIN" })])
    ])));
  }

  function abrirPin(p) {
    estado.pinPessoa = p; estado.pin = ""; estado.pinPrimeiro = "";
    estado.pinModo = p.possui_pin ? "entrar" : "criar";
    $("listaProfissionais").hidden = true;
    $("areaPin").hidden = false;
    $("entradaSub").textContent = "Olá, " + p.nome + "!";
    $("pinErro").textContent = "";
    atualizarPin();
  }

  function atualizarPin() {
    const titulos = { entrar: "Digite seu PIN", criar: "Crie um PIN de 4 números", confirmar: "Confirme o PIN" };
    $("pinTitulo").textContent = titulos[estado.pinModo];
    $("pinPontos").replaceChildren(...Array.from({ length: TAMANHO_PIN }, (_, i) => el("span", { class: i < estado.pin.length ? "cheio" : "" })));
  }

  async function digitoPin(d) {
    if (estado.pin.length >= TAMANHO_PIN) return;
    estado.pin += d; $("pinErro").textContent = ""; atualizarPin();
    if (estado.pin.length < TAMANHO_PIN) return;
    const pin = estado.pin, p = estado.pinPessoa;
    if (estado.pinModo === "criar") { estado.pinPrimeiro = pin; estado.pin = ""; estado.pinModo = "confirmar"; atualizarPin(); return; }
    let r;
    try {
      if (estado.pinModo === "confirmar") {
        if (pin !== estado.pinPrimeiro) { falhaPin("Os PINs não batem. Crie de novo."); estado.pinModo = "criar"; atualizarPin(); return; }
        r = await rpc("definir_pin", { p_profissional: p.id, p_pin: pin });
      } else {
        r = await rpc("entrar", { p_profissional: p.id, p_pin: pin });
      }
    } catch (e) { falhaPin(e.message); return; }
    if (!r || !r.ok) { falhaPin((r && r.mensagem) || "Não foi possível entrar."); return; }
    armazenamento.gravar({ token: r.token });
    await iniciarAgenda(r.token);
  }

  function falhaPin(msg) { estado.pin = ""; $("pinErro").textContent = msg; atualizarPin(); }

  function montarTeclado() {
    const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "apagar"];
    $("teclado").replaceChildren(...teclas.map((t) => {
      if (!t) return el("button", { type: "button", class: "vazio", tabindex: "-1", "aria-hidden": "true" });
      if (t === "apagar") return el("button", { type: "button", class: "acao", text: "Apagar", onclick: () => { estado.pin = estado.pin.slice(0, -1); atualizarPin(); } });
      return el("button", { type: "button", text: t, onclick: () => digitoPin(t) });
    }));
    document.addEventListener("keydown", (e) => {
      if ($("areaPin").hidden || $("telaEntrada").hidden) return;
      if (/^[0-9]$/.test(e.key)) digitoPin(e.key);
      if (e.key === "Backspace") { estado.pin = estado.pin.slice(0, -1); atualizarPin(); }
    });
  }

  // ---------- Sessão ----------
  async function iniciarAgenda(token) {
    try {
      const [s] = await rpc("minha_sessao", { p_token: token });
      if (s.espaco !== ESPACO.slug) { encerrarSessao(); return; }
      await carregarEspaco();
      estado.sessao = { token, id: s.id, nome: s.nome, taxa: Number(s.taxa_estudio) };
    } catch (e) {
      // Sessão inválida já volta para a entrada dentro de rpc(); aqui é falha de rede
      if (estado.sessao === null && !$("telaEntrada").hidden) return;
      $("telaEntrada").hidden = false;
      $("entradaSub").textContent = "Sem conexão com o servidor. Verifique a internet e recarregue a página.";
      return;
    }
    $("telaEntrada").hidden = true;
    $("telaAgenda").hidden = false;
    const cor = corDe(estado.sessao.id);
    const selo = $("seloUsuaria");
    selo.textContent = estado.sessao.nome;
    selo.style.background = cor.fundo;
    $("legenda").hidden = estado.profissionais.length < 2;
    $("legenda").replaceChildren(...estado.profissionais.map((p) => el("span", {
      text: p.nome + (p.id === estado.sessao.id ? " (você)" : ""),
      style: { "--c": corDe(p.id).fundo, "--b": corDe(p.id).borda }
    })));
    conectarTempoReal();
    await carregar();
  }

  function encerrarSessao() {
    armazenamento.limpar();
    estado.sessao = null;
    if (canal) { sb.removeChannel(canal); canal = null; }
    fecharModal();
    mostrarEntrada();
  }

  async function sair() {
    const token = estado.sessao && estado.sessao.token;
    // Este aparelho para de receber os lembretes de quem saiu
    try {
      const sub = await inscricaoAtual();
      if (token && sub) await rpc("remover_inscricao_push", { p_token: token, p_endpoint: sub.endpoint });
    } catch (e) { /* segue saindo */ }
    encerrarSessao();
    if (token) { try { await rpc("sair", { p_token: token }); } catch (e) { /* já saiu localmente */ } }
  }

  // ---------- Tempo real ----------
  function conectarTempoReal() {
    if (canal) return;
    canal = sb.channel(CANAL_TEMPO_REAL).on("broadcast", { event: EVENTO_MUDANCA }, () => carregar(true)).subscribe();
  }
  function avisarMudanca() {
    if (canal) canal.send({ type: "broadcast", event: EVENTO_MUDANCA, payload: {} });
  }

  // ---------- Carga ----------
  let cargaAtual = 0;
  async function carregar(silencioso) {
    if (!estado.sessao) return;
    const id = ++cargaAtual;
    if (!silencioso) $("estadoCarga").textContent = "Carregando…";
    const de = estado.semana, ate = addDias(estado.semana, DIAS_SEMANA);
    try {
      const lista = await rpc("listar_agendamentos", { p_token: estado.sessao.token, p_de: de.toISOString(), p_ate: ate.toISOString() });
      if (id !== cargaAtual) return;
      estado.agendamentos = lista.map((a) => ({ ...a, inicio: new Date(a.inicio), fim: new Date(a.fim), valor: a.valor === null ? null : Number(a.valor) }));
      $("estadoCarga").textContent = "";
      desenhar();
      carregarResumo();
    } catch (e) { if (id === cargaAtual) $("estadoCarga").textContent = e.message; }
  }

  async function carregarResumo() {
    const t = estado.sessao.token;
    const refMes = mesmoDia(estado.semana, inicioSemana(new Date())) ? new Date() : estado.semana;
    const iniMes = new Date(refMes.getFullYear(), refMes.getMonth(), 1);
    const fimMes = new Date(refMes.getFullYear(), refMes.getMonth() + 1, 1);
    try {
      const [sem, mes] = await Promise.all([
        rpc("resumo_valores", { p_token: t, p_de: estado.semana.toISOString(), p_ate: addDias(estado.semana, DIAS_SEMANA).toISOString() }),
        rpc("resumo_valores", { p_token: t, p_de: iniMes.toISOString(), p_ate: fimMes.toISOString() })
      ]);
      const card = (titulo, r) => {
        const qtd = r.quantidade === 1 ? "1 atendimento" : r.quantidade + " atendimentos";
        const filhos = [el("small", { text: titulo }), el("strong", { text: moeda.format(Number(r.total)) }), el("p", { text: qtd })];
        if (Number(r.taxa) > 0) {
          filhos.push(el("p", {}, [document.createTextNode("Repasse ao estúdio (" + Math.round(Number(r.taxa) * 100) + "%): "), el("b", { text: moeda.format(Number(r.repasse)) })]));
        }
        return el("div", { class: "card" }, filhos);
      };
      $("resumoCards").replaceChildren(card("Nesta semana", sem), card("Em " + fmtMes.format(iniMes), mes));
    } catch (e) { $("resumoCards").replaceChildren(el("p", { class: "erro", text: e.message })); }
  }

  // ---------- Desenho ----------
  function diasVisiveis() {
    if (window.innerWidth >= LARGURA_MINIMA_SEMANA) return Array.from({ length: DIAS_SEMANA }, (_, i) => addDias(estado.semana, i));
    return [estado.diaSel];
  }

  function desenhar() {
    const hoje = new Date();
    const fimSemana = addDias(estado.semana, DIAS_SEMANA - 1);
    $("tituloSemana").textContent = fmtDiaMes.format(estado.semana) + " – " + fmtDiaMes.format(fimSemana);

    // Abas de dias (celular)
    $("diasAbas").replaceChildren(...Array.from({ length: DIAS_SEMANA }, (_, i) => {
      const d = addDias(estado.semana, i);
      const tem = estado.agendamentos.some((a) => mesmoDia(a.inicio, d));
      return el("button", {
        type: "button", role: "tab", class: "dia-aba" + (mesmoDia(d, hoje) ? " hoje" : ""),
        "aria-selected": String(mesmoDia(d, estado.diaSel)), "aria-label": fmtCompleto.format(d),
        onclick: () => { estado.diaSel = d; desenhar(); }
      }, [el("small", { text: fmtDiaSemana.format(d).replace(".", "") }), el("b", { text: String(d.getDate()) }), el("i", { class: tem ? "tem" : "" })]);
    }));

    const dias = diasVisiveis();
    const totalHoras = horario.fecha - horario.abre;
    const altura = "calc(var(--hora) * " + totalHoras + ")";
    const pxHora = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hora"));

    const cab = el("div", { class: "grade-cab" }, [el("div")].concat(dias.map((d) =>
      el("div", { class: mesmoDia(d, hoje) ? "hoje" : "", text: fmtDiaSemana.format(d).replace(".", "") + " " + d.getDate() }))));

    const horas = el("div", { class: "horas", style: { height: altura } }, Array.from({ length: totalHoras }, (_, i) =>
      el("span", { text: pad(horario.abre + i) + "h", style: { top: "calc(var(--hora) * " + i + ")" } })));

    const colunas = dias.map((d) => {
      const col = el("div", { class: "dia" + (inicioDoDia(d) < inicioDoDia(hoje) ? " passado" : ""), style: { height: altura }, "data-data": dataISO(d) });
      col.addEventListener("click", (e) => {
        if (e.target !== col) return;
        const y = e.clientY - col.getBoundingClientRect().top;
        const min = Math.floor((y / pxHora) * MINUTOS_POR_HORA / PASSO_CLIQUE_MIN) * PASSO_CLIQUE_MIN;
        abrirModal(null, dataISO(d), horario.abre * MINUTOS_POR_HORA + min);
      });
      estado.agendamentos.filter((a) => mesmoDia(a.inicio, d)).forEach((a) => col.append(blocoEvento(a)));
      if (mesmoDia(d, hoje)) {
        const m = minutosDoDia(hoje) - horario.abre * MINUTOS_POR_HORA;
        if (m >= 0 && m <= totalHoras * MINUTOS_POR_HORA) col.append(el("div", { class: "agora", style: { top: "calc(var(--hora) * " + (m / MINUTOS_POR_HORA) + ")" } }));
      }
      return col;
    });

    const corpo = el("div", { class: "grade-corpo" }, [horas].concat(colunas));
    const grade = $("grade");
    grade.style.setProperty("--dias", dias.length);
    grade.replaceChildren(cab, corpo);
  }

  function blocoEvento(a) {
    const ini = minutosDoDia(a.inicio) - horario.abre * MINUTOS_POR_HORA;
    const dur = (a.fim - a.inicio) / 60000;
    const cor = corDe(a.profissional_id);
    const faixa = hhmm(a.inicio) + "–" + hhmm(a.fim);
    const filhos = [el("b", { text: nomeDe(a.profissional_id) }), el("span", { class: "det", text: faixa })];
    if (a.meu && a.observacao) filhos.push(el("span", { class: "det", text: a.observacao }));
    if (a.meu && a.valor !== null) filhos.push(el("span", { class: "det", text: moeda.format(a.valor) }));
    return el("button", {
      type: "button", class: "ev" + (a.meu ? " meu" : " alheio"),
      "aria-label": nomeDe(a.profissional_id) + ", " + faixa + (a.meu ? ", toque para editar" : ", ocupado"),
      style: { top: "calc(var(--hora) * " + (ini / MINUTOS_POR_HORA) + ")", height: "calc(var(--hora) * " + (dur / MINUTOS_POR_HORA) + " - 2px)", "--c": cor.fundo, "--b": cor.borda },
      onclick: (e) => {
        e.stopPropagation();
        if (a.meu) abrirModal(a);
        else aviso("Ocupado – " + nomeDe(a.profissional_id) + ", " + faixa);
      }
    }, filhos);
  }

  // ---------- Modal ----------
  function montarOpcoesModal() {
    const inicios = [];
    for (let m = horario.abre * MINUTOS_POR_HORA; m < horario.fecha * MINUTOS_POR_HORA; m += PASSO_INICIO_MIN) inicios.push(m);
    $("campoInicio").replaceChildren(...inicios.map((m) => el("option", { value: String(m), text: minutosParaHHMM(m) })));
    $("campoDuracao").replaceChildren(...DURACOES_MIN.map((m) => el("option", { value: String(m), text: rotuloDuracao(m) })));
    const chips = DURACOES_RAPIDAS_MIN.map((m) => el("button", {
      type: "button", class: "chip", "data-min": String(m), text: rotuloDuracao(m),
      onclick: () => escolherDuracao(m, false)
    }));
    chips.push(el("button", { type: "button", class: "chip", "data-min": "", text: ROTULO_OUTRA,
      onclick: () => escolherDuracao(Number($("campoDuracao").value), true) }));
    $("chipsDuracao").replaceChildren(...chips);
  }

  function rotuloDuracao(m) {
    const h = Math.floor(m / MINUTOS_POR_HORA), r = m % MINUTOS_POR_HORA;
    return h ? h + "h" + (r ? pad(r) : "") : r + " min";
  }

  // Botões rápidos; "Outra" mostra o seletor completo
  function escolherDuracao(minutos, outra) {
    const rapida = !outra && DURACOES_RAPIDAS_MIN.includes(minutos);
    $("campoDuracao").value = String(minutos);
    $("campoDuracao").hidden = rapida;
    document.querySelectorAll("#chipsDuracao .chip").forEach((c) => {
      const ativo = rapida ? c.dataset.min === String(minutos) : c.dataset.min === "";
      c.setAttribute("aria-pressed", String(ativo));
    });
    atualizarFim();
  }

  function abrirModal(ag, dataStr, minutoInicio) {
    estado.editandoId = ag ? ag.id : null;
    $("modalTitulo").textContent = ag ? "Editar horário" : "Marcar horário";
    $("btnExcluir").hidden = !ag;
    $("modalErro").textContent = "";
    const ini = ag ? minutosDoDia(ag.inicio) : (minutoInicio || proximoInicioLivre());
    const dur = ag ? Math.round((ag.fim - ag.inicio) / 60000) : DURACAO_PADRAO_MIN;
    $("campoData").value = ag ? dataISO(ag.inicio) : (dataStr || dataISO(diaPadraoNovo()));
    $("campoInicio").value = String(Math.round(ini / PASSO_INICIO_MIN) * PASSO_INICIO_MIN);
    if (!DURACOES_MIN.includes(dur)) $("campoDuracao").append(el("option", { value: String(dur), text: rotuloDuracao(dur) }));
    escolherDuracao(dur, false);
    $("campoObservacao").value = ag && ag.observacao ? ag.observacao : "";
    $("campoValor").value = ag ? formatarValorCampo(ag.valor) : "";
    atualizarFim();
    $("modal").hidden = false;
    setTimeout(() => $("campoInicio").focus(), 0);
  }

  function diaPadraoNovo() {
    const hoje = inicioDoDia(new Date());
    const dentro = estado.diaSel >= estado.semana && estado.diaSel < addDias(estado.semana, DIAS_SEMANA);
    if (window.innerWidth < LARGURA_MINIMA_SEMANA && dentro) return estado.diaSel;
    return hoje >= estado.semana && hoje < addDias(estado.semana, DIAS_SEMANA) ? hoje : estado.semana;
  }

  function proximoInicioLivre() {
    const agora = new Date();
    const m = Math.ceil(minutosDoDia(agora) / PASSO_CLIQUE_MIN) * PASSO_CLIQUE_MIN;
    const min = horario.abre * MINUTOS_POR_HORA, max = horario.fecha * MINUTOS_POR_HORA - DURACAO_PADRAO_MIN;
    return mesmoDia(diaPadraoNovo(), agora) ? Math.min(Math.max(m, min), max) : min + 3 * MINUTOS_POR_HORA;
  }

  function fecharModal() { $("modal").hidden = true; estado.editandoId = null; }

  function lerPeriodo() {
    const ini = dataDeISO($("campoData").value, Number($("campoInicio").value));
    const fim = new Date(ini.getTime() + Number($("campoDuracao").value) * 60000);
    return { ini, fim };
  }

  function atualizarFim() {
    if (!$("campoData").value) { $("fimPrevisto").textContent = ""; return; }
    const { ini, fim } = lerPeriodo();
    const choque = estado.agendamentos.find((a) => a.id !== estado.editandoId && a.inicio < fim && a.fim > ini);
    const passaFechamento = fim > dataDeISO($("campoData").value, horario.fecha * MINUTOS_POR_HORA);
    let txt = "Termina às " + hhmm(fim);
    if (passaFechamento) txt += " · passa do fechamento (" + horario.fecha + "h)";
    if (choque) txt += " · choca com " + nomeDe(choque.profissional_id) + " (" + hhmm(choque.inicio) + "–" + hhmm(choque.fim) + ")";
    $("fimPrevisto").textContent = txt;
    $("fimPrevisto").style.color = choque || passaFechamento ? "var(--erro)" : "";
  }

  async function salvar(e) {
    e.preventDefault();
    const erro = $("modalErro");
    if (!$("campoData").value) { erro.textContent = "Escolha o dia."; return; }
    const { ini, fim } = lerPeriodo();
    const limite = dataDeISO($("campoData").value, horario.fecha * MINUTOS_POR_HORA);
    if (fim > limite) { erro.textContent = "O atendimento vai até as " + horario.fecha + "h. Diminua a duração."; return; }
    const valor = parseValor($("campoValor").value);
    if (Number.isNaN(valor)) { erro.textContent = "Valor inválido."; return; }
    const btn = $("btnSalvar");
    btn.disabled = true; erro.textContent = "";
    try {
      await rpc("salvar_agendamento", {
        p_token: estado.sessao.token, p_id: estado.editandoId,
        p_inicio: ini.toISOString(), p_fim: fim.toISOString(),
        p_observacao: $("campoObservacao").value, p_valor: valor
      });
      fecharModal();
      aviso("Horário salvo ✓");
      const novaSemana = inicioSemana(ini);
      if (!mesmoDia(novaSemana, estado.semana)) estado.semana = novaSemana;
      estado.diaSel = inicioDoDia(ini);
      avisarMudanca();
      await carregar(true);
    } catch (err) { erro.textContent = err.message; }
    finally { btn.disabled = false; }
  }

  let confirmandoExclusao = false;
  async function excluir() {
    const btn = $("btnExcluir");
    if (!confirmandoExclusao) { confirmandoExclusao = true; btn.textContent = "Toque de novo para excluir"; setTimeout(() => { confirmandoExclusao = false; btn.textContent = "Excluir"; }, DURACAO_AVISO_MS); return; }
    confirmandoExclusao = false; btn.textContent = "Excluir";
    try {
      await rpc("excluir_agendamento", { p_token: estado.sessao.token, p_id: estado.editandoId });
      fecharModal(); aviso("Horário excluído"); avisarMudanca(); await carregar(true);
    } catch (err) { $("modalErro").textContent = err.message; }
  }

  // ---------- Lembretes (Web Push) ----------
  let registroSW = null;
  const suportaPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const modoApp = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  async function registrarSW() {
    if (!("serviceWorker" in navigator)) return;
    try { registroSW = await navigator.serviceWorker.register(ARQUIVO_SW); } catch (e) { registroSW = null; }
  }

  async function inscricaoAtual() {
    if (!suportaPush()) return null;
    try {
      const reg = registroSW || await navigator.serviceWorker.getRegistration();
      return reg ? await reg.pushManager.getSubscription() : null;
    } catch (e) { return null; }
  }

  function base64UrlParaBytes(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const bruto = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bruto, (c) => c.charCodeAt(0));
  }

  async function chavePublicaPush() {
    let chave = await rpc("chave_publica_push");
    if (!chave) {
      const { data } = await sb.functions.invoke(FUNCAO_LEMBRETES, { body: { tipo: "chave" } });
      chave = data && data.publica;
    }
    if (!chave) throw new Error("Não foi possível preparar as notificações. Tente de novo.");
    return chave;
  }

  function instrucoesTelaInicio() {
    if (!ehIOS()) return [el("p", { text: "Este navegador não suporta notificações. No Android, abra a agenda pelo Google Chrome." })];
    return [
      el("p", { text: "Para receber os lembretes no iPhone, a agenda precisa estar na tela inicial:" }),
      el("ol", {}, [
        el("li", { text: "Abra este link no Safari." }),
        el("li", { text: "Toque em Compartilhar e depois em \"Adicionar à Tela de Início\"." }),
        el("li", { text: "Abra a agenda pelo novo ícone e toque em Lembretes." })
      ])
    ];
  }

  async function desenharLembretes() {
    const c = $("lembConteudo");
    $("btnTesteLembrete").hidden = true;
    if (!suportaPush() || (ehIOS() && !modoApp())) { c.replaceChildren(...instrucoesTelaInicio()); return; }
    if (Notification.permission === "denied") {
      const caminho = ehIOS() ? "Ajustes → Notificações → (nome do app) → Permitir Notificações" : "Chrome → ⋮ → Configurações → Configurações do site → Notificações → permitir este site";
      c.replaceChildren(el("p", { text: "As notificações estão bloqueadas para a agenda. Libere em " + caminho + ", e volte aqui." }));
      return;
    }
    c.replaceChildren(el("p", { text: "Carregando…" }));
    let atual = null;
    try {
      const sub = await inscricaoAtual();
      if (sub) atual = await rpc("minha_inscricao_push", { p_token: estado.sessao.token, p_endpoint: sub.endpoint });
    } catch (e) { $("lembErro").textContent = e.message; }
    const opcoes = [{ min: 0, txt: "Desligado" }].concat(ANTECEDENCIAS_MIN.map((m) => ({ min: m, txt: (m / MINUTOS_POR_HORA) + "h antes" })));
    c.replaceChildren(
      el("p", { text: "Avisar antes dos seus atendimentos:" }),
      el("div", { class: "chips" }, opcoes.map((o) => el("button", {
        type: "button", class: "chip", "aria-pressed": String((atual || 0) === o.min), text: o.txt,
        onclick: () => escolherAntecedencia(o.min)
      }))),
      el("small", { text: "Vale para este aparelho. A notificação mostra só o horário, sem nome de cliente nem valor." })
    );
    $("btnTesteLembrete").hidden = !atual;
  }

  async function escolherAntecedencia(minutos) {
    $("lembErro").textContent = "";
    try {
      if (minutos) {
        // No iPhone o pedido de permissão precisa sair direto do toque
        const permissao = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
        if (permissao !== "granted") { await desenharLembretes(); return; }
        const reg = registroSW || await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlParaBytes(await chavePublicaPush()) });
        const j = sub.toJSON();
        await rpc("salvar_inscricao_push", { p_token: estado.sessao.token, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_antecedencia: minutos });
        aviso("Lembretes ativados: " + (minutos / MINUTOS_POR_HORA) + "h antes");
      } else {
        const sub = await inscricaoAtual();
        if (sub) {
          await rpc("remover_inscricao_push", { p_token: estado.sessao.token, p_endpoint: sub.endpoint });
          await sub.unsubscribe();
        }
        aviso("Lembretes desligados");
      }
    } catch (e) {
      console.error(e);
      $("lembErro").textContent = "Não foi possível alterar os lembretes. Verifique a internet e tente de novo.";
    }
    await desenharLembretes();
  }

  async function enviarTesteLembrete() {
    const btn = $("btnTesteLembrete");
    btn.disabled = true; $("lembErro").textContent = "";
    try {
      const { data, error } = await sb.functions.invoke(FUNCAO_LEMBRETES, { body: { tipo: "teste", token: estado.sessao.token } });
      if (error || !data || !data.enviados) throw new Error("Não foi possível enviar o teste.");
      aviso("Teste enviado. Confira as notificações.");
    } catch (e) { $("lembErro").textContent = e.message; }
    finally { btn.disabled = false; }
  }

  function abrirLembretes() { $("lembErro").textContent = ""; $("modalLembretes").hidden = false; desenharLembretes(); }
  function fecharLembretes() { $("modalLembretes").hidden = true; }

  // ---------- Navegação ----------
  function irParaSemana(delta) {
    estado.semana = addDias(estado.semana, delta * DIAS_SEMANA);
    estado.diaSel = addDias(estado.diaSel, delta * DIAS_SEMANA);
    carregar();
  }
  function irParaHoje() { estado.semana = inicioSemana(new Date()); estado.diaSel = inicioDoDia(new Date()); carregar(); }

  // ---------- Início ----------
  function ligarEventos() {
    montarTeclado();
    $("btnTrocarPessoa").addEventListener("click", mostrarEntrada);
    $("btnSair").addEventListener("click", sair);
    $("btnLembretes").addEventListener("click", abrirLembretes);
    $("btnFecharLembretes").addEventListener("click", fecharLembretes);
    $("btnTesteLembrete").addEventListener("click", enviarTesteLembrete);
    $("modalLembretes").addEventListener("click", (e) => { if (e.target === $("modalLembretes")) fecharLembretes(); });
    $("btnSemanaAnterior").addEventListener("click", () => irParaSemana(-1));
    $("btnProximaSemana").addEventListener("click", () => irParaSemana(1));
    $("btnHoje").addEventListener("click", irParaHoje);
    $("btnNovo").addEventListener("click", () => abrirModal(null));
    $("btnCancelar").addEventListener("click", fecharModal);
    $("btnExcluir").addEventListener("click", excluir);
    $("formAgendamento").addEventListener("submit", salvar);
    $("campoValor").addEventListener("input", mascararValor);
    ["campoData", "campoInicio", "campoDuracao"].forEach((id) => $(id).addEventListener("change", atualizarFim));
    $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) fecharModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("modal").hidden) fecharModal(); });
    let ultimaLargura = window.innerWidth;
    window.addEventListener("resize", () => {
      const cruzou = (ultimaLargura >= LARGURA_MINIMA_SEMANA) !== (window.innerWidth >= LARGURA_MINIMA_SEMANA);
      ultimaLargura = window.innerWidth;
      if (cruzou && estado.sessao) desenhar();
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) carregar(true); });
    setInterval(() => { if (!document.hidden) carregar(true); }, INTERVALO_ATUALIZACAO_MS);
  }

  ligarEventos();
  registrarSW();
  const salva = armazenamento.ler();
  if (salva && salva.token) iniciarAgenda(salva.token); else mostrarEntrada();
})();
