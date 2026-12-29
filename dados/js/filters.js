// Estado dos filtros + mapa de clusters (N clusters por produto, separados por vírgula).
// Filtros DINÂMICOS e MÚLTIPLA ESCOLHA: as opções de cada dropdown dependem dos demais filtros ativos.
import { listasParaFiltro, getEstado } from "./data.js";

const STORAGE_KEY = "consultaClusters.filtros.v1";
const TIPOS_CLUSTER = ["EMPORIO G", "EMPORIO M", "EMPORIO P", "MERCEARIA M", "MERCEARIA P"];
const OPCOES_STATUS = ["COM VENDA", "SEM VENDA"];
const OPCOES_ESTOQUE = ["COM ESTOQUE", "SEM ESTOQUE"];

const estado = {
  texto: "",
  categoria: [],
  grupo: [],
  subgrupo: [],
  status: [],
  estoque: [],
  cluster: [],
};

let onChange = () => {};
const multiSelects = new Map();

function normalizarArrayFiltro(v) {
  if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
  if (typeof v === "string") {
    const s = v.trim();
    if (!s || s === "TODOS" || s === "TODAS") return [];
    return [s];
  }
  return [];
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

/* ---------------- Componente MultiSelect ---------------- */

function criarMultiSelect({ key, containerId, btnId, placeholder, searchable = false }) {
  const root = document.getElementById(containerId);
  if (!root) return null;

  root.innerHTML = `
    <button id="${btnId}" type="button" class="ms__trigger" aria-haspopup="listbox" aria-expanded="false">
      <span class="ms__label">${escapeHtml(placeholder)}</span>
      <span class="ms__arrow" aria-hidden="true">▾</span>
    </button>
    <div class="ms__dropdown" hidden>
      ${searchable ? `<input type="search" class="ms__search" placeholder="Filtrar opções..." autocomplete="off" />` : ""}
      <div class="ms__actions">
        <span class="ms__count">0 selecionado(s)</span>
        <button type="button" class="ms__clear">Limpar</button>
      </div>
      <div class="ms__list" role="listbox" aria-multiselectable="true"></div>
    </div>
  `;

  const trigger = root.querySelector(".ms__trigger");
  const labelEl = root.querySelector(".ms__label");
  const dropdown = root.querySelector(".ms__dropdown");
  const searchInput = root.querySelector(".ms__search");
  const countEl = root.querySelector(".ms__count");
  const clearBtn = root.querySelector(".ms__clear");
  const listEl = root.querySelector(".ms__list");

  let opcoesAtuais = [];
  let filtroTexto = "";

  function atualizarLabel() {
    const sel = estado[key];
    if (sel.length === 0) {
      labelEl.textContent = placeholder;
      labelEl.classList.remove("ms__label--active");
    } else if (sel.length === 1) {
      labelEl.textContent = sel[0];
      labelEl.classList.add("ms__label--active");
    } else {
      labelEl.textContent = `${sel.length} selecionados`;
      labelEl.classList.add("ms__label--active");
    }
    countEl.textContent = `${sel.length} selecionado(s)`;
    clearBtn.style.visibility = sel.length > 0 ? "visible" : "hidden";
  }

  function renderLista() {
    const selSet = new Set(estado[key]);
    const q = filtroTexto.trim().toLowerCase();
    const visiveis = q ? opcoesAtuais.filter(o => o.toLowerCase().includes(q)) : opcoesAtuais;

    if (visiveis.length === 0) {
      listEl.innerHTML = `<div class="ms__empty">Nenhuma opção</div>`;
      return;
    }

    listEl.innerHTML = "";
    for (const op of visiveis) {
      const label = document.createElement("label");
      label.className = "ms__option";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.value = op;
      chk.checked = selSet.has(op);
      chk.addEventListener("change", () => {
        const atual = new Set(estado[key]);
        if (chk.checked) atual.add(op);
        else atual.delete(op);
        estado[key] = opcoesAtuais.filter(o => atual.has(o));
        atualizarLabel();
        sincronizarOpcoes();
        persistir();
        onChange();
      });
      const span = document.createElement("span");
      span.textContent = op;
      label.appendChild(chk);
      label.appendChild(span);
      listEl.appendChild(label);
    }
  }

  function abrir() {
    fecharTodosMultiSelects(key);
    dropdown.hidden = false;
    root.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");
    if (searchInput) {
      filtroTexto = "";
      searchInput.value = "";
      renderLista();
      setTimeout(() => searchInput.focus(), 10);
    }
  }

  function fechar() {
    dropdown.hidden = true;
    root.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (dropdown.hidden) abrir();
    else fechar();
  });

  dropdown.addEventListener("click", (e) => e.stopPropagation());

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      filtroTexto = searchInput.value;
      renderLista();
    });
  }

  clearBtn.addEventListener("click", () => {
    if (estado[key].length === 0) return;
    estado[key] = [];
    atualizarLabel();
    renderLista();
    sincronizarOpcoes();
    persistir();
    onChange();
  });

  const api = {
    setOptions(novasOpcoes) {
      const mudou = novasOpcoes.length !== opcoesAtuais.length ||
        novasOpcoes.some((v, i) => v !== opcoesAtuais[i]);
      opcoesAtuais = novasOpcoes.slice();
      atualizarLabel();
      if (mudou || dropdown.hidden) renderLista();
    },
    syncChecked() {
      atualizarLabel();
      renderLista();
    },
    fechar,
  };

  multiSelects.set(key, api);
  return api;
}

function fecharTodosMultiSelects(excetoKey = null) {
  for (const [k, ms] of multiSelects) {
    if (k !== excetoKey) ms.fechar();
  }
}

/* ---------------- Inicialização ---------------- */

export function inicializarFiltros(handler) {
  onChange = handler;

  try {
    const salvo = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (salvo && typeof salvo === "object") {
      estado.texto = typeof salvo.texto === "string" ? salvo.texto : "";
      estado.categoria = normalizarArrayFiltro(salvo.categoria);
      estado.grupo = normalizarArrayFiltro(salvo.grupo);
      estado.subgrupo = normalizarArrayFiltro(salvo.subgrupo);
      estado.status = normalizarArrayFiltro(salvo.status);
      estado.estoque = normalizarArrayFiltro(salvo.estoque);
      estado.cluster = normalizarArrayFiltro(salvo.cluster);
    }
  } catch (_) { /* ignore */ }

  criarMultiSelect({ key: "categoria", containerId: "fCategoria", btnId: "fCategoriaBtn", placeholder: "TODAS", searchable: true });
  criarMultiSelect({ key: "grupo", containerId: "fGrupo", btnId: "fGrupoBtn", placeholder: "TODOS", searchable: true });
  criarMultiSelect({ key: "subgrupo", containerId: "fSubgrupo", btnId: "fSubgrupoBtn", placeholder: "TODOS", searchable: true });
  criarMultiSelect({ key: "status", containerId: "fStatus", btnId: "fStatusBtn", placeholder: "TODOS" });
  criarMultiSelect({ key: "estoque", containerId: "fEstoque", btnId: "fEstoqueBtn", placeholder: "TODOS" });
  criarMultiSelect({ key: "cluster", containerId: "fCluster", btnId: "fClusterBtn", placeholder: "TODOS" });

  repopularTodos();
  sincronizarOpcoes();

  document.getElementById("fSearch").value = estado.texto;
  document.getElementById("fSearch").addEventListener("input", e => {
    estado.texto = e.target.value;
    sincronizarOpcoes(); persistir(); onChange();
  });

  document.getElementById("btnClear").addEventListener("click", limpar);

  document.addEventListener("click", () => fecharTodosMultiSelects());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") fecharTodosMultiSelects();
  });

  onChange();
}

/* ---------------- Filtros dinâmicos ---------------- */

function passaFiltros(p, exceto = null) {
  const q = estado.texto.trim().toLowerCase();
  if (exceto !== "texto" && q) {
    const hay = `${p.desc} ${p.descRed} ${p.seqProd}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (exceto !== "categoria" && estado.categoria.length > 0 && !estado.categoria.includes(p.categoria)) return false;
  if (exceto !== "grupo" && estado.grupo.length > 0 && !estado.grupo.includes(p.grupo)) return false;
  if (exceto !== "subgrupo" && estado.subgrupo.length > 0 && !estado.subgrupo.includes(p.subgrupo)) return false;
  if (exceto !== "status" && estado.status.length > 0 && !estado.status.includes(p.status)) return false;
  if (exceto !== "estoque" && estado.estoque.length > 0 && !estado.estoque.includes(p.statusEstoque)) return false;

  if (exceto !== "cluster" && estado.cluster.length > 0) {
    const arr = getClustersAtuais(p.seqProd);
    const temSem = estado.cluster.includes("SEM CLUSTER") && arr.length === 0;
    const temAlgum = arr.some(c => estado.cluster.includes(c));
    if (!temSem && !temAlgum) return false;
  }
  return true;
}

function produtosFiltrados(exceto) {
  const { produtos } = getEstado();
  return produtos.filter(p => passaFiltros(p, exceto));
}

function unicosOrdenados(valores) {
  const set = new Set();
  for (const v of valores) {
    const s = String(v || "").trim();
    if (s) set.add(s);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function sincronizarOpcoes() {
  const cats = unicosOrdenados(produtosFiltrados("categoria").map(p => p.categoria));
  estado.categoria = estado.categoria.filter(v => cats.includes(v));
  multiSelects.get("categoria")?.setOptions(cats);

  const grus = unicosOrdenados(produtosFiltrados("grupo").map(p => p.grupo));
  estado.grupo = estado.grupo.filter(v => grus.includes(v));
  multiSelects.get("grupo")?.setOptions(grus);

  const subs = unicosOrdenados(produtosFiltrados("subgrupo").map(p => p.subgrupo));
  estado.subgrupo = estado.subgrupo.filter(v => subs.includes(v));
  multiSelects.get("subgrupo")?.setOptions(subs);

  const statusDisponiveis = unicosOrdenados(
    produtosFiltrados("status").map(p => p.status).filter(s => OPCOES_STATUS.includes(s))
  );
  estado.status = estado.status.filter(v => statusDisponiveis.includes(v));
  multiSelects.get("status")?.setOptions(statusDisponiveis);

  const estoqueDisponiveis = OPCOES_ESTOQUE.filter(op =>
    produtosFiltrados("estoque").some(p => p.statusEstoque === op)
  );
  estado.estoque = estado.estoque.filter(v => estoqueDisponiveis.includes(v));
  multiSelects.get("estoque")?.setOptions(estoqueDisponiveis);

  const prodsSemClusterExceto = produtosFiltrados("cluster");
  const clustersPresentes = new Set();
  let temSemCluster = false;
  for (const p of prodsSemClusterExceto) {
    const arr = getClustersAtuais(p.seqProd);
    if (arr.length === 0) temSemCluster = true;
    for (const c of arr) if (TIPOS_CLUSTER.includes(c)) clustersPresentes.add(c);
  }
  const opcoesCluster = TIPOS_CLUSTER.filter(c => clustersPresentes.has(c));
  if (temSemCluster) opcoesCluster.push("SEM CLUSTER");
  estado.cluster = estado.cluster.filter(v => opcoesCluster.includes(v));
  multiSelects.get("cluster")?.setOptions(opcoesCluster);
}

function repopularTodos() {
  const { categorias, grupos, subgrupos } = listasParaFiltro();
  multiSelects.get("categoria")?.setOptions(categorias);
  multiSelects.get("grupo")?.setOptions(grupos);
  multiSelects.get("subgrupo")?.setOptions(subgrupos);
  multiSelects.get("status")?.setOptions(OPCOES_STATUS);
  multiSelects.get("estoque")?.setOptions(OPCOES_ESTOQUE);
  multiSelects.get("cluster")?.setOptions([...TIPOS_CLUSTER, "SEM CLUSTER"]);
}

function persistir() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(estado)); } catch (_) {}
}

export function getFiltros() {
  return {
    texto: estado.texto,
    categoria: [...estado.categoria],
    grupo: [...estado.grupo],
    subgrupo: [...estado.subgrupo],
    status: [...estado.status],
    estoque: [...estado.estoque],
    cluster: [...estado.cluster],
  };
}

export function limpar() {
  estado.texto = "";
  estado.categoria = [];
  estado.grupo = [];
  estado.subgrupo = [];
  estado.status = [];
  estado.estoque = [];
  estado.cluster = [];

  document.getElementById("fSearch").value = "";
  repopularTodos();
  for (const ms of multiSelects.values()) ms.syncChecked();

  persistir();
  onChange();
}

/* ---------------- Helpers para "Aplicar em massa" ---------------- */

export function temFiltroAtivo() {
  return (
    estado.texto.trim() !== "" ||
    estado.categoria.length > 0 ||
    estado.grupo.length > 0 ||
    estado.subgrupo.length > 0 ||
    estado.status.length > 0 ||
    estado.estoque.length > 0 ||
    estado.cluster.length > 0
  );
}

export function contarFiltrados() {
  return produtosFiltrados(null).length;
}

export function listarFiltrados() {
  return produtosFiltrados(null);
}

export function getTiposCluster() { return TIPOS_CLUSTER.slice(); }

/* ---------------- Mapa de clusters ---------------- */

const _clusterMap = new Map();

export function aplicarOverridesMap(mapa) {
  _clusterMap.clear();
  for (const [k, v] of mapa) {
    _clusterMap.set(String(k), _normalizarLista(v));
  }
  sincronizarOpcoes();
}

export function getClustersAtuais(seq) {
  return _clusterMap.get(String(seq)) || [];
}

export function setClustersAtuais(seq, clusters) {
  const arr = _normalizarLista(clusters);
  if (arr.length === 0) _clusterMap.delete(String(seq));
  else _clusterMap.set(String(seq), arr);
}

export function _normalizarLista(v) {
  let arr = [];
  if (Array.isArray(v)) arr = v.map(x => String(x).trim());
  else if (typeof v === "string") arr = v.split(",").map(x => String(x).trim());
  const vistos = new Set();
  const out = [];
  for (const x of arr) {
    if (x && !vistos.has(x)) { vistos.add(x); out.push(x); }
  }
  return out;
}

export function getClusterAtual(seq) {
  const arr = getClustersAtuais(seq);
  return arr.length ? arr[0] : "";
}

export function setClusterAtual(seq, cluster) {
  if (!cluster) setClustersAtuais(seq, []);
  else setClustersAtuais(seq, [cluster]);
}

/* ---------------- Filtro efetivo para a tabela ---------------- */

export function filtrar(produtos) {
  return produtos.filter(p => passaFiltros(p, null));
}
