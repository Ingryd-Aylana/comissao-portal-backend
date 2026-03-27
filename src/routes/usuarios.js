import { Router } from "express";
import { authenticate, requireAdmin } from "../middlewares/auth.js";
import { db, authAdmin } from "../config/firebase.js";
import { FieldValue } from "firebase-admin/firestore";

const router = Router();

// ─── GET /api/usuarios ───────────────────────────────────────────────────────
// Retorna todos os produtores (admin only)
router.get("/", authenticate, requireAdmin, async (req, res) => {
  try {
    const snap = await db.collection("usuarios").get();
    const usuarios = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
      dataCriacao:     d.data().dataCriacao?.toDate?.()     ?? null,
      dataAtualizacao: d.data().dataAtualizacao?.toDate?.() ?? null,
    }));
    return res.json({ ok: true, data: usuarios });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/usuarios/produtores ────────────────────────────────────────────
// Lista produtores para o select de upload (admin only)
router.get("/produtores", authenticate, requireAdmin, async (req, res) => {
  try {
    const { termo } = req.query;

    let query = db.collection("usuarios").where("tipoUsuario", "==", "produtor");

    const snap = await query.get();
    let produtores = snap.docs.map((d) => ({
      id:   d.id,
      nome: d.data().nome  || "",
      email:d.data().email || "",
      administradoraId: d.data().administradoraId || "",
    }));

    // Filtro por termo (client-side, Firestore não suporta LIKE)
    if (termo && termo.trim().length >= 2) {
      const t = termo.toLowerCase();
      produtores = produtores.filter(
        (p) =>
          p.nome.toLowerCase().includes(t) ||
          p.email.toLowerCase().includes(t)
      );
    }

    return res.json({ ok: true, data: produtores });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/usuarios/me ────────────────────────────────────────────────────
// Dados do usuário logado
router.get("/me", authenticate, async (req, res) => {
  try {
    return res.json({ ok: true, data: req.user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/usuarios/:uid ──────────────────────────────────────────────────
router.get("/:uid", authenticate, requireAdmin, async (req, res) => {
  try {
    const userDoc = await db.collection("usuarios").doc(req.params.uid).get();
    if (!userDoc.exists) return res.status(404).json({ error: "Usuário não encontrado." });
    return res.json({ ok: true, data: { id: userDoc.id, ...userDoc.data() } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── PATCH /api/usuarios/me ──────────────────────────────────────────────────
// Atualiza perfil do usuário logado
router.patch("/me", authenticate, async (req, res) => {
  try {
    const allowed  = ["nome", "celular", "telefone", "endereco"];
    const updates  = {};
    allowed.forEach((k) => { if (req.body[k] !== undefined) updates[k] = req.body[k]; });

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "Nenhum campo válido para atualizar." });
    }

    await db.collection("usuarios").doc(req.user.uid).update({
      ...updates,
      dataAtualizacao: new Date(),
    });

    return res.json({ ok: true, message: "Perfil atualizado." });
  } catch (err) {
    return res.status(500).json({ error: err.message });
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

    const usuarios  = usuariosSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const milhagens = milhagensSnap.docs.map((d) => d.data());

    // Mapa produtorUid → totalComissao
    const comissaoMap = {};
    milhagens.forEach((m) => {
      if (!comissaoMap[m.produtorUid]) comissaoMap[m.produtorUid] = 0;
      comissaoMap[m.produtorUid] += m.valorComissao || 0;
    });

    const ranking = usuarios
      .filter((u) => u.tipoUsuario === "produtor")
      .map((u) => ({
        id:             u.id,
        nome:           u.nome  || "—",
        email:          u.email || "—",
        totalMilhagem:  parseFloat((comissaoMap[u.id] || 0).toFixed(2)),
      }))
      .sort((a, b) => b.totalMilhagem - a.totalMilhagem);

    return res.json({
      ok:   true,
      data: {
        totalProdutores:  usuarios.filter((u) => u.tipoUsuario === "produtor").length,
        produtoresAtivos: usuarios.filter((u) => u.tipoUsuario === "produtor" && u.status === "A").length,
        totalMilhagem:    parseFloat(
          Object.values(comissaoMap).reduce((a, b) => a + b, 0).toFixed(2)
        ),
        rankingProdutores: ranking,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
