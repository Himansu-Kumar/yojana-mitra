import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../app.js";
import { connectDB, disconnectDB } from "../../config/db.js";
import { config } from "../../config/env.js";
import { User } from "../users/user.model.js";
import { Scheme } from "../schemes/scheme.model.js";
import { Application } from "./applications.model.js";
import { signToken } from "../../middleware/auth.js";
import { mlClient } from "../../clients/mlClient.js";

let server;
let baseUrl;
let token;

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
  await Application.deleteMany({});

  const user = await User.create({
    name: "App Tracker",
    email: "tracker@test.local",
    passwordHash: "hash",
    role: "citizen",
  });
  token = signToken(user);

  const soon = new Date(Date.now() + 5 * 86400000);
  await Scheme.create({
    slug: "scholarship-test",
    name: "Test Scholarship",
    description: "Student scholarship",
    deadline: soon,
    isActive: true,
    rulesStatus: "approved",
  });
});

after(async () => {
  await Application.deleteMany({});
  await Scheme.deleteMany({});
  await User.deleteMany({});
  await new Promise((resolve) => server.close(resolve));
  await disconnectDB();
});

test("Applications CRUD, status transitions, and deadline reminders", async () => {
  const createRes = await fetch(`${baseUrl}/applications`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ schemeSlug: "scholarship-test", notes: "Gathering marksheet" }),
  });
  assert.equal(createRes.status, 201);
  const { application } = await createRes.json();
  assert.equal(application.status, "draft");

  const listRes = await fetch(`${baseUrl}/applications`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.items.length, 1);
  assert.equal(listData.reminders.length, 1);
  assert.equal(listData.reminders[0].schemeSlug, "scholarship-test");

  const patchRes = await fetch(`${baseUrl}/applications/${application._id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ status: "submitted", referenceNumber: "REF-123" }),
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.application.status, "submitted");
  assert.equal(patched.application.referenceNumber, "REF-123");
  assert.ok(patched.application.submittedAt);

  const delRes = await fetch(`${baseUrl}/applications/${application._id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(delRes.status, 200);
});

test("POST /scam/check works with ML client and fallback", async () => {
  const orig = mlClient.checkScam;
  mlClient.checkScam = async () => {
    throw new Error("ML down");
  };
  try {
    const res = await fetch(`${baseUrl}/scam/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Pay Rs 500 registration fee via UPI and send OTP at http://fake.xyz" }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.label, "scam");
    assert.ok(data.reasons.length >= 2);
  } finally {
    mlClient.checkScam = orig;
  }
});

