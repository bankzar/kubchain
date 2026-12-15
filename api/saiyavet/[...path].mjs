// ไสยเวทย์ (SAIYAVET) — Vercel Node serverless entry for every /api/saiyavet/* route.
//
// One createApp() instance is reused across warm invocations. Note: the in-memory Taba ledger
// lives only as long as the warm instance (set SAIYAVET_STATE_FILE for local persistence).
import { createApp } from '../../server/index.mjs';

let app;

export default async function handler(req, res) {
  app ??= createApp();
  return app(req, res);
}
