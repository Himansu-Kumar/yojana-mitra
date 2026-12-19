import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../app.js";
import { connectDB, disconnectDB } from "../../config/db.js";
import { config } from "../../config/env.js";
import { User } from "../users/user.model.js";
import { Scheme } from "../schemes/scheme.model.js";
import { VaultDocument } from "./documents.model.js";
import { signToken } from "../../middleware/auth.js";

let server;
let baseUrl;
let token;
let userId;

before(async () => {
  process.env.MONGO_URI = "";
  config.mongoUri = "";
  await connectDB();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}/api`;
      resolve();
    });
  });

  await User.deleteMany({});
  await Scheme.deleteMany({});
  await VaultDocument.deleteMany({});

  const user = await User.create({
    name: "Vault Tester",
    email: "vault@test.local",
    passwordHash: "hash",
    role: "citizen",
  });
  userId = user._id;
  token = signToken(user);

  await Scheme.create({
    slug: "test-farmer-scheme",
    name: "Test Farmer Scheme",
    description: "Support for farmers",
    documents: ["Aadhaar Card", "Income Certificate", "Land Record"],
    isActive: true,
    rulesStatus: "approved",
  });
});

after(async () => {
  await VaultDocument.deleteMany({});
  await Scheme.deleteMany({});
  await User.deleteMany({});
  await new Promise((resolve) => server.close(resolve));
  await disconnectDB();
});

test("POST /documents rejects idLast4 longer than 4 characters", async () => {
  const res = await fetch(`${baseUrl}/documents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      documentType: "aadhaar",
      label: "Aadhaar Card",
      idLast4: "123456789012",
    }),
  });
  assert.equal(res.status, 400);
});

test("Document Vault CRUD + per-scheme checklist matching", async () => {
  const createRes = await fetch(`${baseUrl}/documents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      documentType: "aadhaar",
      label: "Aadhaar Card",
      idLast4: "9012",
      nameOnDocument: "Vault Tester",
    }),
  });
  assert.equal(createRes.status, 201);
  const { document } = await createRes.json();
  assert.equal(document.idLast4, "9012");

  const listRes = await fetch(`${baseUrl}/documents`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.items.length, 1);

  const checkRes = await fetch(`${baseUrl}/documents/checklist/test-farmer-scheme`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(checkRes.status, 200);
  const checkData = await checkRes.json();
  const aadhaarItem = checkData.items.find((i) => i.name === "Aadhaar Card");
  const incomeItem = checkData.items.find((i) => i.name === "Income Certificate");
  assert.equal(aadhaarItem.present, true);
  assert.equal(aadhaarItem.matchedDocument.idLast4, "9012");
  assert.equal(incomeItem.present, false);

  const delRes = await fetch(`${baseUrl}/documents/${document._id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(delRes.status, 200);
  const postList = await VaultDocument.find({ userId }).lean();
  assert.equal(postList.length, 0);
});

