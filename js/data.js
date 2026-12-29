// Carrega BASE.xlsx (abas BASE, TABLE, VENDA, CLUSTER) e cruza tudo.
// A aba CLUSTER do BASE.xlsx é a FONTE DE VERDADE dos clusters já definidos.
// Formato esperado da aba CLUSTER (1ª linha = cabeçalho):
//   SEQ PROD | CLUSTER   (aceita também "STATUS" no lugar de "CLUSTER")
// Múltiplos clusters: separar por vírgula → "EMPORIO G,MERCEARIA P"

const CAMINHO = "dados/BASE.xlsx";

let estado = {
  produtos: [],
  porSeq: new Map(),
  clusterMap: new Map(),
};

function parseSheet(ws, XLSX) {
  return XLSX.utils.sheet_to_json(ws, { defval: "" });
}

function normalizarCabecalho(obj) {
  const out = {};
  for (const k of Object.keys(obj)) {
    out[String(k).trim().toUpperCase()] = obj[k];
  }
  return out;
}

function normalizarCluster(v) {
  if (v == null) return "";
  const arr = String(v).split(",").map(x => x.trim()).filter(Boolean);
  const vistos = new Set();
  const out = [];
  for (const x of arr) {
    if (!vistos.has(x)) { vistos.add(x); out.push(x); }
  }
  return out.join(",");
}

function parseNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  return Number(String(v ?? "0").trim().replace(",", ".")) || 0;
}

export async function carregarDados() {
  const res = await fetch(CAMINHO, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Não foi possível carregar ${CAMINHO} (HTTP ${res.status})`);
  const buf = await res.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });

  const nomeBase = wb.SheetNames.includes("BASE") ? "BASE" : wb.SheetNames[0];
  const nomeTable = wb.SheetNames.find(n => /^TABLE$/i.test(n.trim()));
  const nomeVenda = wb.SheetNames.find(n => /^VENDA$/i.test(n.trim()));
  const nomeCluster = wb.SheetNames.find(n => /^CLUSTER$/i.test(n.trim()));
  const nomeEstoqueLoja = wb.SheetNames.find(n => /^ESTOQUE\s*LOJA$/i.test(n.trim()));
  const nomeEstoqueCdbr = wb.SheetNames.find(n => /^ESTOQUE\s*CDBR$/i.test(n.trim()));

  const baseRows = parseSheet(wb.Sheets[nomeBase], XLSX).map(normalizarCabecalho);
  const tableRows = nomeTable ? parseSheet(wb.Sheets[nomeTable], XLSX).map(normalizarCabecalho) : [];
  const vendaRows = nomeVenda ? parseSheet(wb.Sheets[nomeVenda], XLSX).map(normalizarCabecalho) : [];
  const clusterRows = nomeCluster ? parseSheet(wb.Sheets[nomeCluster], XLSX).map(normalizarCabecalho) : [];
  const estoqueLojaRows = nomeEstoqueLoja ? parseSheet(wb.Sheets[nomeEstoqueLoja], XLSX).map(normalizarCabecalho) : [];
  const estoqueCdbrRows = nomeEstoqueCdbr ? parseSheet(wb.Sheets[nomeEstoqueCdbr], XLSX).map(normalizarCabecalho) : [];

  // Mapa de clusters vindo da aba CLUSTER
  const clusterMap = new Map();
  for (const r of clusterRows) {
    const seq = String(r["SEQ PROD"] ?? r["SEQ_PROD"] ?? r["SEQPROD"] ?? "").trim();
    if (!seq) continue;
    const clu = normalizarCluster(r["CLUSTER"] ?? r["STATUS"] ?? "");
    if (clu) clusterMap.set(seq, clu);
  }

  // Mapa loja → tipo (da TABLE)
  const tipoPorLoja = new Map();
  for (const r of tableRows) {
    const empresa = String(r["EMPRESA"] || r["LOJA"] || "").trim();
    const tipo = String(r["TIPO"] || "").trim();
    if (empresa) tipoPorLoja.set(empresa, tipo);
  }

  // Agrupar vendas por Codigo C5
  const vendasPorProduto = new Map();
  for (const v of vendaRows) {
    const cod = String(v["CODIGO C5"] ?? v["CODIGO_C5"] ?? v["COD"] ?? "").trim();
    if (!cod) continue;
    if (!vendasPorProduto.has(cod)) vendasPorProduto.set(cod, []);
    vendasPorProduto.get(cod).push({
      loja: String(v["LOJA"] || "").trim(),
      qtd: Number(v["QTD"] || 0),
      unid: String(v["UNID"] || "").trim(),
      precoMedio: Number(String(v["PR. MÉDIO"] || v["PR. MEDIO"] || "0").replace(",", ".")) || 0,
      total: Number(String(v["TOTAL R$"] || "0").replace(",", ".")) || 0,
      mes: String(v["MÊS"] || v["MES"] || "").trim(),
    });
  }

  // Agrupar estoque loja por Código Produto (apenas lojas com estoque > 0)
  const estoqueLojaPorProduto = new Map();
  for (const e of estoqueLojaRows) {
    const cod = String(e["CÓDIGO PRODUTO"] ?? e["CODIGO PRODUTO"] ?? e["SEQ PROD"] ?? "").trim();
    if (!cod) continue;
    const qtd = parseNum(e["QUANTIDADE EM ESTOQUE"] ?? e["QTD"]);
    if (qtd <= 0) continue;
    const loja = String(e["EMPRESA"] || e["LOJA"] || "").trim();
    if (!loja) continue;
    if (!estoqueLojaPorProduto.has(cod)) estoqueLojaPorProduto.set(cod, []);
    estoqueLojaPorProduto.get(cod).push({ loja, qtd });
  }

  // Agrupar estoque CDBR por Código Produto
  const estoqueCdbrPorProduto = new Map();
  for (const e of estoqueCdbrRows) {
    const cod = String(e["CÓDIGO PRODUTO"] ?? e["CODIGO PRODUTO"] ?? e["SEQ PROD"] ?? "").trim();
    if (!cod) continue;
    const qtd = parseNum(e["QUANTIDADE EM ESTOQUE"] ?? e["QTD"]);
    if (qtd <= 0) continue;
    estoqueCdbrPorProduto.set(cod, (estoqueCdbrPorProduto.get(cod) || 0) + qtd);
  }

  const produtos = [];
  const porSeq = new Map();
  for (const r of baseRows) {
    const seqProd = String(r["SEQ PROD"] ?? "").trim();
    if (!seqProd) continue;
    const vendas = vendasPorProduto.get(seqProd) || [];
    const estoqueLoja = estoqueLojaPorProduto.get(seqProd) || [];
    const estoqueCdbr = estoqueCdbrPorProduto.get(seqProd) || 0;
    const totalEstoqueLoja = estoqueLoja.reduce((acc, item) => acc + item.qtd, 0);
    const totalEstoque = totalEstoqueLoja + estoqueCdbr;
    const statusEstoque = totalEstoque > 0 ? "COM ESTOQUE" : "SEM ESTOQUE";
    const produto = {
      seqFml: String(r["SEQ FML"] ?? "").trim(),
      seqProd,
      desc: String(r["DESC"] ?? "").trim(),
      descRed: String(r["DESC RED"] ?? "").trim(),
      embalagem: String(r["EMBALAGEM"] ?? "").trim(),
      divisao: String(r["DIVISAO"] ?? "").trim(),
      categoria: String(r["CATEGORIA"] ?? "").trim(),
      grupo: String(r["GRUPO"] ?? "").trim(),
      subgrupo: String(r["SUBGRUPO"] ?? "").trim(),
      subgrupo1: String(r["SUBGRUPO 1"] ?? "").trim(),
      subgrupo2: String(r["SUBGRUPO 2"] ?? "").trim(),
      status: String(r["STATUS"] ?? "").trim().toUpperCase(),
      vendas,
      estoqueLoja,
      estoqueCdbr,
      totalEstoqueLoja,
      totalEstoque,
      statusEstoque,
      tipoPorLoja,
      cluster: clusterMap.get(seqProd) || "",
    };
    produtos.push(produto);
    porSeq.set(seqProd, produto);
  }

  estado = { produtos, porSeq, clusterMap };
  return estado;
}

export function getEstado() { return estado; }
export function getProduto(seq) { return estado.porSeq.get(String(seq)); }
export function getMapaClustersPlanilha() { return estado.clusterMap || new Map(); }

// Listas para popular dropdowns (deduplicadas e ordenadas)
export function listasParaFiltro() {
  const cats = new Set(), grus = new Set(), subs = new Set();
  for (const p of estado.produtos) {
    if (p.categoria) cats.add(p.categoria);
    if (p.grupo) grus.add(p.grupo);
    if (p.subgrupo) subs.add(p.subgrupo);
  }
  const ord = arr => [...arr].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return { categorias: ord(cats), grupos: ord(grus), subgrupos: ord(subs) };
}