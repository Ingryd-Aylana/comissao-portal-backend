import { db } from "../config/firebase.js";
import { FieldValue } from "firebase-admin/firestore";
import {
  parseSpreadsheetBuffer,
  validateHeaders,
  transformRows,
  groupByProdutor,
} from "../utils/spreadsheetParser.js";

// ─────────────────────────────────────────────────
// Helpers internos
// ─────────────────────────────────────────────────

function toTimestamp(date) {
  if (!date) return null;
  if (date instanceof Date) return date; // Firestore Admin aceita Date direto
  return null;
}

/**
 * Gera o próximo número de milhagem sequencial no formato MILHAGEMXXX
 * buscando o maior número existente na coleção.
 */
async function getNextMilhagemNumber() {
  const snapshot = await db
    .collection("milhagemComissoes")
    .orderBy("numeroMilhagem", "desc")
    .limit(1)
    .get();

  if (snapshot.empty) return "MILHAGEM001";

  const last = snapshot.docs[0].data().numeroMilhagem || "MILHAGEM000";
  const match = last.match(/(\d+)$/);
  const num = match ? parseInt(match[1], 10) + 1 : 1;
  return `MILHAGEM${String(num).padStart(3, "0")}`;
}

// ─────────────────────────────────────────────────
// Pré-visualização (sem gravar)
// ─────────────────────────────────────────────────

/**
 * Lê a planilha e retorna uma prévia dos dados sem salvar no Firestore.
 * Retorna até `limit` linhas para exibição no front.
 */
export async function previewImport(buffer, originalName, { limit = 10 } = {}) {
  const rows       = parseSpreadsheetBuffer(buffer, originalName);
  const validation = validateHeaders(rows);

  if (!validation.valid) {
    throw Object.assign(
      new Error("Estrutura da planilha inválida."),
      { code: "INVALID_HEADERS", details: validation.missingFields }
    );
  }

  // Transforma sem produtorUid (só preview)
  const { segurados, errors } = transformRows(rows, null, null, null);

  return {
    totalRows:        rows.length,
    validRows:        segurados.length,
    errorRows:        errors.length,
    errors,
    detectedColumns:  validation.detectedColumns,
    preview:          segurados.slice(0, limit).map((s) => ({
      segurado:        s.segurado,
      apolice:         s.apolice,
      seguradora:      s.seguradora,
      ramo:            s.ramo,
      prLiqParc:       s.prLiqParc,
      vlRepasse:       s.vlRepasse,
      percentRepasse:  s.percentRepasse,
      inicioVig:       s.inicioVig?.toISOString?.() ?? null,
      fimVig:          s.fimVig?.toISOString?.()    ?? null,
      
    })),
  };
}

// ─────────────────────────────────────────────────
// Importação para um único produtor
// ─────────────────────────────────────────────────

/**
 * Importa a planilha associando todos os segurados a um único produtorUid.
 * Cria um documento em `milhagemComissoes` com a subcoleção `segurados`.
 *
 * @param {Buffer}  buffer
 * @param {string}  originalName
 * @param {object}  opts
 * @param {string}  opts.produtorUid      UID do produtor destino
 * @param {string}  opts.administradoraId ID da administradora
 * @param {string}  opts.obs              Observação (ex: "Comissão Março 2026")
 * @param {string}  opts.userImportou     UID do admin que importou
 *
 * @returns {{ milhagemId, numeroMilhagem, totalRows, savedRows, errorRows, errors }}
 */
export async function importForSingleProdutor(buffer, originalName, opts) {
  const { produtorUid, administradoraId, obs, userImportou } = opts;

  // 1. Parse
  const rows = parseSpreadsheetBuffer(buffer, originalName);

  // 2. Validação de estrutura
  const validation = validateHeaders(rows);
  if (!validation.valid) {
    throw Object.assign(
      new Error("Estrutura da planilha inválida."),
      { code: "INVALID_HEADERS", details: validation.missingFields }
    );
  }

  // 3. Verificar se produtor existe
  const produtorDoc = await db.collection("usuarios").doc(produtorUid).get();
  if (!produtorDoc.exists) {
    throw Object.assign(
      new Error(`Produtor não encontrado: ${produtorUid}`),
      { code: "PRODUTOR_NOT_FOUND" }
    );
  }

  // 4. Transformar linhas
  const { segurados, errors } = transformRows(rows, produtorUid, administradoraId, userImportou);

  if (segurados.length === 0) {
    throw Object.assign(
      new Error("Nenhum segurado válido encontrado na planilha."),
      { code: "NO_VALID_ROWS", details: errors }
    );
  }

  // 5. Calcular totais
  const premioLiquido    = segurados.reduce((sum, s) => sum + (s.prLiqParc  || 0), 0);
  const valorComissao    = segurados.reduce((sum, s) => sum + (s.vlRepasse  || 0), 0);
  const percentualMedio  = segurados.length > 0
    ? segurados.reduce((sum, s) => sum + (s.percentRepasse || 0), 0) / segurados.length
    : 0;

  // 6. Gerar número sequencial
  const numeroMilhagem = await getNextMilhagemNumber();
  const now = new Date();

  // 7. Gravar no Firestore usando batch (atomicidade)
  //    Firestore Admin suporta até 500 operações por batch.
  //    Dividimos em lotes se necessário.
  const milhagemRef = db.collection("milhagemComissoes").doc();

  const milhagemData = {
    produtorUid,
    administradoraId:     administradoraId || "",
    numeroMilhagem,
    percentualComissao:   parseFloat(percentualMedio.toFixed(4)),
    valorComissao:        parseFloat(valorComissao.toFixed(2)),
    premioLiquido:        parseFloat(premioLiquido.toFixed(2)),
    premioBruto:          parseFloat(premioLiquido.toFixed(2)), // pode ser ajustado
    descontoComissao:     0.0,
    quantidadeSegurados:  segurados.length,
    obs:                  obs || "",
    dataCriacao:          now,
    dataAtualizacao:      now,
    status:               "A",
    fonteImportacao:      "planilha",
    arquivoOriginal:      originalName || "",
    importadoPor:         userImportou || "",
  };

  // Divide em lotes de 499 (1 slot para o doc da milhagem)
  const BATCH_SIZE = 499;
  const batches    = [];

  for (let i = 0; i < segurados.length; i += BATCH_SIZE) {
    batches.push(segurados.slice(i, i + BATCH_SIZE));
  }

  // Primeiro batch: cria a milhagem + primeiros segurados
  const firstBatch = db.batch();
  firstBatch.set(milhagemRef, milhagemData);

  batches[0].forEach((seg) => {
    const segRef = milhagemRef.collection("segurados").doc();
    firstBatch.set(segRef, {
      ...seg,
      dtProposta: toTimestamp(seg.dtProposta),
      dtPrev:     toTimestamp(seg.dtPrev),
      inicioVig:  toTimestamp(seg.inicioVig),
      fimVig:     toTimestamp(seg.fimVig),
      dataCriacao:     now,
      dataAtualizacao: now,
    });
  });

  await firstBatch.commit();

  // Batches adicionais (se > 499 segurados)
  for (let b = 1; b < batches.length; b++) {
    const batch = db.batch();
    batches[b].forEach((seg) => {
      const segRef = milhagemRef.collection("segurados").doc();
      batch.set(segRef, {
        ...seg,
        dtProposta: toTimestamp(seg.dtProposta),
        dtPrev:     toTimestamp(seg.dtPrev),
        inicioVig:  toTimestamp(seg.inicioVig),
        fimVig:     toTimestamp(seg.fimVig),
        dataCriacao:     now,
        dataAtualizacao: now,
      });
    });
    await batch.commit();
  }

  return {
    milhagemId:    milhagemRef.id,
    numeroMilhagem,
    totalRows:     rows.length,
    savedRows:     segurados.length,
    errorRows:     errors.length,
    errors,
  };
}

// ─────────────────────────────────────────────────
// Importação em lote (um arquivo → vários produtores)
// ─────────────────────────────────────────────────

/**
 * Lê a planilha que contém coluna "Produtor" e distribui as linhas
 * automaticamente para cada produtor, criando uma milhagem por produtor.
 *
 * O sistema resolve os produtores pelo nome usando busca no Firestore.
 *
 * @returns {{ results: Array, totalRows, savedRows, skippedRows, errors }}
 */
export async function importBatch(buffer, originalName, opts) {
  const { administradoraId, obs, userImportou } = opts;

  // 1. Parse + validação
  const rows       = parseSpreadsheetBuffer(buffer, originalName);
  const validation = validateHeaders(rows);

  if (!validation.valid) {
    throw Object.assign(
      new Error("Estrutura da planilha inválida."),
      { code: "INVALID_HEADERS", details: validation.missingFields }
    );
  }

  // 2. Transformar linhas (sem produtorUid individual ainda)
  const { segurados, errors } = transformRows(rows, null, administradoraId, userImportou);

  // 3. Agrupar por nome do produtor (coluna "Produtor" da planilha)
  const groups = groupByProdutor(segurados, rows);

  // 4. Resolver nomes → UIDs no Firestore
  const produtoresSnapshot = await db
    .collection("usuarios")
    .where("tipoUsuario", "==", "produtor")
    .get();

  const produtoresMap = new Map(); // nome (lowercase) → { id, nome }
  produtoresSnapshot.docs.forEach((d) => {
    const nome = (d.data().nome || "").toLowerCase().trim();
    produtoresMap.set(nome, { id: d.id, ...d.data() });
  });

  const results     = [];
  const globalErrors = [...errors];
  let   savedRows   = 0;
  let   skippedRows = 0;

  // 5. Para cada grupo, criar uma milhagem
  for (const [nomeProdutor, group] of groups.entries()) {
    // Tenta resolver o UID pelo nome
    const produtorEntry = produtoresMap.get(nomeProdutor.toLowerCase().trim());

    if (!produtorEntry) {
      globalErrors.push({
        linha:   "—",
        erro:    `Produtor "${nomeProdutor}" não encontrado no banco. ${group.segurados.length} linha(s) ignorada(s).`,
        tipo:    "PRODUTOR_NOT_FOUND",
      });
      skippedRows += group.segurados.length;
      continue;
    }

    const produtorUid = produtorEntry.id;
    const numeroMilhagem = await getNextMilhagemNumber();
    const now = new Date();

    const milhagemRef  = db.collection("milhagemComissoes").doc();
    const milhagemData = {
      produtorUid,
      administradoraId:    administradoraId || "",
      numeroMilhagem,
      percentualComissao:  parseFloat(
        (group.totalComissao / (group.totalPremio || 1) * 100).toFixed(4)
      ),
      valorComissao:       parseFloat(group.totalComissao.toFixed(2)),
      premioLiquido:       parseFloat(group.totalPremio.toFixed(2)),
      premioBruto:         parseFloat(group.totalPremio.toFixed(2)),
      descontoComissao:    0.0,
      quantidadeSegurados: group.segurados.length,
      obs:                 obs || "",
      dataCriacao:         now,
      dataAtualizacao:     now,
      status:              "A",
      fonteImportacao:     "planilha_lote",
      arquivoOriginal:     originalName || "",
      importadoPor:        userImportou || "",
    };

    const batch = db.batch();
    batch.set(milhagemRef, milhagemData);

    group.segurados.forEach((seg) => {
      const segRef = milhagemRef.collection("segurados").doc();
      batch.set(segRef, {
        ...seg,
        produtorUid,
        dtProposta: toTimestamp(seg.dtProposta),
        dtPrev:     toTimestamp(seg.dtPrev),
        inicioVig:  toTimestamp(seg.inicioVig),
        fimVig:     toTimestamp(seg.fimVig),
        dataCriacao:     now,
        dataAtualizacao: now,
      });
    });

    await batch.commit();
    savedRows += group.segurados.length;

    results.push({
      produtorUid,
      produtorNome:  produtorEntry.nome,
      milhagemId:    milhagemRef.id,
      numeroMilhagem,
      segurados:     group.segurados.length,
      premioLiquido: group.totalPremio,
      valorComissao: group.totalComissao,
    });
  }

  return {
    results,
    totalRows:  rows.length,
    savedRows,
    skippedRows,
    errors:     globalErrors,
  };
}
