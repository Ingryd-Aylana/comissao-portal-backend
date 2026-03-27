import express      from "express";
import cors         from "cors";
import dotenv       from "dotenv";

// Inicializa Firebase Admin antes de qualquer rota
import "./config/firebase.js";

import uploadRoutes   from "./routes/upload.js";
import comissoesRoutes from "./routes/comissoes.js";
import usuariosRoutes  from "./routes/usuarios.js";

dotenv.config();

const app  = express();
const PORT = process.env.PORT || 3001;

// ─── CORS ────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim());

app.use(
  cors({
    origin(origin, callback) {
      // Permite chamadas sem origin (Postman, curl, etc.) em dev
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      callback(new Error(`CORS bloqueado para origin: ${origin}`));
    },
    credentials: true,
  })
);

// ─── Body parsers ────────────────────────────────────────────────────────────
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

// ─── Health check ────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({ ok: true, env: process.env.NODE_ENV, ts: new Date().toISOString() });
});

// ─── Rotas da API ────────────────────────────────────────────────────────────
app.use("/api/upload",    uploadRoutes);
app.use("/api/comissoes", comissoesRoutes);
app.use("/api/usuarios",  usuariosRoutes);

// ─── 404 ─────────────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: "Rota não encontrada." });
});

// ─── Error handler global ────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error("❌ Erro não tratado:", err.message);

  // Erro de Multer (arquivo muito grande, formato inválido)
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: `Arquivo muito grande. Máximo permitido: ${
        Math.round((parseInt(process.env.MAX_FILE_SIZE || "10485760") / 1024 / 1024))
      }MB.`,
    });
  }

  if (err.message?.startsWith("Formato inválido")) {
    return res.status(415).json({ error: err.message });
  }

  res.status(500).json({ error: "Erro interno do servidor." });
});

// ─── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 FedCorp Backend rodando na porta ${PORT}`);
  console.log(`   Ambiente: ${process.env.NODE_ENV || "development"}`);
  console.log(`   CORS liberado para: ${allowedOrigins.join(", ")}`);
});
