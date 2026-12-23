/* ==================================================
   ZUP — Lógica Principal (Offline / LocalStorage)
   ================================================== */

(function () {
  "use strict";

  // Constantes estáveis do negócio e do armazenamento
  const STORAGE_KEYS = {
    DIA_ATUAL: "zup_dia_atual",
    DIA_ATUAL_BACKUP: "zup_dia_atual_backup",
    HISTORICO: "zup_historico",
    HISTORICO_BACKUP: "zup_historico_backup",
    TAXAS: "zup_config_taxas",
    TAXAS_BACKUP: "zup_config_taxas_backup",
  };

  const DONAS = ["Alicia", "Patricia", "Alcione"];
  const PRODUTOS_FIXOS = ["Colar", "Pulseira", "Brinco", "Bolsa", "Bandana", "Roupa", "Ecobag", "Bottom"];

  const TAXAS_PADRAO = {
    debito: { tipo: "fixo", valor: 100 },  // R$ 1,00 fixo
    credito: { tipo: "fixo", valor: 100 }, // R$ 1,00 fixo
  };

  // ==================== UTILITÁRIOS DE DATA E DINHEIRO ====================
  function obterDataISO(dateObj = new Date()) {
    const a = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${a}-${m}-${d}`;
  }

  function formatarDataBR(dataISO) {
    if (!dataISO || !/^\d{4}-\d{2}-\d{2}$/.test(dataISO)) return "--/--/----";
    const [a, m, d] = dataISO.split("-");
    return `${d}/${m}/${a}`;
  }

  function obterHoraMinuto(dateObj = new Date()) {
    const h = String(dateObj.getHours()).padStart(2, "0");
    const min = String(dateObj.getMinutes()).padStart(2, "0");
    return `${h}:${min}`;
  }

  function formatarMoeda(centavos) {
    const negativo = centavos < 0;
    const abs = Math.abs(Math.round(centavos));
    const reais = Math.floor(abs / 100);
    const resto = String(abs % 100).padStart(2, "0");
    const reaisFmt = reais.toLocaleString("pt-BR");
    return negativo ? `- R$ ${reaisFmt},${resto}` : `R$ ${reaisFmt},${resto}`;
  }

  function formatarNumeroInput(centavos) {
    const abs = Math.abs(Math.round(centavos));
    const reais = Math.floor(abs / 100);
    const resto = String(abs % 100).padStart(2, "0");
    return `${reais.toLocaleString("pt-BR")},${resto}`;
  }

  /* Converte entrada digitada no Brasil ("45", "45,5", "45.50", "1.200,50") em centavos inteiros */
  function parseBRLParaCentavos(raw) {
    const texto = String(raw || "").trim().replace(/[^\d.,]/g, "");
    if (!texto) return 0;

    let normalizado = texto;
    const temVirgula = texto.includes(",");
    const temPonto = texto.includes(".");

    if (temVirgula && temPonto) {
      if (texto.lastIndexOf(",") > texto.lastIndexOf(".")) {
        normalizado = texto.replace(/\./g, "").replace(",", ".");
      } else {
        normalizado = texto.replace(/,/g, "");
      }
    } else if (temVirgula) {
      normalizado = texto.replace(",", ".");
    } else if (temPonto) {
      const partes = texto.split(".");
      if (partes.length > 2 || partes[1].length === 3) {
        normalizado = texto.replace(/\./g, "");
      }
    }

    const numero = Number(normalizado);
    if (!Number.isFinite(numero) || numero < 0) return 0;
    return Math.round(numero * 100);
  }

  function parsePercentual(raw) {
    const texto = String(raw || "").trim().replace(/[^\d.,]/g, "").replace(",", ".");
    if (!texto) return 0;
    const numero = Number(texto);
    if (!Number.isFinite(numero) || numero < 0) return 0;
    return Math.min(100, Math.round(numero * 100) / 100);
  }

  function formatarPercentual(valor) {
    return String(valor.toFixed(2)).replace(".", ",");
  }

  function gerarId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `zup-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  }

  function criarDiaVazio(dataISO = obterDataISO()) {
    return {
      dataISO,
      dataBR: formatarDataBR(dataISO),
      pedidos: [],
    };
  }

  function clonar(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&" + "amp;")
      .replace(/</g, "&" + "lt;")
      .replace(/>/g, "&" + "gt;")
      .replace(/"/g, "&" + "quot;")
      .replace(/'/g, "&" + "#39;");
  }

  // ==================== ARMAZENAMENTO SEGURO COM ESPELHO ====================
  let erroLeituraCritico = false;

  function lerComBackup(chave, chaveBackup, validador, padrao) {
    try {
      const raw = localStorage.getItem(chave);
      if (raw === null) return clonar(padrao);
      const parsed = JSON.parse(raw);
      if (validador(parsed)) return parsed;
      throw new Error("Formato inválido");
    } catch (_) {
      try {
        const rawBkp = localStorage.getItem(chaveBackup);
        if (rawBkp !== null) {
          const parsedBkp = JSON.parse(rawBkp);
          if (validador(parsedBkp)) {
            mostrarToast("Recuperado da cópia local de segurança");
            return parsedBkp;
          }
        }
      } catch (__) {
        /* mantém dados originais intactos sem apagar */
      }
      erroLeituraCritico = true;
      return clonar(padrao);
    }
  }

  function salvarComBackup(chave, chaveBackup, valor, validador) {
    try {
      const atualRaw = localStorage.getItem(chave);
      if (atualRaw !== null) {
        try {
          const parsedAtual = JSON.parse(atualRaw);
          if (validador(parsedAtual)) {
            localStorage.setItem(chaveBackup, atualRaw);
          }
        } catch (_) {
          /* nunca sobrescreve backup válido com conteúdo inválido */
        }
      }
      localStorage.setItem(chave, JSON.stringify(valor));
      return true;
    } catch (_) {
      mostrarToast("Não foi possível salvar no aparelho");
      return false;
    }
  }

  const validarDia = (d) =>
    d && typeof d === "object" && typeof d.dataISO === "string" && Array.isArray(d.pedidos);
  const validarHistorico = (h) => Array.isArray(h);
  const validarTaxas = (t) =>
    t && t.debito && t.credito &&
    (t.debito.tipo === "fixo" || t.debito.tipo === "percentual") &&
    (t.credito.tipo === "fixo" || t.credito.tipo === "percentual") &&
    typeof t.debito.valor === "number" &&
    typeof t.credito.valor === "number";

  function coletarDadosBrutos() {
    const pacote = {};
    Object.values(STORAGE_KEYS).forEach((k) => {
      try {
        const v = localStorage.getItem(k);
        if (v !== null) pacote[k] = v;
      } catch (_) {
        pacote[k] = "[erro ao ler]";
      }
    });
    return JSON.stringify(pacote, null, 2);
  }

  // ==================== ESTADO GLOBAL ====================
  const estado = {
    diaAtual: criarDiaVazio(),
    historico: [],
    configTaxas: clonar(TAXAS_PADRAO),

    rascunho: null,         // dados do Registro Rápido em edição/criação
    modoEdicao: false,      // false = novo registro | true = corrigir
    pedidoEmDetalheId: null,
    fechamentoAbertoId: null,
    backupPendente: null,

    timerConfirmacao: null,
    segundosRestantes: 10,
    finalizando: false,
    deferredInstallPrompt: null,
    toastTimer: null,
  };

  // ==================== REFERÊNCIAS DOM ====================
  const $ = (id) => document.getElementById(id);

  const el = {
    // Home
    saldoGeralValor: $("saldo-geral-valor"),
    btnAbrirMenu: $("btn-abrir-menu"),
    btnAtualizarHistorico: $("btn-atualizar-historico"),
    historicoVazio: $("historico-vazio"),
    listaHistorico: $("lista-historico"),
    btnHomeAdicionar: $("btn-home-adicionar"),
    btnFabMais: $("btn-fab-mais"),
    fabBadge: $("fab-badge"),

    // Menu rápido
    menuRapido: $("menu-rapido"),
    btnAtalhoRelatorio: $("btn-atalho-relatorio"),
    btnAtalhoRegistro: $("btn-atalho-registro"),
    btnFecharMenuRapido: $("btn-fechar-menu-rapido"),
    badgeRelatorio: $("badge-relatorio"),

    // Registro Etapa 1
    overlayEtapa1: $("overlay-registro-etapa-1"),
    tituloEtapa1: $("titulo-etapa-1"),
    subtituloEtapa1: $("subtitulo-etapa-1"),
    btnFecharEtapa1: $("btn-fechar-etapa-1"),
    selectProduto: $("select-produto"),
    grupoOutroProduto: $("grupo-outro-produto"),
    inputOutroProduto: $("input-outro-produto"),
    btnQtdMenos: $("btn-qtd-menos"),
    btnQtdMais: $("btn-qtd-mais"),
    valorQuantidade: $("valor-quantidade"),
    labelValorTotal: $("label-valor-total"),
    inputValorTotal: $("input-valor-total"),
    btnAvancar: $("btn-avancar"),

    // Registro Etapa 2
    overlayEtapa2: $("overlay-registro-etapa-2"),
    tituloEtapa2: $("titulo-etapa-2"),
    subtituloEtapa2: $("subtitulo-etapa-2"),
    btnVoltarEtapa1: $("btn-voltar-etapa-1"),
    btnFecharEtapa2: $("btn-fechar-etapa-2"),
    resumoEtapa2: $("resumo-etapa-2"),
    avisoTaxaCartao: $("aviso-taxa-cartao"),
    avisoHorarioEdicao: $("aviso-horario-edicao"),
    btnRegistrar: $("btn-registrar"),

    // Resumo do Registro (A e B)
    overlayResumo: $("overlay-resumo-registro"),
    resumoCabecalhoDetalhe: $("resumo-cabecalho-detalhe"),
    btnVoltarResumo: $("btn-voltar-resumo"),
    resumoHoraTopo: $("resumo-hora-topo"),
    resumoTopoConfirmacao: $("resumo-topo-confirmacao"),
    resumoProduto: $("resumo-produto"),
    resumoQuantidade: $("resumo-quantidade"),
    resumoValor: $("resumo-valor"),
    resumoDona: $("resumo-dona"),
    resumoPagamento: $("resumo-pagamento"),
    linhaResumoTaxa: $("linha-resumo-taxa"),
    resumoTaxa: $("resumo-taxa"),
    linhaResumoHorario: $("linha-resumo-horario"),
    resumoHorario: $("resumo-horario"),
    resumoTemporizador: $("resumo-temporizador"),
    temporizadorTexto: $("temporizador-texto"),
    barraTemporizadorFill: $("barra-temporizador-fill"),
    resumoRodapeConfirmacao: $("resumo-rodape-confirmacao"),
    btnFecharConfirmacao: $("btn-fechar-confirmacao"),
    resumoRodapeDetalhe: $("resumo-rodape-detalhe"),
    btnCorrigirRegistro: $("btn-corrigir-registro"),
    btnExcluirRegistro: $("btn-excluir-registro"),

    // Relatório do Dia
    overlayRelatorio: $("overlay-relatorio-dia"),
    relatorioDataStatus: $("relatorio-data-status"),
    btnFecharRelatorio: $("btn-fechar-relatorio"),
    bannerDiaAnterior: $("banner-dia-anterior"),
    relatorioVazio: $("relatorio-vazio"),
    btnRelatorioAdicionar: $("btn-relatorio-adicionar"),
    listaRegistros: $("lista-registros"),
    relatorioQtdPedidos: $("relatorio-qtd-pedidos"),
    relatorioTotalBruto: $("relatorio-total-bruto"),
    relatorioTotalTaxas: $("relatorio-total-taxas"),
    btnAbrirFinalizarDia: $("btn-abrir-finalizar-dia"),

    // Finalizar Dia
    modalFinalizar: $("modal-finalizar-dia"),
    finalizarEstadoForm: $("finalizar-estado-form"),
    finalizarEstadoCarregando: $("finalizar-estado-carregando"),
    finalizarEstadoConcluido: $("finalizar-estado-concluido"),
    btnFecharModalFinalizar: $("btn-fechar-modal-finalizar"),
    inputTransporte: $("input-transporte"),
    btnConfirmarFinalizar: $("btn-confirmar-finalizar"),

    // Excluir Registro
    modalExcluir: $("modal-excluir-registro"),
    btnCancelarExclusao: $("btn-cancelar-exclusao"),
    btnConfirmarExclusao: $("btn-confirmar-exclusao"),

    // Recibo / PDF
    overlayRecibo: $("overlay-recibo-dia"),
    reciboDataSub: $("recibo-data-sub"),
    btnFecharRecibo: $("btn-fechar-recibo"),
    reciboTabelaCorpo: $("recibo-tabela-corpo"),
    reciboTotalBruto: $("recibo-total-bruto"),
    reciboTransporte: $("recibo-transporte"),
    reciboTaxas: $("recibo-taxas"),
    reciboLiquido: $("recibo-liquido"),
    reciboRateioLista: $("recibo-rateio-lista"),
    btnCompartilharWhatsapp: $("btn-compartilhar-whatsapp"),
    btnBaixarPdf: $("btn-baixar-pdf"),
    btnImprimirPdf: $("btn-imprimir-pdf"),

    // Menu
    overlayMenu: $("overlay-menu"),
    btnFecharMenu: $("btn-fechar-menu"),
    menuItemTaxas: $("menu-item-taxas"),
    menuResumoTaxas: $("menu-resumo-taxas"),
    menuItemInstalar: $("menu-item-instalar"),
    divisorInstalar: $("divisor-instalar"),
    menuItemBackup: $("menu-item-backup"),
    btnAbrirDadosBrutos: $("btn-abrir-dados-brutos"),
    menuItemDeletarHistorico: $("menu-item-deletar-historico"),
    modalDeletarHistorico: $("modal-deletar-historico"),
    textoModalDeletar: $("texto-modal-deletar"),
    checkDeletarAberto: $("check-deletar-aberto"),
    btnCancelarDeletar: $("btn-cancelar-deletar"),
    btnConfirmarDeletar: $("btn-confirmar-deletar"),

    // Config Taxas
    overlayTaxas: $("overlay-config-taxas"),
    btnVoltarTaxas: $("btn-voltar-taxas"),
    taxaDebitoTipoFixo: $("taxa-debito-tipo-fixo"),
    taxaDebitoTipoPct: $("taxa-debito-tipo-pct"),
    taxaDebitoWrapFixo: $("taxa-debito-wrap-fixo"),
    taxaDebitoWrapPct: $("taxa-debito-wrap-pct"),
    inputTaxaDebitoFixo: $("input-taxa-debito-fixo"),
    inputTaxaDebitoPct: $("input-taxa-debito-pct"),
    taxaCreditoTipoFixo: $("taxa-credito-tipo-fixo"),
    taxaCreditoTipoPct: $("taxa-credito-tipo-pct"),
    taxaCreditoWrapFixo: $("taxa-credito-wrap-fixo"),
    taxaCreditoWrapPct: $("taxa-credito-wrap-pct"),
    inputTaxaCreditoFixo: $("input-taxa-credito-fixo"),
    inputTaxaCreditoPct: $("input-taxa-credito-pct"),
    btnSalvarTaxas: $("btn-salvar-taxas"),

    // Backup
    overlayBackup: $("overlay-backup"),
    btnVoltarBackup: $("btn-voltar-backup"),
    btnBaixarBackup: $("btn-baixar-backup"),
    inputArquivoBackup: $("input-arquivo-backup"),
    btnEscolherBackup: $("btn-escolher-backup"),
    modalConfirmarBackup: $("modal-confirmar-backup"),
    textoModalBackup: $("texto-modal-backup"),
    btnCancelarBackup: $("btn-cancelar-backup"),
    btnConfirmarBackup: $("btn-confirmar-backup"),

    // Instalar & Dados Brutos
    modalInstalar: $("modal-instalar"),
    btnFecharInstalar: $("btn-fechar-instalar"),
    modalDadosBrutos: $("modal-dados-brutos"),
    textoModalBrutos: $("texto-modal-brutos"),
    textareaDadosBrutos: $("textarea-dados-brutos"),
    btnCopiarBrutos: $("btn-copiar-brutos"),
    btnFecharBrutos: $("btn-fechar-brutos"),

    toast: $("toast"),
  };

  // ==================== REGRAS DE CÁLCULO ====================
  function calcularTaxaPedido(pagamento, valorCentavos) {
    if (pagamento !== "Débito" && pagamento !== "Crédito") {
      return { taxaTipo: "nenhuma", taxaValorConfig: 0, taxaCentavos: 0 };
    }
    const cfg = pagamento === "Débito" ? estado.configTaxas.debito : estado.configTaxas.credito;
    if (cfg.tipo === "fixo") {
      return {
        taxaTipo: "fixo",
        taxaValorConfig: cfg.valor,
        taxaCentavos: Math.max(0, Math.round(cfg.valor)),
      };
    }
    return {
      taxaTipo: "percentual",
      taxaValorConfig: cfg.valor,
      taxaCentavos: Math.max(0, Math.round(valorCentavos * (cfg.valor / 100))),
    };
  }

  function formatarResumoTaxa(cfg) {
    return cfg.tipo === "fixo"
      ? formatarMoeda(cfg.valor)
      : `${formatarPercentual(cfg.valor)}%`;
  }

  function calcularSaldoGeralCentavos() {
    return estado.historico.reduce((acc, item) => acc + (item.totalLiquidoCentavos || 0), 0);
  }

  function calcularFechamento(dia, transporteCentavos) {
    const pedidos = dia.pedidos.map((p) => clonar(p));
    let totalBrutoCentavos = 0;
    let totalTaxasCentavos = 0;

    const brutoPorDona = { Alicia: 0, Patricia: 0, Alcione: 0 };
    const taxasPorDona = { Alicia: 0, Patricia: 0, Alcione: 0 };

    pedidos.forEach((p) => {
      totalBrutoCentavos += p.valorCentavos;
      totalTaxasCentavos += p.taxaCentavos || 0;
      if (Object.prototype.hasOwnProperty.call(brutoPorDona, p.dona)) {
        brutoPorDona[p.dona] += p.valorCentavos;
        taxasPorDona[p.dona] += p.taxaCentavos || 0;
      }
    });

    // Divisão do transporte por 3 com regra de centavo residual (Alicia -> Patricia -> Alcione)
    const base = Math.floor(transporteCentavos / 3);
    const resto = transporteCentavos % 3;
    const cotaTransporte = {};
    const rateio = {};

    DONAS.forEach((dona, idx) => {
      cotaTransporte[dona] = idx < resto ? base + 1 : base;
      rateio[dona] = brutoPorDona[dona] - taxasPorDona[dona] - cotaTransporte[dona];
    });

    const totalLiquidoCentavos = totalBrutoCentavos - totalTaxasCentavos - transporteCentavos;

    return {
      id: gerarId(),
      dataISO: dia.dataISO,
      dataBR: dia.dataBR,
      locked: true,
      fechadoEm: Date.now(),
      pedidos,
      qtdPedidos: pedidos.length,
      totalBrutoCentavos,
      transporteCentavos,
      totalTaxasCentavos,
      totalLiquidoCentavos,
      cotaTransporte,
      rateio,
    };
  }

  // ==================== TOAST & HELPERS VISUAIS ====================
  function mostrarToast(msg, duracao = 2600) {
    el.toast.textContent = msg;
    el.toast.classList.remove("oculto");
    clearTimeout(estado.toastTimer);
    estado.toastTimer = setTimeout(() => {
      el.toast.classList.add("oculto");
    }, duracao);
  }

  function mostrar(elm) { elm.classList.remove("oculto"); }
  function esconder(elm) { elm.classList.add("oculto"); }

  function cancelarTimerConfirmacao() {
    if (estado.timerConfirmacao) {
      clearInterval(estado.timerConfirmacao);
      estado.timerConfirmacao = null;
    }
  }

  function voltarParaHome() {
    cancelarTimerConfirmacao();
    esconder(el.menuRapido);
    esconder(el.overlayEtapa1);
    esconder(el.overlayEtapa2);
    esconder(el.overlayResumo);
    esconder(el.overlayRelatorio);
    esconder(el.overlayRecibo);
    esconder(el.overlayMenu);
    esconder(el.overlayTaxas);
    esconder(el.overlayBackup);
    esconder(el.modalFinalizar);
    esconder(el.modalExcluir);
    esconder(el.modalConfirmarBackup);
    esconder(el.modalInstalar);
    esconder(el.modalDeletarHistorico);
    estado.rascunho = null;
    estado.modoEdicao = false;
    estado.pedidoEmDetalheId = null;
    estado.fechamentoAbertoId = null;
    renderizarHome();
  }

  // ==================== VIRADA DE DIA (00:00 PROTEGIDA) ====================
  function verificarViradaDeDia() {
    const hojeISO = obterDataISO();
    if (estado.diaAtual.dataISO < hojeISO && estado.diaAtual.pedidos.length === 0) {
      estado.diaAtual = criarDiaVazio(hojeISO);
      salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);
    }
  }

  function diaAtualEstaAtrasado() {
    return estado.diaAtual.pedidos.length > 0 && estado.diaAtual.dataISO < obterDataISO();
  }

  // ==================== RENDERIZAÇÃO: HOME ====================
  function renderizarHome() {
    el.saldoGeralValor.textContent = formatarMoeda(calcularSaldoGeralCentavos());

    const qtdAbertos = estado.diaAtual.pedidos.length;
    if (qtdAbertos > 0) {
      mostrar(el.fabBadge);
      el.badgeRelatorio.textContent = String(qtdAbertos);
      mostrar(el.badgeRelatorio);
    } else {
      esconder(el.fabBadge);
      esconder(el.badgeRelatorio);
    }

    if (estado.historico.length === 0) {
      mostrar(el.historicoVazio);
      esconder(el.listaHistorico);
      el.listaHistorico.innerHTML = "";
    } else {
      esconder(el.historicoVazio);
      mostrar(el.listaHistorico);

      const ordenados = [...estado.historico].sort((a, b) => (b.fechadoEm || 0) - (a.fechadoEm || 0));
      el.listaHistorico.innerHTML = ordenados.map((f) => {
        const qtd = f.qtdPedidos || f.pedidos.length;
        const rotuloQtd = qtd === 1 ? "1 pedido" : `${qtd} pedidos`;
        return `
          <button class="card-historico" type="button" data-fechamento-id="${escapeHTML(f.id)}">
            <span class="card-historico-info">
              <span class="card-historico-data">${escapeHTML(f.dataBR)}</span>
              <span class="card-historico-meta">${rotuloQtd} · Somente leitura</span>
            </span>
            <span class="card-historico-dir">
              <span class="card-historico-valor">${formatarMoeda(f.totalLiquidoCentavos)}</span>
              <svg class="icone-seta-direita" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          </button>
        `;
      }).join("");
    }

    el.menuResumoTaxas.textContent =
      `Débito ${formatarResumoTaxa(estado.configTaxas.debito)} · Crédito ${formatarResumoTaxa(estado.configTaxas.credito)}`;
  }

  // ==================== FLUXO: REGISTRO RÁPIDO & CORRIGIR ====================
  function abrirNovoRegistro() {
    esconder(el.menuRapido);
    estado.modoEdicao = false;
    estado.pedidoEmDetalheId = null;
    estado.rascunho = {
      id: null,
      produtoSelect: "",
      produtoOutro: "",
      quantidade: 1,
      valorCentavos: 0,
      dona: "",
      pagamento: "",
      timestamp: null,
      horaMinuto: null,
      taxaOriginal: null,
      pagamentoOriginal: null,
      valorOriginal: null,
    };
    preencherTelaEtapa1();
    mostrar(el.overlayEtapa1);
  }

  function abrirEdicaoRegistro(pedidoId) {
    const pedido = estado.diaAtual.pedidos.find((p) => p.id === pedidoId);
    if (!pedido) return;

    estado.modoEdicao = true;
    estado.pedidoEmDetalheId = pedido.id;
    const ehFixo = PRODUTOS_FIXOS.includes(pedido.produto);

    estado.rascunho = {
      id: pedido.id,
      produtoSelect: ehFixo ? pedido.produto : "Outro...",
      produtoOutro: ehFixo ? "" : pedido.produto,
      quantidade: pedido.quantidade,
      valorCentavos: pedido.valorCentavos,
      dona: pedido.dona,
      pagamento: pedido.pagamento,
      timestamp: pedido.timestamp,
      horaMinuto: pedido.horaMinuto,
      taxaOriginal: {
        taxaTipo: pedido.taxaTipo,
        taxaValorConfig: pedido.taxaValorConfig,
        taxaCentavos: pedido.taxaCentavos,
      },
      pagamentoOriginal: pedido.pagamento,
      valorOriginal: pedido.valorCentavos,
    };

    preencherTelaEtapa1();
    esconder(el.overlayResumo);
    mostrar(el.overlayEtapa1);
  }

  function preencherTelaEtapa1() {
    const r = estado.rascunho;
    if (estado.modoEdicao) {
      el.tituloEtapa1.textContent = "Corrigir registro";
      el.subtituloEtapa1.textContent = "1 de 2 Produto";
      mostrar(el.subtituloEtapa1);
      el.labelValorTotal.textContent = "Valor pago";
    } else {
      el.tituloEtapa1.textContent = "Registro Rápido";
      esconder(el.subtituloEtapa1);
      el.labelValorTotal.textContent = "Total da venda";
    }

    el.selectProduto.value = r.produtoSelect;
    el.inputOutroProduto.value = r.produtoOutro;
    if (r.produtoSelect === "Outro...") {
      mostrar(el.grupoOutroProduto);
    } else {
      esconder(el.grupoOutroProduto);
    }

    el.valorQuantidade.textContent = String(r.quantidade);
    el.inputValorTotal.value = r.valorCentavos > 0 ? formatarNumeroInput(r.valorCentavos) : "";
    validarEtapa1();
  }

  function obterNomeProdutoRascunho() {
    const r = estado.rascunho;
    if (!r) return "";
    return r.produtoSelect === "Outro..." ? r.produtoOutro.trim() : r.produtoSelect;
  }

  function validarEtapa1() {
    const r = estado.rascunho;
    const nomeOk = obterNomeProdutoRascunho().length > 0;
    const qtdOk = r && r.quantidade >= 1;
    const valOk = r && r.valorCentavos > 0;
    el.btnAvancar.disabled = !(nomeOk && qtdOk && valOk);
  }

  function preencherTelaEtapa2() {
    const r = estado.rascunho;
    if (estado.modoEdicao) {
      el.tituloEtapa2.textContent = "Corrigir registro";
      el.subtituloEtapa2.textContent = "2 de 2 Pagamento";
      mostrar(el.subtituloEtapa2);
      mostrar(el.avisoHorarioEdicao);
      el.btnRegistrar.textContent = "Salvar";
    } else {
      el.tituloEtapa2.textContent = "Registro Rápido";
      esconder(el.subtituloEtapa2);
      esconder(el.avisoHorarioEdicao);
      el.btnRegistrar.textContent = "Registrar";
    }

    el.resumoEtapa2.textContent = `${r.quantidade}x ${obterNomeProdutoRascunho()} · ${formatarMoeda(r.valorCentavos)}`;

    document.querySelectorAll("[data-dona]").forEach((btn) => {
      btn.classList.toggle("selecionada", btn.dataset.dona === r.dona);
    });
    document.querySelectorAll("[data-pagamento]").forEach((btn) => {
      btn.classList.toggle("selecionada", btn.dataset.pagamento === r.pagamento);
    });

    atualizarAvisoTaxaEtapa2();
    validarEtapa2();
  }

  function calcularTaxaParaRascunho() {
    const r = estado.rascunho;
    if (
      estado.modoEdicao &&
      r.taxaOriginal &&
      r.pagamento === r.pagamentoOriginal &&
      r.valorCentavos === r.valorOriginal
    ) {
      return r.taxaOriginal;
    }
    return calcularTaxaPedido(r.pagamento, r.valorCentavos);
  }

  function atualizarAvisoTaxaEtapa2() {
    const r = estado.rascunho;
    if (r.pagamento === "Débito" || r.pagamento === "Crédito") {
      const taxa = calcularTaxaParaRascunho();
      const sufixoPct = taxa.taxaTipo === "percentual" ? ` (${formatarPercentual(taxa.taxaValorConfig)}%)` : "";
      el.avisoTaxaCartao.textContent = `Taxa: - ${formatarMoeda(taxa.taxaCentavos)}${sufixoPct}`;
      mostrar(el.avisoTaxaCartao);
    } else {
      esconder(el.avisoTaxaCartao);
    }
  }

  function validarEtapa2() {
    const r = estado.rascunho;
    el.btnRegistrar.disabled = !(r && r.dona && r.pagamento);
  }

  function salvarRascunho() {
    const r = estado.rascunho;
    if (!r) return;

    const produtoFinal = obterNomeProdutoRascunho();
    const taxaInfo = calcularTaxaParaRascunho();

    if (estado.modoEdicao && r.id) {
      const idx = estado.diaAtual.pedidos.findIndex((p) => p.id === r.id);
      if (idx === -1) return;

      const atualizado = {
        ...estado.diaAtual.pedidos[idx],
        produto: produtoFinal,
        quantidade: r.quantidade,
        valorCentavos: r.valorCentavos,
        dona: r.dona,
        pagamento: r.pagamento,
        taxaTipo: taxaInfo.taxaTipo,
        taxaValorConfig: taxaInfo.taxaValorConfig,
        taxaCentavos: taxaInfo.taxaCentavos,
        // timestamp e horaMinuto originais são preservados
      };

      estado.diaAtual.pedidos[idx] = atualizado;
      salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);

      esconder(el.overlayEtapa1);
      esconder(el.overlayEtapa2);
      estado.modoEdicao = false;
      estado.rascunho = null;

      renderizarRelatorioDia();
      renderizarHome();
      abrirResumoRegistro(atualizado, "detalhe");
      mostrarToast("✓ Alteração salva");
      return;
    }

    verificarViradaDeDia();
    const agora = new Date();
    const novoPedido = {
      id: gerarId(),
      produto: produtoFinal,
      quantidade: r.quantidade,
      valorCentavos: r.valorCentavos,
      dona: r.dona,
      pagamento: r.pagamento,
      taxaTipo: taxaInfo.taxaTipo,
      taxaValorConfig: taxaInfo.taxaValorConfig,
      taxaCentavos: taxaInfo.taxaCentavos,
      timestamp: agora.getTime(),
      horaMinuto: obterHoraMinuto(agora),
    };

    estado.diaAtual.pedidos.push(novoPedido);
    salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);

    esconder(el.overlayEtapa1);
    esconder(el.overlayEtapa2);
    estado.rascunho = null;

    renderizarHome();
    abrirResumoRegistro(novoPedido, "confirmacao");
    mostrarToast("✓ Salvo automaticamente");
  }

  // ==================== FLUXO: RESUMO DO REGISTRO (A & B) ====================
  function abrirResumoRegistro(pedido, modo) {
    cancelarTimerConfirmacao();
    estado.pedidoEmDetalheId = pedido.id;

    el.resumoProduto.textContent = pedido.produto;
    el.resumoQuantidade.textContent = String(pedido.quantidade);
    el.resumoValor.textContent = formatarMoeda(pedido.valorCentavos);
    el.resumoDona.textContent = pedido.dona;
    el.resumoPagamento.textContent = pedido.pagamento;
    el.resumoHorario.textContent = pedido.horaMinuto || "--:--";
    el.resumoHoraTopo.textContent = pedido.horaMinuto || "--:--";

    if (pedido.taxaCentavos > 0) {
      el.resumoTaxa.textContent = `- ${formatarMoeda(pedido.taxaCentavos)}`;
      mostrar(el.linhaResumoTaxa);
    } else {
      esconder(el.linhaResumoTaxa);
    }

    if (modo === "confirmacao") {
      esconder(el.resumoCabecalhoDetalhe);
      mostrar(el.resumoTopoConfirmacao);
      mostrar(el.linhaResumoHorario);
      mostrar(el.resumoTemporizador);
      mostrar(el.resumoRodapeConfirmacao);
      esconder(el.resumoRodapeDetalhe);

      estado.segundosRestantes = 10;
      el.temporizadorTexto.textContent = "Fecha em 10 segundos";
      el.barraTemporizadorFill.style.transform = "scaleX(1)";

      estado.timerConfirmacao = setInterval(() => {
        estado.segundosRestantes -= 1;
        if (estado.segundosRestantes <= 0) {
          cancelarTimerConfirmacao();
          voltarParaHome();
          return;
        }
        el.temporizadorTexto.textContent =
          estado.segundosRestantes === 1
            ? "Fecha em 1 segundo"
            : `Fecha em ${estado.segundosRestantes} segundos`;
        el.barraTemporizadorFill.style.transform = `scaleX(${estado.segundosRestantes / 10})`;
      }, 1000);
    } else {
      mostrar(el.resumoCabecalhoDetalhe);
      esconder(el.resumoTopoConfirmacao);
      esconder(el.linhaResumoHorario);
      esconder(el.resumoTemporizador);
      esconder(el.resumoRodapeConfirmacao);
      mostrar(el.resumoRodapeDetalhe);
    }

    mostrar(el.overlayResumo);
  }

  // ==================== FLUXO: RELATÓRIO DO DIA ====================
  function renderizarRelatorioDia() {
    const atrasado = diaAtualEstaAtrasado();
    el.relatorioDataStatus.textContent = `${estado.diaAtual.dataBR} · ${atrasado ? "Dia anterior em aberto" : "Sessão em aberto"}`;
    if (atrasado) mostrar(el.bannerDiaAnterior);
    else esconder(el.bannerDiaAnterior);

    const pedidos = [...estado.diaAtual.pedidos].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    let brutoTotal = 0;
    let taxasTotal = 0;
    pedidos.forEach((p) => {
      brutoTotal += p.valorCentavos;
      taxasTotal += p.taxaCentavos || 0;
    });

    el.relatorioQtdPedidos.textContent = String(pedidos.length);
    el.relatorioTotalBruto.textContent = formatarMoeda(brutoTotal);
    el.relatorioTotalTaxas.textContent = formatarMoeda(taxasTotal);
    el.btnAbrirFinalizarDia.disabled = pedidos.length === 0;

    if (pedidos.length === 0) {
      mostrar(el.relatorioVazio);
      esconder(el.listaRegistros);
      el.listaRegistros.innerHTML = "";
      return;
    }

    esconder(el.relatorioVazio);
    mostrar(el.listaRegistros);

    // Agrupamento por blocos de hora (mais recente -> menos recente)
    const grupos = [];
    const mapa = new Map();
    pedidos.forEach((p) => {
      const hora = (p.horaMinuto || "00:00").slice(0, 2) + "h";
      if (!mapa.has(hora)) {
        const bloco = { hora, itens: [] };
        mapa.set(hora, bloco);
        grupos.push(bloco);
      }
      mapa.get(hora).itens.push(p);
    });

    el.listaRegistros.innerHTML = grupos.map((g) => {
      const cards = g.itens.map((p) => {
        const taxaHtml = p.taxaCentavos > 0
          ? `<span class="badge-taxa">Taxa - ${formatarMoeda(p.taxaCentavos)}</span>`
          : "";
        return `
          <button class="card-registro" type="button" data-pedido-id="${escapeHTML(p.id)}">
            <span class="card-registro-esq">
              <span class="card-registro-produto">${escapeHTML(p.produto)} ${p.quantidade}×</span>
              <span class="card-registro-meta">${escapeHTML(p.dona)} · ${escapeHTML(p.pagamento)} · ${escapeHTML(p.horaMinuto)}</span>
            </span>
            <span class="card-registro-dir">
              <span class="card-registro-valores">
                <span class="card-registro-preco">${formatarMoeda(p.valorCentavos)}</span>
                ${taxaHtml}
              </span>
              <svg class="icone-seta-direita" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          </button>
        `;
      }).join("");

      return `
        <div class="bloco-hora">
          <span class="bloco-hora-titulo">${escapeHTML(g.hora)}</span>
          ${cards}
        </div>
      `;
    }).join("");
  }

  // ==================== FLUXO: FINALIZAR DIA ====================
  function abrirModalFinalizarDia() {
    if (estado.diaAtual.pedidos.length === 0) return;
    estado.finalizando = false;
    el.inputTransporte.value = "";
    mostrar(el.finalizarEstadoForm);
    esconder(el.finalizarEstadoCarregando);
    esconder(el.finalizarEstadoConcluido);
    mostrar(el.modalFinalizar);
    setTimeout(() => el.inputTransporte.focus(), 120);
  }

  function executarFinalizacaoDia() {
    if (estado.finalizando || estado.diaAtual.pedidos.length === 0) return;
    estado.finalizando = true;

    const transporteCentavos = parseBRLParaCentavos(el.inputTransporte.value);

    esconder(el.finalizarEstadoForm);
    mostrar(el.finalizarEstadoCarregando);

    setTimeout(() => {
      const fechamento = calcularFechamento(estado.diaAtual, transporteCentavos);
      estado.historico.unshift(fechamento);
      salvarComBackup(STORAGE_KEYS.HISTORICO, STORAGE_KEYS.HISTORICO_BACKUP, estado.historico, validarHistorico);

      estado.diaAtual = criarDiaVazio(obterDataISO());
      salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);

      esconder(el.finalizarEstadoCarregando);
      mostrar(el.finalizarEstadoConcluido);

      setTimeout(() => {
        estado.finalizando = false;
        voltarParaHome();
      }, 1350);
    }, 650);
  }

  // ==================== FLUXO: RECIBO DO DIA / PDF ====================
  function abrirRecibo(fechamentoId) {
    const f = estado.historico.find((item) => item.id === fechamentoId);
    if (!f) return;
    estado.fechamentoAbertoId = f.id;

    el.reciboDataSub.textContent = f.dataBR;

    const ordenados = [...f.pedidos].sort((a, b) => {
      const ia = DONAS.indexOf(a.dona);
      const ib = DONAS.indexOf(b.dona);
      if (ia !== ib) return ia - ib;
      return (a.timestamp || 0) - (b.timestamp || 0);
    });

    el.reciboTabelaCorpo.innerHTML = ordenados.map((p) => `
      <tr>
        <td>${escapeHTML(p.dona)}</td>
        <td>${escapeHTML(p.produto)}</td>
        <td class="col-centro">${p.quantidade}</td>
        <td class="col-direita">${formatarMoeda(p.valorCentavos)}</td>
        <td>${escapeHTML(p.pagamento)}</td>
      </tr>
    `).join("");

    el.reciboTotalBruto.textContent = formatarMoeda(f.totalBrutoCentavos);
    el.reciboTransporte.textContent =
      f.transporteCentavos > 0 ? `- ${formatarMoeda(f.transporteCentavos)}` : formatarMoeda(0);
    el.reciboTaxas.textContent =
      f.totalTaxasCentavos > 0 ? `- ${formatarMoeda(f.totalTaxasCentavos)}` : formatarMoeda(0);
    el.reciboLiquido.textContent = formatarMoeda(f.totalLiquidoCentavos);

    el.reciboRateioLista.innerHTML = DONAS.map((dona) => {
      const val = f.rateio && typeof f.rateio[dona] === "number" ? f.rateio[dona] : 0;
      return `
        <div class="recibo-linha">
          <span class="recibo-linha-label">${escapeHTML(dona)}</span>
          <span class="recibo-linha-valor">${formatarMoeda(val)}</span>
        </div>
      `;
    }).join("");

    mostrar(el.overlayRecibo);
  }

  // ==================== FLUXO: CONFIGURAÇÃO DAS TAXAS ====================
  let tipoDebitoTemp = "fixo";
  let tipoCreditoTemp = "fixo";

  function atualizarUITipoTaxa(canal, tipo) {
    if (canal === "debito") {
      tipoDebitoTemp = tipo;
      el.taxaDebitoTipoFixo.classList.toggle("ativo", tipo === "fixo");
      el.taxaDebitoTipoPct.classList.toggle("ativo", tipo === "percentual");
      if (tipo === "fixo") {
        mostrar(el.taxaDebitoWrapFixo);
        esconder(el.taxaDebitoWrapPct);
      } else {
        esconder(el.taxaDebitoWrapFixo);
        mostrar(el.taxaDebitoWrapPct);
      }
    } else {
      tipoCreditoTemp = tipo;
      el.taxaCreditoTipoFixo.classList.toggle("ativo", tipo === "fixo");
      el.taxaCreditoTipoPct.classList.toggle("ativo", tipo === "percentual");
      if (tipo === "fixo") {
        mostrar(el.taxaCreditoWrapFixo);
        esconder(el.taxaCreditoWrapPct);
      } else {
        esconder(el.taxaCreditoWrapFixo);
        mostrar(el.taxaCreditoWrapPct);
      }
    }
  }

  function abrirConfigTaxas() {
    const { debito, credito } = estado.configTaxas;
    atualizarUITipoTaxa("debito", debito.tipo);
    atualizarUITipoTaxa("credito", credito.tipo);

    el.inputTaxaDebitoFixo.value = debito.tipo === "fixo" ? formatarNumeroInput(debito.valor) : "1,00";
    el.inputTaxaDebitoPct.value = debito.tipo === "percentual" ? formatarPercentual(debito.valor) : "0,00";

    el.inputTaxaCreditoFixo.value = credito.tipo === "fixo" ? formatarNumeroInput(credito.valor) : "1,00";
    el.inputTaxaCreditoPct.value = credito.tipo === "percentual" ? formatarPercentual(credito.valor) : "0,00";

    mostrar(el.overlayTaxas);
  }

  function salvarConfigTaxas() {
    estado.configTaxas = {
      debito: tipoDebitoTemp === "fixo"
        ? { tipo: "fixo", valor: parseBRLParaCentavos(el.inputTaxaDebitoFixo.value) }
        : { tipo: "percentual", valor: parsePercentual(el.inputTaxaDebitoPct.value) },
      credito: tipoCreditoTemp === "fixo"
        ? { tipo: "fixo", valor: parseBRLParaCentavos(el.inputTaxaCreditoFixo.value) }
        : { tipo: "percentual", valor: parsePercentual(el.inputTaxaCreditoPct.value) },
    };

    salvarComBackup(STORAGE_KEYS.TAXAS, STORAGE_KEYS.TAXAS_BACKUP, estado.configTaxas, validarTaxas);
    renderizarHome();
    esconder(el.overlayTaxas);
    mostrarToast("✓ Taxas salvas");
  }

  // ==================== MODAL DADOS BRUTOS / ERRO ====================
  function abrirModalDadosBrutos(mensagem) {
    el.textoModalBrutos.textContent =
      mensagem || "Seus dados estão preservados abaixo. Você pode copiar como segurança.";
    el.textareaDadosBrutos.value = coletarDadosBrutos();
    mostrar(el.modalDadosBrutos);
  }

  // ==================== EVENTOS ====================
  function vincularEventos() {
    // Home & FAB
    el.btnAbrirMenu.addEventListener("click", () => mostrar(el.overlayMenu));
    el.btnHomeAdicionar.addEventListener("click", abrirNovoRegistro);
    el.btnFabMais.addEventListener("click", () => mostrar(el.menuRapido));

    el.btnAtualizarHistorico.addEventListener("click", () => {
      el.btnAtualizarHistorico.classList.remove("girando");
      void el.btnAtualizarHistorico.offsetWidth;
      el.btnAtualizarHistorico.classList.add("girando");
      verificarViradaDeDia();
      renderizarHome();
      mostrarToast("Atualizado");
    });

    el.listaHistorico.addEventListener("click", (e) => {
      const card = e.target.closest("[data-fechamento-id]");
      if (card) abrirRecibo(card.dataset.fechamentoId);
    });

    // Menu rápido
    el.btnFecharMenuRapido.addEventListener("click", () => esconder(el.menuRapido));
    el.menuRapido.addEventListener("click", (e) => {
      if (e.target === el.menuRapido) esconder(el.menuRapido);
    });
    el.btnAtalhoRegistro.addEventListener("click", abrirNovoRegistro);
    el.btnAtalhoRelatorio.addEventListener("click", () => {
      esconder(el.menuRapido);
      verificarViradaDeDia();
      renderizarRelatorioDia();
      mostrar(el.overlayRelatorio);
    });

    // Registro Etapa 1
    el.btnFecharEtapa1.addEventListener("click", () => {
      const estavaEditando = estado.modoEdicao;
      esconder(el.overlayEtapa1);
      estado.rascunho = null;
      estado.modoEdicao = false;
      if (estavaEditando && estado.pedidoEmDetalheId) mostrar(el.overlayResumo);
    });

    el.selectProduto.addEventListener("change", () => {
      estado.rascunho.produtoSelect = el.selectProduto.value;
      if (el.selectProduto.value === "Outro...") {
        mostrar(el.grupoOutroProduto);
        setTimeout(() => el.inputOutroProduto.focus(), 80);
      } else {
        esconder(el.grupoOutroProduto);
      }
      validarEtapa1();
    });

    el.inputOutroProduto.addEventListener("input", () => {
      estado.rascunho.produtoOutro = el.inputOutroProduto.value;
      validarEtapa1();
    });

    el.btnQtdMenos.addEventListener("click", () => {
      if (estado.rascunho.quantidade > 1) {
        estado.rascunho.quantidade -= 1;
        el.valorQuantidade.textContent = String(estado.rascunho.quantidade);
        validarEtapa1();
      }
    });

    el.btnQtdMais.addEventListener("click", () => {
      estado.rascunho.quantidade += 1;
      el.valorQuantidade.textContent = String(estado.rascunho.quantidade);
      validarEtapa1();
    });

    el.inputValorTotal.addEventListener("input", () => {
      estado.rascunho.valorCentavos = parseBRLParaCentavos(el.inputValorTotal.value);
      validarEtapa1();
    });

    el.inputValorTotal.addEventListener("blur", () => {
      if (estado.rascunho && estado.rascunho.valorCentavos > 0) {
        el.inputValorTotal.value = formatarNumeroInput(estado.rascunho.valorCentavos);
      }
    });

    el.btnAvancar.addEventListener("click", () => {
      preencherTelaEtapa2();
      mostrar(el.overlayEtapa2);
    });

    // Registro Etapa 2
    el.btnVoltarEtapa1.addEventListener("click", () => esconder(el.overlayEtapa2));
    el.btnFecharEtapa2.addEventListener("click", () => {
      const estavaEditando = estado.modoEdicao;
      esconder(el.overlayEtapa2);
      esconder(el.overlayEtapa1);
      estado.rascunho = null;
      estado.modoEdicao = false;
      if (estavaEditando && estado.pedidoEmDetalheId) mostrar(el.overlayResumo);
    });

    document.querySelectorAll("[data-dona]").forEach((btn) => {
      btn.addEventListener("click", () => {
        estado.rascunho.dona = btn.dataset.dona;
        document.querySelectorAll("[data-dona]").forEach((b) =>
          b.classList.toggle("selecionada", b === btn)
        );
        validarEtapa2();
      });
    });

    document.querySelectorAll("[data-pagamento]").forEach((btn) => {
      btn.addEventListener("click", () => {
        estado.rascunho.pagamento = btn.dataset.pagamento;
        document.querySelectorAll("[data-pagamento]").forEach((b) =>
          b.classList.toggle("selecionada", b === btn)
        );
        atualizarAvisoTaxaEtapa2();
        validarEtapa2();
      });
    });

    el.btnRegistrar.addEventListener("click", salvarRascunho);

    // Resumo do Registro (A e B)
    el.btnFecharConfirmacao.addEventListener("click", voltarParaHome);
    el.btnVoltarResumo.addEventListener("click", () => {
      esconder(el.overlayResumo);
      estado.pedidoEmDetalheId = null;
    });
    el.btnCorrigirRegistro.addEventListener("click", () => {
      if (estado.pedidoEmDetalheId) abrirEdicaoRegistro(estado.pedidoEmDetalheId);
    });
    el.btnExcluirRegistro.addEventListener("click", () => mostrar(el.modalExcluir));

    // Modal Excluir
    el.btnCancelarExclusao.addEventListener("click", () => esconder(el.modalExcluir));
    el.btnConfirmarExclusao.addEventListener("click", () => {
      if (!estado.pedidoEmDetalheId) return;
      estado.diaAtual.pedidos = estado.diaAtual.pedidos.filter((p) => p.id !== estado.pedidoEmDetalheId);
      salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);
      esconder(el.modalExcluir);
      esconder(el.overlayResumo);
      estado.pedidoEmDetalheId = null;
      renderizarRelatorioDia();
      renderizarHome();
      mostrarToast("Registro excluído");
    });

    // Relatório do Dia
    el.btnFecharRelatorio.addEventListener("click", voltarParaHome);
    el.btnRelatorioAdicionar.addEventListener("click", abrirNovoRegistro);
    el.listaRegistros.addEventListener("click", (e) => {
      const card = e.target.closest("[data-pedido-id]");
      if (!card) return;
      const pedido = estado.diaAtual.pedidos.find((p) => p.id === card.dataset.pedidoId);
      if (pedido) abrirResumoRegistro(pedido, "detalhe");
    });
    el.btnAbrirFinalizarDia.addEventListener("click", abrirModalFinalizarDia);

    // Finalizar Dia
    el.btnFecharModalFinalizar.addEventListener("click", () => {
      if (!estado.finalizando) esconder(el.modalFinalizar);
    });
    el.inputTransporte.addEventListener("blur", () => {
      const c = parseBRLParaCentavos(el.inputTransporte.value);
      if (c > 0) el.inputTransporte.value = formatarNumeroInput(c);
    });
    el.btnConfirmarFinalizar.addEventListener("click", executarFinalizacaoDia);

    // Recibo / PDF
    el.btnFecharRecibo.addEventListener("click", () => {
      esconder(el.overlayRecibo);
      estado.fechamentoAbertoId = null;
    });
    el.btnBaixarPdf.addEventListener("click", () => {
      const f = estado.historico.find((i) => i.id === estado.fechamentoAbertoId);
      if (f) {
        window.ZUPPdf.baixarPdf(f);
        mostrarToast("PDF baixado");
      }
    });
    el.btnCompartilharWhatsapp.addEventListener("click", async () => {
      const f = estado.historico.find((i) => i.id === estado.fechamentoAbertoId);
      if (!f) return;
      const res = await window.ZUPPdf.compartilharWhatsApp(f);
      if (res.modo === "download") {
        mostrarToast("PDF baixado — anexe no WhatsApp");
      }
    });
    el.btnImprimirPdf.addEventListener("click", () => window.ZUPPdf.imprimir());

    // Menu
    el.btnFecharMenu.addEventListener("click", () => esconder(el.overlayMenu));
    el.menuItemTaxas.addEventListener("click", abrirConfigTaxas);
    el.menuItemBackup.addEventListener("click", () => mostrar(el.overlayBackup));
    el.btnAbrirDadosBrutos.addEventListener("click", () => abrirModalDadosBrutos());

    el.menuItemDeletarHistorico.addEventListener("click", () => {
      el.checkDeletarAberto.checked = false;
      const qtdDias = estado.historico.length;
      const qtdAbertos = estado.diaAtual.pedidos.length;
      if (qtdDias === 0 && qtdAbertos === 0) {
        mostrarToast("Não há registros para deletar");
        return;
      }
      const labelCheck = el.checkDeletarAberto.closest("label");
      if (qtdAbertos > 0) mostrar(labelCheck);
      else esconder(labelCheck);

      el.textoModalDeletar.textContent = qtdDias === 0
        ? "O histórico já está vazio. Marque abaixo se quiser apagar os registros em aberto de hoje."
        : "Todos os " + qtdDias + (qtdDias === 1 ? " dia fechado será removido" : " dias fechados serão removidos") + " e o Saldo geral voltará para R$ 0,00. Isso não pode ser desfeito.";
      mostrar(el.modalDeletarHistorico);
    });

    el.btnCancelarDeletar.addEventListener("click", () => {
      esconder(el.modalDeletarHistorico);
    });

    el.btnConfirmarDeletar.addEventListener("click", () => {
      const apagarAberto = el.checkDeletarAberto.checked;
      if (estado.historico.length === 0 && !apagarAberto) {
        mostrarToast("Marque a opção para apagar os registros em aberto");
        return;
      }
      estado.historico = [];
      salvarComBackup(STORAGE_KEYS.HISTORICO, STORAGE_KEYS.HISTORICO_BACKUP, estado.historico, validarHistorico);

      if (apagarAberto) {
        estado.diaAtual = criarDiaVazio(obterDataISO());
        salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);
      }

      esconder(el.modalDeletarHistorico);
      esconder(el.overlayMenu);
      renderizarHome();
      mostrarToast(apagarAberto ? "Tudo apagado" : "Histórico apagado");
    });

    el.menuItemInstalar.addEventListener("click", async () => {
      if (estado.deferredInstallPrompt) {
        estado.deferredInstallPrompt.prompt();
        const choice = await estado.deferredInstallPrompt.userChoice;
        estado.deferredInstallPrompt = null;
        if (choice && choice.outcome === "accepted") {
          esconder(el.menuItemInstalar);
          esconder(el.divisorInstalar);
          mostrarToast("ZUP adicionado à tela inicial!");
        }
      } else {
        mostrar(el.modalInstalar);
      }
    });

    el.btnFecharInstalar.addEventListener("click", () => esconder(el.modalInstalar));

    // Config Taxas
    el.btnVoltarTaxas.addEventListener("click", () => esconder(el.overlayTaxas));
    el.taxaDebitoTipoFixo.addEventListener("click", () => atualizarUITipoTaxa("debito", "fixo"));
    el.taxaDebitoTipoPct.addEventListener("click", () => atualizarUITipoTaxa("debito", "percentual"));
    el.taxaCreditoTipoFixo.addEventListener("click", () => atualizarUITipoTaxa("credito", "fixo"));
    el.taxaCreditoTipoPct.addEventListener("click", () => atualizarUITipoTaxa("credito", "percentual"));
    el.btnSalvarTaxas.addEventListener("click", salvarConfigTaxas);

    // Backup
    el.btnVoltarBackup.addEventListener("click", () => esconder(el.overlayBackup));
    el.btnBaixarBackup.addEventListener("click", () => {
      window.ZUPPdf.baixarBackupJson({
        app: "ZUP",
        versao: "1.0",
        exportadoEm: new Date().toISOString(),
        diaAtual: estado.diaAtual,
        historico: estado.historico,
        configTaxas: estado.configTaxas,
      });
      mostrarToast("Cópia de segurança baixada");
    });

    el.btnEscolherBackup.addEventListener("click", () => {
      el.inputArquivoBackup.value = "";
      el.inputArquivoBackup.click();
    });

    el.inputArquivoBackup.addEventListener("change", async () => {
      const file = el.inputArquivoBackup.files && el.inputArquivoBackup.files[0];
      if (!file) return;
      try {
        const dados = await window.ZUPPdf.lerEValidarBackup(file);
        estado.backupPendente = dados;
        const qtdDias = dados.historico.length;
        el.textoModalBackup.textContent =
          `O arquivo contém ${qtdDias} ${qtdDias === 1 ? "dia fechado" : "dias fechados"} e ${dados.diaAtual.pedidos.length} registro(s) em aberto. Os dados atuais serão substituídos.`;
        mostrar(el.modalConfirmarBackup);
      } catch (err) {
        mostrarToast(err.message || "Arquivo de cópia inválido");
      }
    });

    el.btnCancelarBackup.addEventListener("click", () => {
      estado.backupPendente = null;
      esconder(el.modalConfirmarBackup);
    });

    el.btnConfirmarBackup.addEventListener("click", () => {
      const dados = estado.backupPendente;
      if (!dados) return;
      estado.diaAtual = dados.diaAtual;
      estado.historico = dados.historico;
      estado.configTaxas = dados.configTaxas;

      salvarComBackup(STORAGE_KEYS.DIA_ATUAL, STORAGE_KEYS.DIA_ATUAL_BACKUP, estado.diaAtual, validarDia);
      salvarComBackup(STORAGE_KEYS.HISTORICO, STORAGE_KEYS.HISTORICO_BACKUP, estado.historico, validarHistorico);
      salvarComBackup(STORAGE_KEYS.TAXAS, STORAGE_KEYS.TAXAS_BACKUP, estado.configTaxas, validarTaxas);

      estado.backupPendente = null;
      esconder(el.modalConfirmarBackup);
      esconder(el.overlayBackup);
      esconder(el.overlayMenu);
      renderizarHome();
      mostrarToast("✓ Dados restaurados");
    });

    // Dados Brutos
    el.btnFecharBrutos.addEventListener("click", () => esconder(el.modalDadosBrutos));
    el.btnCopiarBrutos.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(el.textareaDadosBrutos.value);
        mostrarToast("Copiado!");
      } catch (_) {
        el.textareaDadosBrutos.select();
        document.execCommand("copy");
        mostrarToast("Copiado!");
      }
    });

    // Instalação PWA Android
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      estado.deferredInstallPrompt = e;
    });

    window.addEventListener("appinstalled", () => {
      estado.deferredInstallPrompt = null;
      esconder(el.menuItemInstalar);
      esconder(el.divisorInstalar);
    });

    // Virada de dia automática ao retomar o app
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        verificarViradaDeDia();
        renderizarHome();
      }
    });
  }

  // ==================== INICIALIZAÇÃO ====================
  function iniciar() {
    // Carrega dados locais de forma segura
    estado.diaAtual = lerComBackup(
      STORAGE_KEYS.DIA_ATUAL,
      STORAGE_KEYS.DIA_ATUAL_BACKUP,
      validarDia,
      criarDiaVazio()
    );
    estado.historico = lerComBackup(
      STORAGE_KEYS.HISTORICO,
      STORAGE_KEYS.HISTORICO_BACKUP,
      validarHistorico,
      []
    );
    estado.configTaxas = lerComBackup(
      STORAGE_KEYS.TAXAS,
      STORAGE_KEYS.TAXAS_BACKUP,
      validarTaxas,
      TAXAS_PADRAO
    );

    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
      esconder(el.menuItemInstalar);
      esconder(el.divisorInstalar);
    }

    verificarViradaDeDia();
    vincularEventos();
    renderizarHome();

    // Checa virada de dia à meia-noite caso o app permaneça aberto
    setInterval(() => {
      const antes = estado.diaAtual.dataISO;
      verificarViradaDeDia();
      if (antes !== estado.diaAtual.dataISO) renderizarHome();
    }, 60000);

    // Pede armazenamento persistente para reduzir limpeza pelo Android
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }

    // Registra Service Worker (offline)
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    if (erroLeituraCritico) {
      abrirModalDadosBrutos(
        "Houve um problema ao ler parte dos registros salvos. Nada foi apagado — copie os dados abaixo como segurança."
      );
    }
  }

  iniciar();
})();
