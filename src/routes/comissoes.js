import { Router } from "express";
import { authenticate, requireAdmin } from "../middlewares/auth.js";
import { db } from "../config/firebase.js";

const router = Router();

// ─── GET /api/comissoes ──────────────────────────────────────────────────────
// Admin: retorna todas. Produtor: retorna apenas as suas.
router.get("/", authenticate, async (req, res) => {
  try {
    let snapshot;

    if (req.user.tipoUsuario === "admin") {
      snapshot = await db.collection("milhagemComissoes").get();
    } else {
      snapshot = await db
        .collection("milhagemComissoes")
        .where("produtorUid", "==", req.user.uid)
        .get();
    }

    const milhagens = await Promise.all(
      snapshot.docs.map(async (milhagemDoc) => {
        const data = milhagemDoc.data();

        // Busca segurados da subcoleção
        const seguradosSnap = await milhagemDoc.ref.collection("segurados").get();
        const segurados = seguradosSnap.docs.map((s) => ({
          id: s.id,
          ...s.data(),
          dtProposta: s.data().dtProposta?.toDate?.() ?? null,
          inicioVig:  s.data().inicioVig?.toDate?.()  ?? null,
          fimVig:     s.data().fimVig?.toDate?.()      ?? null,
          dtPrev:     s.data().dtPrev?.toDate?.()      ?? null,
        }));

        return {
          id:             milhagemDoc.id,
          ...data,
          dataCriacao:    data.dataCriacao?.toDate?.()    ?? null,
          dataAtualizacao:data.dataAtualizacao?.toDate?.() ?? null,
          segurados,
        };
      })
    );

    return res.json({ ok: true, data: milhagens });
  } catch (err) {
    console.error("[GET /comissoes]", err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/comissoes/:id ──────────────────────────────────────────────────
router.get("/:id", authenticate, async (req, res) => {
  try {
    const milhagemDoc = await db.collection("milhagemComissoes").doc(req.params.id).get();

    if (!milhagemDoc.exists) {
      return res.status(404).json({ error: "Milhagem não encontrada." });
    }

    const data = milhagemDoc.data();

    // Produtor só pode ver as próprias
    if (req.user.tipoUsuario !== "admin" && data.produtorUid !== req.user.uid) {
      return res.status(403).json({ error: "Acesso negado." });
    }

    const seguradosSnap = await milhagemDoc.ref.collection("segurados").get();
    const segurados     = seguradosSnap.docs.map((s) => ({ id: s.id, ...s.data() }));

    return res.json({
      ok:   true,
      data: {
        id: milhagemDoc.id,
        ...data,
        dataCriacao:     data.dataCriacao?.toDate?.()     ?? null,
        dataAtualizacao: data.dataAtualizacao?.toDate?.() ?? null,
        segurados,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── DELETE /api/comissoes/:id ───────────────────────────────────────────────
router.delete("/:id", authenticate, requireAdmin, async (req, res) => {
  try {
    const milhagemRef = db.collection("milhagemComissoes").doc(req.params.id);
    const milhagemDoc = await milhagemRef.get();

    if (!milhagemDoc.exists) {
      return res.status(404).json({ error: "Milhagem não encontrada." });
    }

    // Deleta segurados primeiro
    const batch         = db.batch();
    const seguradosSnap = await milhagemRef.collection("segurados").get();
    seguradosSnap.docs.forEach((s) => batch.delete(s.ref));
    batch.delete(milhagemRef);

    await batch.commit();
    return res.json({ ok: true, message: "Milhagem e segurados removidos." });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
