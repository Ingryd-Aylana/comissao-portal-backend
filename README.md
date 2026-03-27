# FedCorp Portal — Backend

API REST em **Node.js + Express** para o Portal do Produtor FedCorp.  
Substituiu o `firestoreSeed.js` manual e o `upload.js` incompleto.

---

## Stack

| Tecnologia        | Uso                                      |
|-------------------|------------------------------------------|
| Node.js 18+       | Runtime                                  |
| Express 4         | Framework HTTP                           |
| Firebase Admin 12 | Firestore + Auth (server-side)           |
| Multer            | Receber arquivos multipart               |
| XLSX              | Ler `.xlsx`, `.xls` e `.csv`             |
| dotenv            | Variáveis de ambiente                    |

---

## Estrutura de arquivos

```
src/
├── server.js                  ← Entry point
├── config/
│   ├── firebase.js            ← Init Firebase Admin SDK
│   └── multer.js              ← Config upload (memória, 10MB, .xlsx/.csv)
├── middlewares/
│   └── auth.js                ← Verifica Bearer token + tipoUsuario
├── routes/
│   ├── upload.js              ← POST /api/upload/*
│   ├── comissoes.js           ← GET/DELETE /api/comissoes
│   └── usuarios.js            ← GET/PATCH /api/usuarios
├── controllers/
│   └── uploadController.js    ← Handlers de importação
├── services/
│   └── importService.js       ← Lógica de negócio da importação
└── utils/
    └── spreadsheetParser.js   ← Parse, validação e transformação do XLSX
```

---

## Configuração

### 1. Instalar dependências

```bash
cd fedcorp-backend
npm install
```

### 2. Criar o `.env`

```bash
cp .env.example .env
```

Edite o `.env`:

```env
# Caminho do arquivo JSON da service account do Firebase
FIREBASE_SERVICE_ACCOUNT_PATH=./src/config/serviceAccount.json

PORT=3001
NODE_ENV=development

# URL do seu front-end
ALLOWED_ORIGINS=http://localhost:5173

MAX_FILE_SIZE=10485760
```

### 3. Baixar a Service Account

1. Acesse **Firebase Console → Configurações do Projeto → Contas de Serviço**
2. Clique em **Gerar nova chave privada**
3. Salve o JSON em `src/config/serviceAccount.json`
4. ⚠️ **Nunca commite esse arquivo!** (já está no `.gitignore`)

### 4. Rodar

```bash
# Desenvolvimento (hot reload)
npm run dev

# Produção
npm start
```

---

## Endpoints

### Upload / Importação (admin only)

| Método | Rota                  | Descrição                                    |
|--------|-----------------------|----------------------------------------------|
| POST   | `/api/upload/preview` | Pré-visualiza planilha sem gravar            |
| POST   | `/api/upload/single`  | Importa para um único produtor               |
| POST   | `/api/upload/batch`   | Importa com coluna "Produtor" (vários)       |

**Form-data para `/single`:**
```
arquivo     = <file .xlsx/.csv>
produtorUid = "uid_do_produtor_no_firebase"
obs         = "Comissão Março 2026"   (opcional)
```

**Form-data para `/batch`:**
```
arquivo = <file .xlsx/.csv>    (deve ter coluna "Produtor")
obs     = "Comissão Março 2026"
```

---

### Comissões

| Método | Rota               | Quem acessa          |
|--------|--------------------|----------------------|
| GET    | `/api/comissoes`   | Admin (todas) / Produtor (suas) |
| GET    | `/api/comissoes/:id` | Admin / Produtor dono |
| DELETE | `/api/comissoes/:id` | Admin only           |

---

### Usuários

| Método | Rota                           | Descrição                    |
|--------|--------------------------------|------------------------------|
| GET    | `/api/usuarios`                | Lista todos (admin)          |
| GET    | `/api/usuarios/me`             | Dados do usuário logado      |
| PATCH  | `/api/usuarios/me`             | Atualiza perfil próprio      |
| GET    | `/api/usuarios/produtores`     | Autocomplete produtores      |
| GET    | `/api/usuarios/stats/dashboard`| KPIs do painel master        |
| GET    | `/api/usuarios/:uid`           | Busca por UID (admin)        |

---

## Autenticação

Todas as rotas exigem **Bearer Token** do Firebase:

```
Authorization: Bearer <idToken do Firebase Auth>
```

No front-end:
```js
const token = await auth.currentUser.getIdToken();
fetch("/api/upload/single", {
  headers: { Authorization: `Bearer ${token}` }
});
```

O helper `src/services/fedcorpApi.js` (incluído no zip) já faz isso automaticamente.

---

## Colunas da planilha

O parser aceita variações de nome. As obrigatórias são:

| Campo interno | Aceita como coluna                               |
|---------------|--------------------------------------------------|
| `segurado`    | "Segurado", "Favorecido"                         |
| `apolice`     | "Nº Apólice", "Apólice", "Apolice"               |
| `prLiqParc`   | "Pr. Líq. Parc.", "Prêmio Líquido"               |
| `vlRepasse`   | "Vl. Repasse", "Com. Produtores", "Valor Comissão"|

Demais colunas são opcionais — o parser tenta detectar pelo nome.

---

## Estrutura Firestore gerada

```
milhagemComissoes/
  {milhagemId}/
    produtorUid: "..."
    administradoraId: "BBZ"
    numeroMilhagem: "MILHAGEM083"
    premioLiquido: 9783.30
    valorComissao: 264.15
    percentualComissao: 2.70
    quantidadeSegurados: 1
    fonteImportacao: "planilha"
    arquivoOriginal: "comissoes_mar_2026.xlsx"
    importadoPor: "uid_do_admin"
    obs: "Comissão Março 2026"
    status: "A"
    dataCriacao: Timestamp
    dataAtualizacao: Timestamp

    segurados/
      {seguradoId}/
        segurado: "CONDOMINIO ESPACO SAO PAULO 2"
        apolice: "202621160010349"
        seguradora: "ALLIANZ"
        ramo: "COND"
        prLiqParc: 264.15
        vlRepasse: 264.15
        percentRepasse: 2.7
        inicioVig: Timestamp
        fimVig: Timestamp
        statusSegurado: "A"
        userImportou: "BBZ"
        ...
```

---

## Front-end — Variável de ambiente

No seu `.env` do projeto React:
```env
VITE_API_URL=http://localhost:3001
```

Em produção (ex: Railway):
```env
VITE_API_URL=https://fedcorp-backend.up.railway.app
```
