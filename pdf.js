/* ==================================================
   ZUP — Gerador de PDF Real Offline & Backup (.json)
   Sem dependências externas ou CDN (PDF 1.4 puro).
   ================================================== */

(function (global) {
  "use strict";

  const ORDEM_DONAS = ["Alicia", "Patricia", "Alcione"];

  function formatarMoeda(centavos) {
    const negativo = centavos < 0;
    const abs = Math.abs(Math.round(centavos));
    const reais = Math.floor(abs / 100);
    const resto = String(abs % 100).padStart(2, "0");
    const reaisFmt = reais.toLocaleString("pt-BR");
    return negativo ? `- R$ ${reaisFmt},${resto}` : `R$ ${reaisFmt},${resto}`;
  }

  /* Converte texto Unicode para bytes WinAnsi (Latin-1 para acentos pt-BR) */
  function paraWinAnsiBytes(str) {
    const limpo = String(str || "")
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u00D7/g, "x")
      .replace(/\u2026/g, "...");
    const bytes = [];
    for (let i = 0; i < limpo.length; i++) {
      const code = limpo.charCodeAt(i);
      if (code === 0x0A || code === 0x0D || (code >= 0x20 && code <= 0x7E) || (code >= 0xA0 && code <= 0xFF)) {
        bytes.push(code);
      } else {
        bytes.push(0x3F); // '?'
      }
    }
    return bytes;
  }

  function escaparPdfTexto(str) {
    const bytes = paraWinAnsiBytes(str);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x5C) out += "\\\\";
      else if (b === 0x28) out += "\\(";
      else if (b === 0x29) out += "\\)";
      else out += String.fromCharCode(b);
    }
    return out;
  }

  /* Estimativa leve de largura para alinhar colunas à direita */
  function larguraAproximada(texto, tamanhoFonte, negrito) {
    const fator = negrito ? 1.05 : 1.0;
    let unidades = 0;
    const s = String(texto || "");
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if ("ilI.,:;!| ".includes(ch)) unidades += 0.28;
      else if ("fjt()[]".includes(ch)) unidades += 0.34;
      else if ("mwMW".includes(ch)) unidades += 0.82;
      else if (ch >= "A" && ch <= "Z") unidades += 0.64;
      else if (ch >= "0" && ch <= "9") unidades += 0.56;
      else unidades += 0.52;
    }
    return unidades * tamanhoFonte * fator;
  }

  function truncarTexto(texto, maxLargura, tamanhoFonte, negrito) {
    let s = String(texto || "");
    if (larguraAproximada(s, tamanhoFonte, negrito) <= maxLargura) return s;
    while (s.length > 3 && larguraAproximada(s + "...", tamanhoFonte, negrito) > maxLargura) {
      s = s.slice(0, -1);
    }
    return s + "...";
  }

  function construirPdfBlob(fechamento) {
    const larguraPagina = 595; // A4
    const alturaPagina = 842;
    const margemEsq = 44;
    const margemDir = 551;
    const larguraUtil = margemDir - margemEsq;

    const paginas = [];
    let cmds = [];
    let y = 788;

    function novaPagina() {
      if (cmds.length > 0) paginas.push(cmds.join("\n"));
      cmds = [];
      y = 788;
    }

    function garantirEspaco(alturaNecessaria) {
      if (y - alturaNecessaria < 54) {
        novaPagina();
      }
    }

    function texto(x, py, conteudo, tamanho, negrito, cinza) {
      const fonte = negrito ? "/F2" : "/F1";
      const cor = typeof cinza === "number" ? `${cinza.toFixed(2)} g` : "0.05 g";
      cmds.push(`${cor} BT ${fonte} ${tamanho} Tf 1 0 0 1 ${x.toFixed(1)} ${py.toFixed(1)} Tm (${escaparPdfTexto(conteudo)}) Tj ET`);
    }

    function textoDireita(xDir, py, conteudo, tamanho, negrito, cinza) {
      const w = larguraAproximada(conteudo, tamanho, negrito);
      texto(xDir - w, py, conteudo, tamanho, negrito, cinza);
    }

    function retangulo(x, py, w, h, preenchimentoCinza, bordaCinza) {
      if (preenchimentoCinza !== null) {
        cmds.push(`${preenchimentoCinza.toFixed(2)} g ${x.toFixed(1)} ${py.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
      }
      if (bordaCinza !== null) {
        cmds.push(`${bordaCinza.toFixed(2)} G 0.6 w ${x.toFixed(1)} ${py.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S`);
      }
    }

    function linhaH(x1, x2, py, cinza, espessura) {
      cmds.push(`${cinza.toFixed(2)} G ${(espessura || 0.6).toFixed(2)} w ${x1.toFixed(1)} ${py.toFixed(1)} m ${x2.toFixed(1)} ${py.toFixed(1)} l S`);
    }

    // Cabeçalho principal
    texto(margemEsq, y, `Fechamento do Dia ${fechamento.dataBR}`, 19, true, 0.05);
    textoDireita(margemDir, y + 2, "ZUP", 11, true, 0.45);
    y -= 14;
    linhaH(margemEsq, margemDir, y, 0.1, 1.2);
    y -= 24;

    // Colunas da tabela
    const colPessoa = margemEsq + 8;
    const colProduto = margemEsq + 100;
    const colQtd = margemEsq + 298;
    const colValor = margemEsq + 408;
    const colPagamento = margemEsq + 422;

    function desenharCabecalhoTabela() {
      retangulo(margemEsq, y - 8, larguraUtil, 24, 0.95, 0.78);
      texto(colPessoa, y, "Pessoa", 10, true, 0.25);
      texto(colProduto, y, "Produto vendido", 10, true, 0.25);
      textoDireita(colQtd, y, "Qtd", 10, true, 0.25);
      textoDireita(colValor, y, "Valor total", 10, true, 0.25);
      texto(colPagamento, y, "Pagamento", 10, true, 0.25);
      y -= 26;
    }

    desenharCabecalhoTabela();

    // Pedidos ordenados por pessoa (Alicia -> Patricia -> Alcione)
    const pedidosOrdenados = [...fechamento.pedidos].sort((a, b) => {
      const ia = ORDEM_DONAS.indexOf(a.dona);
      const ib = ORDEM_DONAS.indexOf(b.dona);
      if (ia !== ib) return ia - ib;
      return (a.timestamp || 0) - (b.timestamp || 0);
    });

    pedidosOrdenados.forEach((p, idx) => {
      if (y < 90) {
        novaPagina();
        desenharCabecalhoTabela();
      }
      if (idx % 2 === 1) {
        retangulo(margemEsq, y - 6, larguraUtil, 22, 0.98, null);
      }
      texto(colPessoa, y, p.dona, 10, false, 0.06);
      texto(colProduto, y, truncarTexto(p.produto, 165, 10, false), 10, false, 0.06);
      textoDireita(colQtd, y, String(p.quantidade), 10, false, 0.06);
      textoDireita(colValor, y, formatarMoeda(p.valorCentavos), 10, false, 0.06);
      texto(colPagamento, y, p.pagamento, 10, false, 0.06);
      linhaH(margemEsq, margemDir, y - 6, 0.90, 0.5);
      y -= 22;
    });

    y -= 22;
    garantirEspaco(140);

    // Bloco: Resumo do Dia
    texto(margemEsq, y, "Resumo do Dia", 13, true, 0.05);
    y -= 18;
    retangulo(margemEsq, y - 8, larguraUtil, 22, 0.95, 0.78);
    texto(margemEsq + 8, y, "Descrição", 10, true, 0.25);
    textoDireita(margemDir - 8, y, "Valor", 10, true, 0.25);
    y -= 24;

    const linhasResumo = [
      ["Total ganho no dia", formatarMoeda(fechamento.totalBrutoCentavos), false],
      ["Total gasto com transporte", fechamento.transporteCentavos > 0 ? `- ${formatarMoeda(fechamento.transporteCentavos)}` : formatarMoeda(0), false],
      ["Total de desconto da maquininha", fechamento.totalTaxasCentavos > 0 ? `- ${formatarMoeda(fechamento.totalTaxasCentavos)}` : formatarMoeda(0), false],
      ["Valor total líquido", formatarMoeda(fechamento.totalLiquidoCentavos), true],
    ];

    linhasResumo.forEach(([label, val, negrito]) => {
      if (negrito) retangulo(margemEsq, y - 6, larguraUtil, 23, 0.95, null);
      texto(margemEsq + 8, y, label, negrito ? 11 : 10, negrito, 0.06);
      textoDireita(margemDir - 8, y, val, negrito ? 11 : 10, true, 0.06);
      linhaH(margemEsq, margemDir, y - 6, 0.88, 0.5);
      y -= 23;
    });

    y -= 22;
    garantirEspaco(120);

    // Bloco: Valor que cada uma vai receber
    texto(margemEsq, y, "Valor que cada uma vai receber", 13, true, 0.05);
    y -= 18;
    retangulo(margemEsq, y - 8, larguraUtil, 22, 0.95, 0.78);
    texto(margemEsq + 8, y, "Pessoa", 10, true, 0.25);
    textoDireita(margemDir - 8, y, "Valor", 10, true, 0.25);
    y -= 24;

    ORDEM_DONAS.forEach((dona) => {
      const valCent = fechamento.rateio && typeof fechamento.rateio[dona] === "number"
        ? fechamento.rateio[dona]
        : 0;
      texto(margemEsq + 8, y, dona, 10, false, 0.06);
      textoDireita(margemDir - 8, y, formatarMoeda(valCent), 10, true, 0.06);
      linhaH(margemEsq, margemDir, y - 6, 0.88, 0.5);
      y -= 22;
    });

    paginas.push(cmds.join("\n"));

    // Monta objetos PDF 1.4 com offsets exatos (1 byte por char)
    const objetos = [];
    function adicionarObj(corpo) {
      objetos.push(corpo);
      return objetos.length;
    }

    const catalogId = adicionarObj("");
    const pagesId = adicionarObj("");
    const fontRegId = adicionarObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const fontBoldId = adicionarObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

    const pageIds = [];
    paginas.forEach((conteudo) => {
      const streamLength = conteudo.length;
      const contentId = adicionarObj(`<< /Length ${streamLength} >>\nstream\n${conteudo}\nendstream`);
      const pageId = adicionarObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${larguraPagina} ${alturaPagina}] /Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    });

    objetos[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objetos[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

    let pdfStr = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const offsets = [0];

    objetos.forEach((corpo, i) => {
      offsets.push(pdfStr.length);
      pdfStr += `${i + 1} 0 obj\n${corpo}\nendobj\n`;
    });

    const xrefOffset = pdfStr.length;
    pdfStr += `xref\n0 ${objetos.length + 1}\n`;
    pdfStr += "0000000000 65535 f \n";
    for (let i = 1; i < offsets.length; i++) {
      pdfStr += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }

    pdfStr += `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    const bytes = new Uint8Array(pdfStr.length);
    for (let i = 0; i < pdfStr.length; i++) {
      bytes[i] = pdfStr.charCodeAt(i) & 0xFF;
    }

    return new Blob([bytes], { type: "application/pdf" });
  }

  function nomeArquivoPdf(fechamento) {
    const dataLimpa = String(fechamento.dataBR || "dia").replace(/\//g, "-");
    return `ZUP-fechamento-${dataLimpa}.pdf`;
  }

  function baixarBlob(blob, nomeArquivo) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function baixarPdf(fechamento) {
    const blob = construirPdfBlob(fechamento);
    baixarBlob(blob, nomeArquivoPdf(fechamento));
  }

  async function compartilharWhatsApp(fechamento) {
    const blob = construirPdfBlob(fechamento);
    const fileName = nomeArquivoPdf(fechamento);
    const file = new File([blob], fileName, { type: "application/pdf" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `Fechamento do Dia ${fechamento.dataBR}`,
          text: `Fechamento ZUP — ${fechamento.dataBR} (Líquido: ${formatarMoeda(fechamento.totalLiquidoCentavos)})`,
          files: [file],
        });
        return { modo: "share" };
      } catch (err) {
        if (err && err.name === "AbortError") {
          return { modo: "cancelado" };
        }
      }
    }

    baixarBlob(blob, fileName);
    return { modo: "download" };
  }

  function baixarBackupJson(payload) {
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const hoje = new Date();
    const dia = String(hoje.getDate()).padStart(2, "0");
    const mes = String(hoje.getMonth() + 1).padStart(2, "0");
    const ano = hoje.getFullYear();
    baixarBlob(blob, `ZUP-backup-${dia}-${mes}-${ano}.json`);
  }

  function lerEValidarBackup(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const dados = JSON.parse(String(reader.result || ""));
          if (!dados || typeof dados !== "object") {
            throw new Error("Arquivo inválido.");
          }
          if (!dados.diaAtual || !Array.isArray(dados.diaAtual.pedidos) || !Array.isArray(dados.historico)) {
            throw new Error("Estrutura de backup do ZUP não encontrada.");
          }
          if (!dados.configTaxas || !dados.configTaxas.debito || !dados.configTaxas.credito) {
            throw new Error("Configurações de taxa ausentes no arquivo.");
          }
          resolve(dados);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
      reader.readAsText(file);
    });
  }

  global.ZUPPdf = {
    construirPdfBlob,
    baixarPdf,
    compartilharWhatsApp,
    baixarBackupJson,
    lerEValidarBackup,
    imprimir: () => window.print(),
  };
})(window);
