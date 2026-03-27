/**
 * fedcorp-api.js — helper para chamar o backend a partir do front-end React
 *
 * Coloque este arquivo em: src/services/fedcorpApi.js
 *
 * Uso no componente de upload:
 *
 *   import { previewPlanilha, importarSingle, importarLote } from "../services/fedcorpApi";
 */

import { auth } from "../config/firebase"; // caminho do seu firebase.js do front

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";

// ─── Helper base ─────────────────────────────────────────────────────────────

async function getAuthHeader() {
  const user = auth.currentUser;
  if (!user) throw new Error("Usuário não autenticado.");
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function handleResponse(res) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json.error || `Erro HTTP ${res.status}`;
    const err = Object.assign(new Error(msg), { details: json.details, status: res.status });
    throw err;
  }
  return json.data ?? json;
}

// ─── Upload / Importação ─────────────────────────────────────────────────────

/**
 * Pré-visualiza a planilha sem gravar.
 * @param {File}   arquivo
 * @param {number} limit  — quantas linhas retornar (default 10)
 */
export async function previewPlanilha(arquivo, limit = 10) {
  const headers = await getAuthHeader();
  const form    = new FormData();
  form.append("arquivo", arquivo);

  const res = await fetch(`${API_URL}/api/upload/preview?limit=${limit}`, {
    method:  "POST",
    headers,
    body:    form,
  });

  return handleResponse(res);
}

/**
 * Importa planilha para um único produtor.
 * @param {File}   arquivo
 * @param {string} produtorUid — UID do produtor
 * @param {string} obs         — observação (ex: "Comissão Março 2026")
 */
export async function importarSingle(arquivo, produtorUid, obs = "") {
  const headers = await getAuthHeader();
  const form    = new FormData();
  form.append("arquivo",     arquivo);
  form.append("produtorUid", produtorUid);
  if (obs) form.append("obs", obs);

  const res = await fetch(`${API_URL}/api/upload/single`, {
    method:  "POST",
    headers,
    body:    form,
  });

  return handleResponse(res);
}

/**
 * Importa planilha com coluna "Produtor" (lote).
 * @param {File}   arquivo
 * @param {string} obs
 */
export async function importarLote(arquivo, obs = "") {
  const headers = await getAuthHeader();
  const form    = new FormData();
  form.append("arquivo", arquivo);
  if (obs) form.append("obs", obs);

  const res = await fetch(`${API_URL}/api/upload/batch`, {
    method:  "POST",
    headers,
    body:    form,
  });

  return handleResponse(res);
}

// ─── Usuários ────────────────────────────────────────────────────────────────

/**
 * Busca lista de produtores para o autocomplete.
 * @param {string} termo — nome ou e-mail (mínimo 2 caracteres)
 */
export async function buscarProdutores(termo = "") {
  const headers = await getAuthHeader();
  const res = await fetch(
    `${API_URL}/api/usuarios/produtores?termo=${encodeURIComponent(termo)}`,
    { headers }
  );
  return handleResponse(res);
}

/**
 * Estatísticas do painel master.
 */
export async function getDashboardStats() {
  const headers = await getAuthHeader();
  const res     = await fetch(`${API_URL}/api/usuarios/stats/dashboard`, { headers });
  return handleResponse(res);
}

// ─── Comissões ───────────────────────────────────────────────────────────────

/**
 * Lista comissões (admin vê todas, produtor vê as suas).
 */
export async function getComissoes() {
  const headers = await getAuthHeader();
  const res     = await fetch(`${API_URL}/api/comissoes`, { headers });
  return handleResponse(res);
}

/**
 * Remove uma milhagem (admin only).
 */
export async function deletarComissao(milhagemId) {
  const headers = await getAuthHeader();
  const res     = await fetch(`${API_URL}/api/comissoes/${milhagemId}`, {
    method: "DELETE",
    headers,
  });
  return handleResponse(res);
}
