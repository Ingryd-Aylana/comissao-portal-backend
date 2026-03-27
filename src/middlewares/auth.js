import { authAdmin, db } from "../config/firebase.js";

/**
 * Verifica o Bearer token do Firebase Authentication.
 * Injeta req.user = { uid, email, tipoUsuario, nome, administradoraId }
 */
export async function authenticate(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de autenticação não informado." });
  }

  const token = header.split("Bearer ")[1];

  try {
    const decoded = await authAdmin.verifyIdToken(token);

    // Busca dados complementares do usuário no Firestore
    const userDoc = await db.collection("usuarios").doc(decoded.uid).get();

    if (!userDoc.exists) {
      return res.status(401).json({ error: "Usuário não encontrado no banco." });
    }

    req.user = {
      uid:             decoded.uid,
      email:           decoded.email,
      ...userDoc.data(),
    };

    next();
  } catch (err) {
    console.error("Erro na autenticação:", err.message);
    return res.status(401).json({ error: "Token inválido ou expirado." });
  }
}

/**
 * Verifica se o usuário autenticado é admin.
 * Deve ser usado APÓS o middleware `authenticate`.
 */
export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Não autenticado." });
  }

  if (req.user.tipoUsuario !== "admin") {
    return res.status(403).json({ error: "Acesso restrito a administradores." });
  }

  next();
}
