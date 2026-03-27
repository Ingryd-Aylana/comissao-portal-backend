import {
  previewImport,
  importForSingleProdutor,
  importBatch,
} from "../services/importService.js";

// ─── POST /api/upload/preview ────────────────────────────────────────────────
/**
 * Pré-visualiza a planilha sem gravar no Firestore.
 * Body (multipart/form-data): arquivo
 * Query: ?limit=10
 */
export async function preview(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Nenhum arquivo enviado." });
    }

    const limit  = parseInt(req.query.limit || "10");
    const result = await previewImport(req.file.buffer, req.file.originalname, { limit });

    return res.status(200).json({ ok: true, data: result });
  } catch (err) {
    console.error("[preview]", err.message);

    if (err.code === "INVALID_HEADERS") {
      return res.status(422).json({
        error:   "Colunas obrigatórias ausentes na planilha.",
        details: err.details,
      });
    }

    return res.status(500).json({ error: "Erro ao processar arquivo.", detail: err.message });
  }
}

// ─── POST /api/upload/single ─────────────────────────────────────────────────
/**
 * Importa planilha para um único produtor.
 * Body (multipart/form-data):
 *   arquivo     — arquivo da planilha
 *   produtorUid — UID do produtor no Firebase Auth / Firestore
 *   obs         — observação opcional (ex: "Comissão Março 2026")
 */
export async function importSingle(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Nenhum arquivo enviado." });
    }

    const { produtorUid, obs } = req.body;

    if (!produtorUid) {
      return res.status(400).json({ error: "produtorUid é obrigatório." });
    }

    const result = await importForSingleProdutor(
      req.file.buffer,
      req.file.originalname,
      {
        produtorUid,
        administradoraId: req.user.administradoraId || "",
        obs,
        userImportou:     req.user.uid,
      }
    );

    return res.status(201).json({
      ok:      true,
      message: `Importação concluída. ${result.savedRows} segurado(s) cadastrado(s).`,
      data:    result,
    });
  } catch (err) {
    console.error("[importSingle]", err.message);

    if (err.code === "INVALID_HEADERS") {
      return res.status(422).json({
        error:   "Colunas obrigatórias ausentes na planilha.",
        details: err.details,
      });
    }
    if (err.code === "PRODUTOR_NOT_FOUND") {
      return res.status(404).json({ error: err.message });
    }
    if (err.code === "NO_VALID_ROWS") {
      return res.status(422).json({ error: err.message, details: err.details });
    }

    return res.status(500).json({ error: "Erro ao importar planilha.", detail: err.message });
  }
}

// ─── POST /api/upload/batch ──────────────────────────────────────────────────
/**
 * Importa planilha com coluna "Produtor" — distribui automaticamente.
 * Body (multipart/form-data):
 *   arquivo — arquivo da planilha
 *   obs     — observação opcional
 */
export async function importBatchHandler(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Nenhum arquivo enviado." });
    }

    const { obs } = req.body;

    const result = await importBatch(
      req.file.buffer,
      req.file.originalname,
      {
        administradoraId: req.user.administradoraId || "",
        obs,
        userImportou:     req.user.uid,
      }
    );

    return res.status(201).json({
      ok:      true,
      message: `Importação em lote concluída. ${result.savedRows} segurado(s) de ${result.results.length} produtor(es).`,
      data:    result,
    });
  } catch (err) {
    console.error("[importBatch]", err.message);

    if (err.code === "INVALID_HEADERS") {
      return res.status(422).json({
        error:   "Colunas obrigatórias ausentes na planilha.",
        details: err.details,
      });
    }

    return res.status(500).json({ error: "Erro ao importar planilha em lote.", detail: err.message });
  }
}
