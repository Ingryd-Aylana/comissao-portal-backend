import multer from "multer";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

const MAX_SIZE = parseInt(process.env.MAX_FILE_SIZE || "10485760"); // 10MB default

// Armazena em memória para não precisar salvar em disco — o XLSX lê direto do buffer
const storage = multer.memoryStorage();

function fileFilter(_req, file, cb) {
  const allowedMimes = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
    "application/vnd.ms-excel",                                           // .xls
    "text/csv",                                                           // .csv
    "application/octet-stream",                                           // alguns browsers enviam assim
  ];

  const allowedExts = [".xlsx", ".xls", ".csv"];
  const ext = path.extname(file.originalname).toLowerCase();

  if (allowedMimes.includes(file.mimetype) || allowedExts.includes(ext)) {
    return cb(null, true);
  }

  cb(new Error(`Formato inválido. Envie um arquivo .xlsx, .xls ou .csv (recebido: ${file.originalname})`));
}

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_SIZE },
});
