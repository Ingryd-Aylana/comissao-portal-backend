import * as XLSX from "xlsx";

/**
 * Mapeamento das colunas da planilha para os campos internos do sistema.
 *
 * Suporta variações de nome (o front pode mudar cabeçalhos com acentos, etc.)
 * A chave é o campo interno; o valor é um array de possíveis nomes de coluna.
 */
const COLUMN_MAP = {
  produtor:            ["Produtor", "Nome Produtor", "PRODUTOR"],
  seguradora:          ["Seg.", "Seguradora", "SEG.", "SEGURADORA"],
  apolice:             ["Nº Apólice", "Apólice", "Apolice", "NR_APOLICE", "N° APOLICE"],
  endosso:             ["Endosso", "ENDOSSO"],
  nossoNumero:         ["Nosso Nº", "Nosso Numero", "NossoNumero", "NOSSO_NUMERO"],
  ramo:                ["Ramo", "RAMO"],
  segurado:            ["Segurado", "SEGURADO", "Favorecido", "FAVORECIDO"],
  tipo:                ["Tipo", "TIPO"],
  statusDoc:           ["Situação", "Status", "STATUS_DOC", "Situacao"],
  dtProposta:          ["Dt. Proposta", "Data Proposta", "DT_PROPOSTA"],
  dtPrev:              ["Dt. Prev.", "Data Prev", "DT_PREV"],
  inicioVig:           ["Início Vig.", "Inicio Vig", "INICIO_VIG", "Dt. Inicio"],
  fimVig:              ["Fim Vig.", "Fim Vig", "FIM_VIG", "Dt. Fim"],
  parc:                ["Parc.", "Parcela", "PARC"],
  baseRepasse:         ["Base Rep.", "Base Repasse", "BASE_REPASSE"],
  percentParticipacao: ["% Part.", "% Participacao", "PERC_PART"],
  percentRepasse:      ["% Rep.", "% Repasse", "PERC_REPASSE", "% Comissão"],
  prLiqParc:           ["Pr. Líq. Parc.", "Premio Liq Parc", "PR_LIQ_PARC", "Prêmio Líquido"],
  vlBase:              ["Vl. Base", "Valor Base", "VL_BASE", "Prêmio Bruto"],
  vlRepasse:           ["Vl. Repasse", "Com. Produtores", "VL_REPASSE", "Valor Comissão", "Comissão"],
  canceladoSegurado:   ["Cancelado", "CANCELADO"],
  obs:                 ["Obs.", "Observação", "Observacao", "OBS"],
};

/** Colunas obrigatórias para a planilha ser considerada válida */
const REQUIRED_FIELDS = ["segurado", "apolice", "prLiqParc", "vlRepasse"];

// ─────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────

function parseDate(value) {
  if (!value) return null;

  // Excel serializa datas como número (número de dias desde 1900)
  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) {
      return new Date(date.y, date.m - 1, date.d);
    }
  }

  // String no formato DD/MM/YYYY ou YYYY-MM-DD
  if (typeof value === "string") {
    const brMatch = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (brMatch) {
      return new Date(`${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`);
    }
    const isoDate = new Date(value);
    if (!isNaN(isoDate.getTime())) return isoDate;
  }

  if (value instanceof Date) return value;
  return null;
}

function parseNumber(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return value;

  // Remove R$, pontos de milhar e substitui vírgula decimal
  const cleaned = String(value)
    .replace(/R\$\s?/g, "")
    .replace(/\./g, "")
    .replace(",", ".")
    .trim();

  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    return ["sim", "s", "yes", "true", "1", "cancelado"].includes(
      value.toLowerCase()
    );
  }
  return false;
}

/**
 * Dado um objeto de linha (chaves = cabeçalhos da planilha),
 * retorna o valor para o campo interno, testando todas as variações.
 */
function getField(row, fieldName) {
  const candidates = COLUMN_MAP[fieldName] || [];
  for (const candidate of candidates) {
    if (row[candidate] !== undefined && row[candidate] !== null && row[candidate] !== "") {
      return row[candidate];
    }
  }
  return null;
}

// ─────────────────────────────────────────────────
// Exportações principais
// ─────────────────────────────────────────────────

/**
 * Lê o buffer do arquivo (XLSX ou CSV) e retorna array de objetos (linhas).
 */
export function parseSpreadsheetBuffer(buffer, originalName) {
  const ext = originalName?.split(".").pop()?.toLowerCase();

  const workbook = XLSX.read(buffer, {
    type:       "buffer",
    cellDates:  true,   // converte datas automaticamente
    cellNF:     false,
    cellText:   false,
  });

  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  const rows = XLSX.utils.sheet_to_json(worksheet, {
    defval:  "",
    raw:     true,
    blankrows: false,
  });

  return rows;
}

/**
 * Valida os cabeçalhos da planilha.
 * Retorna { valid: bool, missingFields: string[] }
 */
export function validateHeaders(rows) {
  if (!rows || rows.length === 0) {
    return { valid: false, missingFields: ["Planilha vazia ou sem dados"] };
  }

  const firstRow = rows[0];
  const availableColumns = Object.keys(firstRow);

    console.log("HEADERS DETECTADOS:", availableColumns);

  const missingFields = [];

  for (const required of REQUIRED_FIELDS) {
    const candidates = COLUMN_MAP[required] || [];
    const found = candidates.some((c) => availableColumns.includes(c));
    if (!found) {
      missingFields.push(`"${candidates[0]}" (ou variações: ${candidates.slice(1).join(", ")})`);
    }
  }

  return {
    valid: missingFields.length === 0,
    missingFields,
    totalRows: rows.length,
    detectedColumns: availableColumns,
  };
}

/**
 * Transforma as linhas brutas da planilha no formato do Firestore.
 * Retorna { segurados, errors }
 */
export function transformRows(rows, produtorUid, administradoraId, userImportou) {
  const segurados  = [];
  const errors     = [];

  rows.forEach((row, index) => {
    const rowNum = index + 2; // +2 porque linha 1 é cabeçalho

    // ── Campos obrigatórios ──
    const seguradoNome = getField(row, "segurado");
    const apolice      = getField(row, "apolice");
    const prLiqParc    = parseNumber(getField(row, "prLiqParc"));
    const vlRepasse    = parseNumber(getField(row, "vlRepasse"));

    if (!seguradoNome || !apolice) {
      errors.push({
        linha: rowNum,
        erro: `Segurado ou apólice não informados (segurado="${seguradoNome}", apólice="${apolice}")`,
      });
      return; // pula esta linha
    }

    // ── Datas ──
    const dtProposta = parseDate(getField(row, "dtProposta"));
    const dtPrev     = parseDate(getField(row, "dtPrev"));
    const inicioVig  = parseDate(getField(row, "inicioVig"));
    const fimVig     = parseDate(getField(row, "fimVig"));

    // ── Numerics ──
    const percentParticipacao = parseNumber(getField(row, "percentParticipacao")) || 100;
    const percentRepasse      = parseNumber(getField(row, "percentRepasse"))      || 0;
    const vlBase              = parseNumber(getField(row, "vlBase"))              || 0;

    segurados.push({
      // Identificação
      segurado:            String(seguradoNome).trim(),
      apolice:             String(apolice).trim(),
      endosso:             String(getField(row, "endosso") || "").trim(),
      nossoNumero:         String(getField(row, "nossoNumero") || "").trim(),

      // Produto
      seguradora:          String(getField(row, "seguradora")  || "").trim(),
      ramo:                String(getField(row, "ramo")        || "").trim(),
      tipo:                String(getField(row, "tipo")        || "N").trim(),

      // Status
      statusSegurado:      "A",
      statusDoc:           String(getField(row, "statusDoc")   || "Ativo").trim(),
      canceladoSegurado:   parseBoolean(getField(row, "canceladoSegurado")),

      // Datas (null se não informado — Firestore aceita null)
      dtProposta:          dtProposta || null,
      dtPrev:              dtPrev     || null,
      inicioVig:           inicioVig  || null,
      fimVig:              fimVig     || null,

      // Parcela
      parc:                String(getField(row, "parc") || "").trim(),

      // Financeiro
      baseRepasse:         String(getField(row, "baseRepasse") || "liquido").trim(),
      percentParticipacao,
      percentRepasse,
      prLiqParc,
      vlBase,
      vlRepasse,

      // Observação
      obsSegurado:         String(getField(row, "obs") || "").trim(),

      // Controle
      userImportou:        userImportou || administradoraId || "SISTEMA",
    });
  });

  return { segurados, errors };
}

/**
 * Agrupa segurados por produtor (campo "Produtor" da planilha)
 * e calcula os totais de cada grupo.
 *
 * Retorna Map<string, { segurados, totalPremio, totalComissao, nomeProdutor }>
 */
export function groupByProdutor(segurados, rawRows) {
  const groups = new Map();

  segurados.forEach((seg, idx) => {
    // Tenta pegar o nome do produtor da linha original
    const rawRow    = rawRows[idx] || {};
    const nomeProdutor = getField(rawRow, "produtor") || "Produtor";

    if (!groups.has(nomeProdutor)) {
      groups.set(nomeProdutor, {
        nomeProdutor,
        segurados:     [],
        totalPremio:   0,
        totalComissao: 0,
      });
    }

    const group = groups.get(nomeProdutor);
    group.segurados.push(seg);
    group.totalPremio   += seg.prLiqParc || 0;
    group.totalComissao += seg.vlRepasse || 0;
  });

  return groups;
}
