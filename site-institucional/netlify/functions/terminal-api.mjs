// Alcantara Terminal — API (Netlify Function). Todas as rotas em /api/t/*. Lógica em terminal-lib/app.mjs.
import { getStore } from "@netlify/blobs";
import { app } from "../../terminal-lib/app.mjs";

export default async (req) => {
  try { return await app(req, getStore({ name: "terminal", consistency: "strong" })); }
  catch (e) { console.error(e); return new Response(JSON.stringify({ erro: "Falha interna. Tente de novo." }), { status: 500, headers: { "content-type": "application/json" } }); }
};
export const config = { path: "/api/t/*" };
