import { Router } from "express";
import { upload }  from "../config/multer.js";
import { authenticate, requireAdmin } from "../middlewares/auth.js";
import {
  preview,
  importSingle,
  importBatchHandler,
} from "../controllers/uploadController.js";

const router = Router();

// Todos os endpoints de upload exigem autenticação + perfil admin
router.use(authenticate, requireAdmin);

/**
 * POST /api/upload/preview
 * Pré-visualiza a planilha (sem gravar).
 * Form-data: arquivo (file)
 * Query:     limit (opcional, default 10)
 */
router.post("/preview", upload.single("arquivo"), preview);

/**
 * POST /api/upload/single
 * Importa planilha para um único produtor.
 * Form-data: arquivo (file), produtorUid (string), obs (string, opcional)
 */
router.post("/single", upload.single("arquivo"), importSingle);

/**
 * POST /api/upload/batch
 * Importa planilha com coluna "Produtor" e distribui automaticamente.
 * Form-data: arquivo (file), obs (string, opcional)
 */
router.post("/batch", upload.single("arquivo"), importBatchHandler);

export default router;
