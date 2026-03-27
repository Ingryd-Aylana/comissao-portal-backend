import admin from "firebase-admin";
import { readFileSync } from "fs";
import { resolve } from "path";
import dotenv from "dotenv";

dotenv.config();

function initFirebase() {
  if (admin.apps.length > 0) {
    return admin.apps[0];
  }

  let serviceAccount;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch (error) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON inválido.");
    }
  } else if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    try {
      const filePath = resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
      serviceAccount = JSON.parse(readFileSync(filePath, "utf-8"));
    } catch (error) {
      throw new Error("Não foi possível ler FIREBASE_SERVICE_ACCOUNT_PATH.");
    }
  } else {
    throw new Error(
      "Firebase: defina FIREBASE_SERVICE_ACCOUNT_JSON ou FIREBASE_SERVICE_ACCOUNT_PATH."
    );
  }

  const app = admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });

  console.log("✅ Firebase Admin inicializado");
  return app;
}

const firebaseApp = initFirebase();

export const db = admin.firestore(firebaseApp);
export const authAdmin = admin.auth(firebaseApp);
export default admin;