// Cleans a client's notes: keeps the text lines as they are, drops carrier names,
// activation dates and "Abrir", removes landlines and repeated numbers, and
// formats values (R$) and cell phones the same way every time.
(function (raiz) {
  const OPERADORAS = ["vivo", "claro", "tim", "oi", "nextel", "algar", "algar telecom", "sercomtel", "ctbc", "correios celular", "surf", "porto seguro conecta", "vivo fixo", "claro fixo", "embratel", "gvt", "net", "brisanet"];
  const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

  function linhaInutil(l) {
    const t = semAcento(l).replace(/[:.\s]+$/, "");
    if (!t) return true;
    if (OPERADORAS.includes(t)) return true;
    if (t === "abrir") return true;
    if (/^data de ativacao/.test(t)) return true;
    if (/^(ativacao|portabilidade|data|data invalida)$/.test(t)) return true;
    if (/^\d{1,2}\/\d{1,2}\/\d{2,4}(\s+abrir)?$/.test(t)) return true;
    return false;
  }

  // Phone-like runs: optional +55, optional (DDD), 8–9 digits with spaces/dots/dashes.
  const RE_TEL = /(?:\+?55[\s.-]*)?(?:\(\s*\d{2}\s*\)|\b\d{2})?[\s.-]*\d{4,5}[\s.-]?\d{4}\b/g;

  // Rule: the first digit after the area code decides. 3 = landline → removed.
  // 8 or 9 (and other non-3 digits) are kept. 0 or 1 is never a real number → removed.
  function analisarTelefone(bruto) {
    let d = bruto.replace(/\D/g, "");
    if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
    let ddd = "", num = d;
    if (d.length === 10 || d.length === 11) { ddd = d.slice(0, 2); num = d.slice(2); }
    else if (d.length !== 8 && d.length !== 9) return null; // not a phone (e.g. a process number) — leave the text alone
    if (num[0] === "3" || num[0] === "0" || num[0] === "1") return { tipo: "fixo" };
    const corpo = num.length === 9 ? num.slice(0, 5) + "-" + num.slice(5) : num.slice(0, 4) + "-" + num.slice(4);
    return { tipo: "cel", chave: num, txt: (ddd ? "(" + ddd + ") " : "") + corpo };
  }

  function formatarValor(n) {
    return "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  // "900,00", "1.500", "R$ 2.000,00", "3000" inside parentheses or after "valor:"
  function arrumarValores(l) {
    const conv = (s) => {
      let t = s.replace(/r\$\s*/i, "").trim();
      if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
      else t = t.replace(/\./g, "");
      const n = Number(t);
      return isFinite(n) && n > 0 ? formatarValor(n) : null;
    };
    l = l.replace(/\(\s*((?:r\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|(?:r\$\s*)?\d+(?:,\d{1,2})?)\s*\)/gi, (m, v) => { const f = conv(v); return f ? "(" + f + ")" : m; });
    l = l.replace(/^(\s*valor\s*:?\s*)((?:r\$\s*)?[\d.,]+)\s*$/i, (m, a, v) => { const f = conv(v); return f ? a + f : m; });
    return l;
  }

  function organizar(texto) {
    const vistos = new Set();
    const res = { linhas: [], fixos: 0, repetidos: 0, celulares: 0, removidas: 0 };
    for (const original of String(texto || "").replace(/\r/g, "").split("\n")) {
      if (linhaInutil(original)) { if (original.trim()) res.removidas++; continue; }
      let teveTel = false, sobrouTel = false;
      let l = original.replace(RE_TEL, (m) => {
        const p = analisarTelefone(m);
        if (!p) return m;
        teveTel = true;
        if (p.tipo === "fixo") { res.fixos++; return ""; }
        if (vistos.has(p.chave.slice(-9))) { res.repetidos++; return ""; }
        vistos.add(p.chave.slice(-9)); res.celulares++; sobrouTel = true;
        const lead = m.match(/^\s*/)[0];
        return (lead ? " " : "") + p.txt;
      });
      // drop dates/carrier names left on a phone line ("(27) 99999-1111 VIVO 02/04/2026")
      if (teveTel) {
        l = l.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "").replace(/\babrir\b/gi, "");
        for (const op of OPERADORAS) l = l.replace(new RegExp("\\b" + op + "\\b", "gi"), "");
        l = l.replace(/\s{2,}/g, " ").replace(/\s*[-–|,;]\s*$/, "").trim();
        if (!sobrouTel && !/[a-zà-ú]{2,}/i.test(l)) continue; // only a landline was here
        if (!sobrouTel && /:\s*$/.test(l)) continue;           // "fixo:" with its number removed
      } else {
        l = arrumarValores(l).replace(/[ \t]{2,}/g, " ").replace(/\s+[-–]\s*$/, "").trim();
      }
      if (l) res.linhas.push(l);
    }
    res.texto = res.linhas.join("\n");
    return res;
  }

  // Value typed in a field: "900", "900,00", "1.500", "R$ 2.000,00" → "R$ 900,00"
  function valorCampo(v) {
    let t = String(v || "").replace(/r\$\s*/i, "").replace(/\s/g, "");
    if (!t) return "";
    if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
    else if (/\.\d{1,2}$/.test(t) && !/\.\d{3}$/.test(t)) t = t.replace(/,/g, "");
    else t = t.replace(/[.,]/g, "");
    const n = Number(t);
    return isFinite(n) && n > 0 ? formatarValor(n) : String(v).trim();
  }
  // Phones field: keep only the cell numbers, one per line
  function telefones(texto) {
    const r = organizar(texto);
    r.linhas = r.linhas.filter((l) => /^(\(\d{2}\) )?\d{4,5}-\d{4}$/.test(l));
    r.texto = r.linhas.join("\n");
    return r;
  }
  const api = { organizar, analisarTelefone, valorCampo, telefones };
  if (typeof module !== "undefined") module.exports = api; else raiz.Organizar = api;
})(this);
