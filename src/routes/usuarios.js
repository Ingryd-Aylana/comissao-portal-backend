import { Router } from "express";
import { authenticate, requireAdmin } from "../middlewares/auth.js";
import { db, authAdmin } from "../config/firebase.js";
import { FieldValue } from "firebase-admin/firestore";

const router = Router();

function handleError(res, context, err) {
  console.error(`[${context}]`, err);

  return res.status(500).json({
    ok: false,
    error: err.message || "Erro interno do servidor.",
    ...(process.env.NODE_ENV !== "production" ? { stack: err.stack } : {}),
  });
}

// ─── GET /api/usuarios ───────────────────────────────────────────────────────
// Retorna todos os usuários (admin only)
router.get("/", authenticate, requireAdmin, async (req, res) => {
  try {
    const snap = await db.collection("usuarios").get();

    const usuarios = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
      dataCriacao: d.data().dataCriacao?.toDate?.() ?? null,
      dataAtualizacao: d.data().dataAtualizacao?.toDate?.() ?? null,
    }));

    return res.json({ ok: true, data: usuarios });
  } catch (err) {
    return handleError(res, "GET /api/usuarios", err);
  }
});

// ─── GET /api/usuarios/produtores ────────────────────────────────────────────
// Lista produtores para o select de upload (admin only)
router.get("/produtores", authenticate, requireAdmin, async (req, res) => {
  try {
    console.log("[GET /api/usuarios/produtores] Iniciando busca...");
    console.log("[GET /api/usuarios/produtores] req.query:", req.query);
    console.log("[GET /api/usuarios/produtores] req.user:", {
      uid: req.user?.uid,
      email: req.user?.email,
      tipoUsuario: req.user?.tipoUsuario,
      administradoraId: req.user?.administradoraId,
    });

    const termo = String(req.query.termo || "").trim().toLowerCase();
    const administradoraId = String(req.user?.administradoraId || "").trim();

    let query = db.collection("usuarios").where("tipoUsuario", "==", "produtor");

    const snap = await query.get();

    console.log("[GET /api/usuarios/produtores] Total de docs encontrados:", snap.size);

    let produtores = snap.docs.map((d) => {
      const data = d.data() || {};

      return {
        id: d.id,
        nome: String(data.nome || ""),
        email: String(data.email || ""),
        administradoraId: String(data.administradoraId || ""),
        tipoUsuario: String(data.tipoUsuario || ""),
        status: String(data.status || ""),
      };
    });

    // Se quiser restringir apenas aos produtores da mesma administradora do admin logado
    if (administradoraId) {
      produtores = produtores.filter(
        (p) => String(p.administradoraId || "") === administradoraId
      );
    }

    // Filtro por termo
    if (termo.length >= 2) {
      produtores = produtores.filter((p) => {
        const nome = String(p.nome || "").toLowerCase();
        const email = String(p.email || "").toLowerCase();

        return nome.includes(termo) || email.includes(termo);
      });
    }

    console.log("[GET /api/usuarios/produtores] Total após filtros:", produtores.length);

    return res.json({ ok: true, data: produtores });
  } catch (err) {
    return handleError(res, "GET /api/usuarios/produtores", err);
  }
});

// ─── GET /api/usuarios/me ────────────────────────────────────────────────────
// Dados do usuário logado
router.get("/me", authenticate, async (req, res) => {
  try {
    return res.json({ ok: true, data: req.user });
  } catch (err) {
    return handleError(res, "GET /api/usuarios/me", err);
  }
});

// ─── GET /api/usuarios/stats/dashboard ───────────────────────────────────────
// Estatísticas para o painel master
router.get("/stats/dashboard", authenticate, requireAdmin, async (req, res) => {
  try {
    const [usuariosSnap, milhagensSnap] = await Promise.all([
      db.collection("usuarios").get(),
      db.collection("milhagemComissoes").get(),
    ]);

    const usuarios = usuariosSnap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    }));

    const milhagens = milhagensSnap.docs.map((d) => d.data());

    const comissaoMap = {};

    milhagens.forEach((m) => {
      const produtorUid = m.produtorUid;
      const valorComissao = Number(m.valorComissao || 0);

      if (!produtorUid) return;

      if (!comissaoMap[produtorUid]) {
        comissaoMap[produtorUid] = 0;
      }

      comissaoMap[produtorUid] += valorComissao;
    });

    const ranking = usuarios
      .filter((u) => u.tipoUsuario === "produtor")
      .map((u) => ({
        id: u.id,
        nome: u.nome || "—",
        email: u.email || "—",
        totalMilhagem: parseFloat((comissaoMap[u.id] || 0).toFixed(2)),
      }))
      .sort((a, b) => b.totalMilhagem - a.totalMilhagem);

    return res.json({
      ok: true,
      data: {
        totalProdutores: usuarios.filter((u) => u.tipoUsuario === "produtor").length,
        produtoresAtivos: usuarios.filter(
          (u) => u.tipoUsuario === "produtor" && u.status === "A"
        ).length,
        totalMilhagem: parseFloat(
          Object.values(comissaoMap)
            .reduce((a, b) => a + b, 0)
            .toFixed(2)
        ),
        rankingProdutores: ranking,
      },
    });
  } catch (err) {
    return handleError(res, "GET /api/usuarios/stats/dashboard", err);
  }
});

// ─── GET /api/usuarios/:uid ──────────────────────────────────────────────────
router.get("/:uid", authenticate, requireAdmin, async (req, res) => {
  try {
    const { uid } = req.params;

    const userDoc = await db.collection("usuarios").doc(uid).get();

    if (!userDoc.exists) {
      return res.status(404).json({
        ok: false,
        error: "Usuário não encontrado.",
      });
    }

    return res.json({
      ok: true,
      data: {
        id: userDoc.id,
        ...userDoc.data(),
      },
    });
  } catch (err) {
    return handleError(res, "GET /api/usuarios/:uid", err);
  }
});

// ─── PATCH /api/usuarios/me ──────────────────────────────────────────────────
// Atualiza perfil do usuário logado
router.patch("/me", authenticate, async (req, res) => {
  try {
    const allowed = ["nome", "celular", "telefone", "endereco"];
    const updates = {};

    allowed.forEach((k) => {
      if (req.body[k] !== undefined) {
        updates[k] = req.body[k];
      }
    });

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        ok: false,
        error: "Nenhum campo válido para atualizar.",
      });
    }

    await db.collection("usuarios").doc(req.user.uid).update({
      ...updates,
      dataAtualizacao: new Date(),
    });

    return res.json({
      ok: true,
      message: "Perfil atualizado.",
    });
  } catch (err) {
    return handleError(res, "PATCH /api/usuarios/me", err);
  }
});

export default router;