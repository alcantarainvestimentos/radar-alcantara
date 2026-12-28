// Dossiê de compliance de cada cliente: tudo o que a Didit verificou + dados da Receita + contrato.
// Guardado no Netlify Blobs (chaves "dos:<uid>:<arquivo>") para a Alcantara manter cópia própria (Lei 9.613/98, art. 10: 5 anos).
const BASE = "https://verification.didit.me/v3";

const limpa = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "arquivo";
const ext = (ct, url) => {
  const c = String(ct || "").toLowerCase();
  if (c.includes("pdf")) return ".pdf"; if (c.includes("png")) return ".png"; if (c.includes("jpeg") || c.includes("jpg")) return ".jpg";
  if (c.includes("webp")) return ".webp"; if (c.includes("mp4")) return ".mp4"; if (c.includes("json")) return ".json";
  const m = /\.(pdf|png|jpe?g|webp|mp4|heic)(\?|$)/i.exec(String(url || "")); return m ? "." + m[1].toLowerCase().replace("jpeg", "jpg") : ".bin";
};

const ROT = { document_verifications: "Documento da empresa", id_verifications: "Documento de identidade", liveness_checks: "Selfie", face_matches: "Comparacao facial", poa_verifications: "Comprovante de endereco", nfc_verifications: "NFC", document_ai_documents: "Documento", signatures: "Assinatura", key_people_checks: "Pessoa-chave" };
const rotulo = (cam) => { for (const p of cam) if (ROT[p]) return ROT[p]; return cam.filter((p) => !/^\d+$/.test(p)).slice(-1)[0] || "Arquivo"; };

// Varre a decisão da Didit atrás de links de arquivos (documentos da empresa, fotos dos documentos, selfies, comprovantes).
function achaArquivos(obj, caminho = [], out = []) {
  if (!obj || typeof obj !== "object") return out;
  if (Array.isArray(obj)) { obj.forEach((v, i) => achaArquivos(v, [...caminho, String(i)], out)); return out; }
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" && /^https?:\/\//.test(v) && /(file_url|_image|image_url|document_file|extra_files|signed_file|evidence_file|video_url|_video)$/i.test(k)) {
      const ctx = obj.document_subtype || obj.document_group || obj.full_name || obj.name || "";
      out.push({ url: v, nome: limpa([rotulo(caminho), ctx, /file_url|document_file/i.test(k) ? "" : k.replace(/_/g, " ")].filter(Boolean).join(" - ")) });
    } else if (Array.isArray(v) && /extra_files/i.test(k)) {
      v.forEach((x, i) => { if (typeof x === "string" && /^https?:\/\//.test(x)) out.push({ url: x, nome: limpa(`${caminho.slice(-2).join(" ")} - extra ${i + 1}`) }); else achaArquivos(x, [...caminho, k, String(i)], out); });
    } else if (v && typeof v === "object") achaArquivos(v, [...caminho, k], out);
  }
  return out;
}

// Sessões de KYC das pessoas-chave (sócios, diretores) ligadas ao KYB, para puxar o relatório de cada uma também.
function achaSessoesPessoas(dec) {
  const ids = new Set(), txt = JSON.stringify(dec.key_people_checks || []);
  for (const m of txt.matchAll(/"(?:session_id|kyc_session_id|verification_session_id)"\s*:\s*"([0-9a-f-]{36})"/gi)) if (m[1] !== dec.session_id) ids.add(m[1]);
  return [...ids];
}

/**
 * Avança a montagem do dossiê dentro de um limite de tempo (a função da Netlify tem ~10 s).
 * Chame de novo enquanto `faltam` > 0.
 */
export async function avancaDossie({ env, store, u, extras }) {
  const inicio = Date.now(), tempo = () => Date.now() - inicio < 7000;
  const key = env("DIDIT_API_KEY"), d = u.dossie || (u.dossie = { arquivos: [], fila: null, passo: "inicio" });
  const salvaArq = async (nome, dados, tipo) => {
    const n = d.arquivos.some((a) => a.nome === nome) ? nome.replace(/(\.\w+)$/, ` (${d.arquivos.length})$1`) : nome;
    const buf = typeof dados === "string" ? new TextEncoder().encode(dados) : new Uint8Array(dados);
    await store.set(`dos:${u.id}:${n}`, buf); d.arquivos.push({ nome: n, tipo, tamanho: buf.byteLength, em: new Date().toISOString() });
  };
  const H = { "x-api-key": key };

  if (d.passo === "inicio") {
    d.arquivos = []; d.erros = [];
    // Arquivos gerados por nós (sempre existem, com ou sem Didit).
    for (const [nome, txt] of Object.entries(extras || {})) await salvaArq(nome, txt, "texto");
    d.passo = u.didit?.sessao && key ? "decisao" : "pronto";
  }
  if (d.passo === "decisao" && tempo()) {
    const r = await fetch(`${BASE}/session/${u.didit.sessao}/decision/`, { headers: H, signal: AbortSignal.timeout(6000) });
    if (!r.ok) { d.erros.push(`Didit decisão ${r.status}`); d.passo = "pronto"; }
    else {
      const dec = await r.json();
      await salvaArq("Didit - decisao completa.json", JSON.stringify(dec, null, 2), "json");
      d.fila = [{ pdf: u.didit.sessao, nome: "Didit - relatorio da empresa.pdf" },
        ...achaSessoesPessoas(dec).map((id, i) => ({ pdf: id, nome: `Didit - relatorio pessoa ${i + 1}.pdf` })),
        ...achaArquivos(dec)];
      d.passo = "arquivos";
    }
  }
  while (d.passo === "arquivos" && d.fila?.length && tempo()) {
    const it = d.fila[0];
    try {
      if (it.pdf) {
        const r = await fetch(`${BASE}/session/${it.pdf}/generate-pdf/?language=pt-BR`, { headers: H, signal: AbortSignal.timeout(6500) });
        if (r.ok) await salvaArq(it.nome, await r.arrayBuffer(), "pdf"); else d.erros.push(`${it.nome}: ${r.status}`);
      } else {
        const r = await fetch(it.url, { signal: AbortSignal.timeout(6000) });
        if (r.ok) { const b = await r.arrayBuffer(); await salvaArq(it.nome + ext(r.headers.get("content-type"), it.url), b, "arquivo"); }
        else d.erros.push(`${it.nome}: ${r.status}`);
      }
    } catch (e) { d.erros.push(`${it.nome}: ${e.message}`); }
    d.fila.shift();
  }
  if (d.passo === "arquivos" && !d.fila?.length) d.passo = "pronto";
  if (d.passo === "pronto") { d.fila = null; d.concluidoEm = d.concluidoEm || new Date().toISOString(); }
  return { pronto: d.passo === "pronto", faltam: d.fila?.length || 0, arquivos: d.arquivos.length, erros: d.erros || [] };
}

export async function zipDossie(store, u) {
  const { zipSync } = await import("fflate");
  const files = {};
  for (const a of u.dossie?.arquivos || []) {
    const b = await store.get(`dos:${u.id}:${a.nome}`, { type: "arrayBuffer" });
    if (b) files[a.nome] = [new Uint8Array(b), { level: /\.(jpg|png|webp|pdf|mp4)$/i.test(a.nome) ? 0 : 6 }];
  }
  return zipSync(files);
}
