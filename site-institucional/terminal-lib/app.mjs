// Núcleo do Alcantara Terminal: rotas /api/t/*. Recebe o pedido e um "store" (Netlify Blobs).
import { hashSenha, confereSenha, criaSessao, leSessao, novoSegredo2FA, confereTOTP, novoId } from "./seguranca.mjs";
import { parceiro, PARCEIROS } from "./parceiros.mjs";
import { VERSAO as CONTRATO_V, texto as contratoTexto } from "./contrato.mjs";
import { createHash, createHmac, timingSafeEqual, randomInt } from "node:crypto";
import { smtpLigado, enviaCodigo } from "./email.mjs";
import { avancaDossie, zipDossie } from "./dossie.mjs";

const ATIVOS = ["USDT", "USDC", "BTC", "ETH", "SOL"];
const MIN_ORDEM = 100, MAX_ORDEM = 1_000_000, TRAVA_S = 15;
const LIM = { pixDia: 25_000_000, saqueDia: 5_000_000, saqueNoite: 1000 };
const CNPJS_OK = ["62070207000190", "56392149000118"];

const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...h } });
const erro = (msg, s = 400) => json({ erro: msg }, s);
const agora = () => new Date().toISOString();
const horaSP = () => (new Date().getUTCHours() + 21) % 24;
const diaSP = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const num = (v) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const r2 = (v) => Math.round(v * 100) / 100, r8 = (v) => Math.round(v * 1e8) / 1e8;
const limpaEmail = (e) => String(e || "").trim().toLowerCase().slice(0, 120);
let TEL_ON = false;
const publico = (u) => u && ({ id: u.id, email: u.email, telefone: u.telefone || u.telefoneInformado || "", telOk: u.papel === "operador" || u.telOk === true || !TEL_ON, empresa: u.empresa, cnpj: u.cnpj, papel: u.papel, kyc: u.kyc, nivel: u.nivel, spread: u.spread, tem2fa: !!u.totp, emailOk: u.emailOk !== false, liberado: u.papel === "operador" || !!u.liberado, liberadoEm: u.liberadoEm || null, tipo: u.tipo || "mesa", dossie: u.dossie ? { arquivos: (u.dossie.arquivos || []).map((a) => ({ nome: a.nome, tamanho: a.tamanho })), concluidoEm: u.dossie.concluidoEm || null, pendente: !!u.dossiePendente || u.dossie.passo !== "pronto", erros: u.dossie.erros || [] } : (u.dossiePendente ? { arquivos: [], pendente: true } : null), saldos: u.saldos, criado: u.criado, kyb: u.kyb || null, didit: u.didit || null, contrato: u.contrato ? { versao: u.contrato.versao, em: u.contrato.em, nome: u.contrato.nome, cargo: u.contrato.cargo, hash: u.contrato.hash } : null });


const tit = (t) => String(t || "").toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());
function montaEndereco(d) {
  const cep = String(d.cep || "").replace(/\D/g, ""), lg = [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ");
  if (!lg) return "";
  return [tit(lg) + (d.numero ? ", nº " + d.numero : ""), d.complemento ? tit(d.complemento) : "", d.bairro ? tit(d.bairro) : "", d.municipio ? tit(d.municipio) + "/" + d.uf : "", cep.length === 8 ? "CEP " + cep.replace(/^(\d{5})(\d{3})$/, "$1-$2") : ""].filter(Boolean).join(", ");
}
// Quem pode assinar pela empresa: administradores do quadro de sócios primeiro.
const representantes = (k) => ((k && k.dados && k.dados.socios) || []).map((s) => ({ nome: tit(s.nome), cargo: String(s.qualificacao || "Sócio").replace(/^\d+-/, "") }))
  .sort((a, b) => (/administrador|diretor|presidente/i.test(b.cargo) ? 1 : 0) - (/administrador|diretor|presidente/i.test(a.cargo) ? 1 : 0));

const brData = (iso) => iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
function textosDossie(u) {
  const k = u.kyb?.dados, out = {};
  out["Resumo do cadastro.txt"] = [
    "ALCANTARA INVESTIMENTOS — DOSSIÊ DE CADASTRO (KYC/KYB)", "",
    `Empresa: ${u.empresa || "—"}`, `CNPJ: ${u.cnpj || "—"}`, `E-mail: ${u.email}`, `Tipo de cliente: ${u.tipo === "avulso" ? "avulso (link de cadastro)" : "mesa / terminal"}`,
    `Conta criada em: ${brData(u.criado)}`, `E-mail confirmado: ${u.emailOk === false ? "não" : "sim"}${u.emailConfirmado ? " em " + brData(u.emailConfirmado) : ""}${u.emailConfirmadoPor ? " (manual por " + u.emailConfirmadoPor + ")" : ""}`,
    `Celular: ${u.telefone || u.telefoneInformado || "—"} · confirmado: ${u.telOk ? "sim" + (u.telConfirmado ? " em " + brData(u.telConfirmado) : "") + (u.telConfirmadoPor ? " (manual por " + u.telConfirmadoPor + ")" : "") : "não"}`,
    `Verificação da empresa (KYB): ${u.kyc}${u.didit ? ` · Didit: ${u.didit.status || "—"} · sessão ${u.didit.sessao || "—"}` : ""}`,
    `Contrato: ${u.contrato ? `assinado em ${brData(u.contrato.em)} por ${u.contrato.nome} (${u.contrato.cargo}) · IP ${u.contrato.ip || "—"} · SHA-256 ${u.contrato.hash}` : "não assinado"}`,
    `Conta liberada pela mesa: ${u.liberado ? "sim em " + brData(u.liberadoEm) + (u.liberadoPor ? " por " + u.liberadoPor : "") : "não"}`,
    "", `Dossiê gerado em ${brData(new Date().toISOString())}. Guardar por no mínimo 5 anos (Lei 9.613/98, art. 10).`].join("\n");
  if (k) out["Receita Federal - dados do CNPJ.txt"] = [
    "CONSULTA À RECEITA FEDERAL (dados públicos do CNPJ)", `Consultado em: ${brData(u.kyb.consultadoEm)}`, "",
    `Razão social: ${k.razao}`, `Nome fantasia: ${k.fantasia || "—"}`, `CNPJ: ${k.cnpj}`, `Situação: ${k.situacao}`, `Abertura: ${k.abertura || "—"}`,
    `Atividade principal (CNAE): ${k.cnae}`, `Porte: ${k.porte || "—"}`, `Capital social: R$ ${(+k.capital || 0).toLocaleString("pt-BR")}`,
    `Endereço: ${k.endereco || `${k.municipio}/${k.uf}`}`, "", "Quadro de sócios e administradores:", ...(k.socios || []).map((s) => `- ${s.nome} (${s.qualificacao})`),
    "", "Alertas da pré-análise:", ...((u.kyb.alertas || []).length ? u.kyb.alertas.map((a) => "- " + a) : ["- nenhum"])].join("\n");
  if (u.contrato) out["Contrato assinado.txt"] = `${u.contrato.texto}\n\n——— REGISTRO DA ASSINATURA ELETRÔNICA ———\nAssinado por: ${u.contrato.nome} (${u.contrato.cargo})\nEm: ${brData(u.contrato.em)}\nIP: ${u.contrato.ip || "—"}\nNavegador: ${u.contrato.navegador || "—"}\nVersão: ${u.contrato.versao}\nCódigo de integridade (SHA-256 do texto acima): ${u.contrato.hash}\nBase legal: MP 2.200-2/2001, art. 10, § 2º, e Lei 14.063/2020.`;
  return out;
}

// Celular no formato E.164 (+55DDDNÚMERO). Aceita "(11) 91234-5678", "11912345678", "+55 11 9...".
function normTel(t) {
  let d = String(t || "").replace(/\D/g, ""); if (!d) return "";
  if (String(t).trim().startsWith("+")) return d.length >= 10 && d.length <= 15 ? "+" + d : "";
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return /^55\d{10,11}$/.test(d) ? "+" + d : "";
}

async function consultaCNPJ(cnpj) {
  const c = String(cnpj || "").replace(/\D/g, "");
  if (c.length !== 14) throw new Error("CNPJ precisa ter 14 dígitos.");
  // Fontes públicas gratuitas, em cadeia (se uma estiver fora ou bloquear, tenta a próxima). Mesmo formato de resposta.
  const fontes = [`https://brasilapi.com.br/api/cnpj/v1/${c}`, `https://minhareceita.org/${c}`];
  let d = null, naoExiste = 0;
  for (const f of fontes) {
    try {
      const r = await fetch(f, { headers: { "user-agent": "AlcantaraTerminal/1.0 (+https://alcantarainvestimentos.com)", accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (r.status === 404) { naoExiste++; continue; }
      if (!r.ok) { console.log("cnpj fonte falhou", f, r.status); continue; }
      d = await r.json(); if (d && d.razao_social) break; d = null;
    } catch (e) { console.log("cnpj fonte erro", f, e.message); }
  }
  if (!d && naoExiste === fontes.length) throw new Error("CNPJ não encontrado na Receita.");
  if (!d) throw new Error("Consulta à Receita indisponível agora. Tente de novo.");
  const abertura = d.data_inicio_atividade || null, meses = abertura ? Math.floor((Date.now() - Date.parse(abertura)) / (30.44 * 864e5)) : null;
  const dados = { cnpj: c, razao: d.razao_social, fantasia: d.nome_fantasia || "", situacao: d.descricao_situacao_cadastral, abertura, cnae: `${d.cnae_fiscal} ${d.cnae_fiscal_descricao || ""}`.trim(),
    porte: d.porte || d.descricao_porte || "", capital: d.capital_social, uf: d.uf, municipio: d.municipio, endereco: montaEndereco(d), socios: (d.qsa || []).map((s) => ({ nome: s.nome_socio, qualificacao: s.qualificacao_socio })) };
  const alertas = [];
  if (String(dados.situacao).toUpperCase() !== "ATIVA") alertas.push(`Situação na Receita: ${dados.situacao}`);
  if (meses !== null && meses < 6) alertas.push(`Empresa aberta há ${meses} mês(es)`);
  if (!dados.socios.length) alertas.push("Quadro de sócios não informado na Receita");
  if (+dados.capital > 0 && +dados.capital < 10000) alertas.push(`Capital social baixo (R$ ${(+dados.capital).toLocaleString("pt-BR")})`);
  if (/^(6612|6619|6499|6463|9200)/.test(String(d.cnae_fiscal))) alertas.push("CNAE de atividade financeira/apostas: análise reforçada");
  return { dados, alertas, nota: alertas.length ? "revisar" : "ok", consultadoEm: new Date().toISOString() };
}

export async function app(req, store) {
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^\/api\/t/, "") || "/";
  const met = req.method;
  let corpo = {}, bruto = "";
  if (met !== "GET") { try { bruto = await req.text(); corpo = JSON.parse(bruto || "{}"); } catch {} }
  const env = (k) => (typeof Netlify !== "undefined" && Netlify.env?.get?.(k)) || process.env[k] || "";
  TEL_ON = !!env("DIDIT_API_KEY") && env("TELEFONE_DESLIGADO") !== "1";
  const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "";

  let m0;
  const get = (k) => store.get(k, { type: "json" });
  const set = (k, v) => store.setJSON(k, v);
  const cfg = async () => (await get("config")) || { spread: 0.8, parceiro: "simulado", foraHorario: 0.08 };
  const segredo = async () => { let s = await get("segredo"); if (!s) { s = { v: novoId(48) + novoId(48) }; await set("segredo", s); } return s.v; };
  const cookie = (v, max) => `alc_s=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${max}`;
  const usuario = async () => {
    const m = /(?:^|;\s*)alc_s=([^;]+)/.exec(req.headers.get("cookie") || "");
    const uid = m && leSessao(await segredo(), m[1]);
    return uid ? get("u:" + uid) : null;
  };
  const salva = (u) => set("u:" + u.id, u);
  // Gera e envia o código de confirmação de e-mail (guardado só o hash). Devolve null se enviou, ou a mensagem de erro.
  const mandaCodigo = async (u) => {
    // Só troca o código guardado se o e-mail realmente saiu (uma falha não invalida o código que já chegou).
    const cod = String(randomInt(0, 1e6)).padStart(6, "0"), hs = (u.emailCod?.envios || []).filter((t) => Date.now() - t < 3600e3);
    try { await enviaCodigo(env, u.email, cod); }
    catch (e) { console.log("smtp", e.message); u.emailCod = { ...(u.emailCod || {}), envios: [...hs, Date.now()] }; return "Não foi possível enviar o e-mail agora. Tente de novo em 1 minuto."; }
    u.emailCod = { hash: createHash("sha256").update(u.id + ":" + cod).digest("hex"), ate: Date.now() + 15 * 60e3, tent: 0, envios: [...hs, Date.now()] };
    return null;
  };
  const lanca = async (uid, l) => { const k = "ext:" + uid, x = (await get(k)) || []; x.unshift({ id: novoId(), t: agora(), ...l }); await set(k, x.slice(0, 2000)); };
  const uso = async (uid) => (await get(`uso:${uid}:${diaSP()}`)) || { pixIn: 0, saqueDia: 0, saqueNoite: 0, ordens: 0 };
  const somaUso = async (uid, campo, v) => { const u = await uso(uid); u[campo] = r2((u[campo] || 0) + v); await set(`uso:${uid}:${diaSP()}`, u); };
  const preco = async (ativo, lado, u) => {
    const c = await cfg(), p = parceiro(c.parceiro);
    const { preco: ref, fonte } = await p.referencia(ativo);
    const sp = Math.round(((u?.spread ?? c.spread) + (horaSP() >= 9 && horaSP() < 18 ? 0 : c.foraHorario)) * 1e4) / 1e4;
    return { ref, fonte, spread: sp, preco: lado === "compra" ? ref * (1 + sp / 100) : ref * (1 - sp / 100), parceiro: p.nome, real: p.real };
  };

  /* ---------- públicas ---------- */
  if (rota === "/saude") return json({ ok: true, parceiro: (await cfg()).parceiro, hora: agora() });

  if (rota === "/cotacao" && met === "GET") {
    const u = await usuario();
    const out = {};
    for (const a of ATIVOS) { const c = await preco(a, "compra", u), v = await preco(a, "venda", u); out[a] = { ref: c.ref, compra: c.preco, venda: v.preco, spread: c.spread, fonte: c.fonte }; }
    return json({ cotacoes: out, parceiro: (await cfg()).parceiro, hora: agora() });
  }

  if ((m0 = rota.match(/^\/cnpj\/(\d{14})$/)) && met === "GET") {
    try { const r = await consultaCNPJ(m0[1]); const x = r.dados; return json({ razao: x.razao, fantasia: x.fantasia, situacao: x.situacao, abertura: x.abertura, cnae: x.cnae, porte: x.porte, endereco: x.endereco, municipio: x.municipio, uf: x.uf, socios: representantes(r) }); }
    catch (e) { return erro(e.message, 404); }
  }
  if (rota === "/cadastro" && met === "POST") {
    const email = limpaEmail(corpo.email), senha = String(corpo.senha || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return erro("E-mail inválido.");
    if (senha.length < 10) return erro("A senha precisa de pelo menos 10 caracteres.");
    if (await get("e:" + email)) return erro("Já existe conta com esse e-mail.");
    const idx = (await get("usuarios")) || [];
    // A mesa (operador) só nasce com e-mail do domínio da empresa; qualquer outro cadastro é cliente em análise.
    const ehMesa = email.endsWith("@alcantarainvestimentos.com") && !(await get("tem-operador"));
    if (ehMesa) await set("tem-operador", { email, t: agora() });
    const u = { id: novoId(), email, senha: hashSenha(senha), empresa: String(corpo.empresa || "").slice(0, 120), cnpj: String(corpo.cnpj || "").replace(/\D/g, "").slice(0, 14),
      telefoneInformado: normTel(corpo.telefone) || "", papel: ehMesa ? "operador" : "cliente", tipo: !ehMesa && corpo.tipo === "avulso" ? "avulso" : "mesa", kyc: ehMesa ? "aprovado" : "pendente", nivel: ehMesa ? "V3" : "V0", spread: null, totp: null,
      saldos: { BRL: 0, USDT: 0, USDC: 0, BTC: 0, ETH: 0, SOL: 0 }, criado: agora(), emailOk: ehMesa || !smtpLigado(env) };
    if (u.cnpj) { try { u.kyb = await consultaCNPJ(u.cnpj); if (!u.empresa) u.empresa = u.kyb.dados.razao; } catch (e) { u.kyb = { erro: e.message }; } }
    let envio = null; if (!u.emailOk) envio = await mandaCodigo(u);
    await salva(u); await set("e:" + email, { id: u.id }); idx.push(u.id); await set("usuarios", idx);
    if (!u.emailOk) return json({ ok: true, usuario: publico(u), aviso: envio ? "Conta criada, mas não conseguimos enviar o código agora. Entre e peça um novo código." : `Conta criada. Enviamos um código de 6 dígitos para ${email}.` }, 201, { "set-cookie": cookie(criaSessao(await segredo(), u.id), 12 * 3600) });
    return json({ ok: true, usuario: publico(u), aviso: u.papel === "operador" ? "Conta da mesa Alcantara criada (operador)." : "Cadastro recebido. A mesa analisa o KYB antes de liberar operações." }, 201);
  }

  if (rota === "/login" && met === "POST") {
    const email = limpaEmail(corpo.email), chaveT = "tent:" + email, t = (await get(chaveT)) || { n: 0, ate: 0 };
    if (t.ate > Date.now()) return erro("Muitas tentativas. Tente de novo em 15 minutos.", 429);
    const ref = await get("e:" + email), u = ref && (await get("u:" + ref.id));
    if (!u || !confereSenha(corpo.senha, u.senha)) { t.n++; if (t.n >= 5) { t.ate = Date.now() + 15 * 60e3; t.n = 0; } await set(chaveT, t); return erro("E-mail ou senha incorretos.", 401); }
    if (u.totp && !confereTOTP(u.totp, corpo.codigo)) return json({ precisa2fa: true, erro: corpo.codigo ? "Código do autenticador inválido." : undefined }, corpo.codigo ? 401 : 200);
    await set(chaveT, { n: 0, ate: 0 });
    return json({ ok: true, usuario: publico(u) }, 200, { "set-cookie": cookie(criaSessao(await segredo(), u.id), 12 * 3600) });
  }
  if (rota === "/sair" && met === "POST") return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });

  if (rota === "/webhook/didit" && met === "POST") {
    const seg = env("DIDIT_WEBHOOK_SECRET"); if (!seg) return erro("Webhook da Didit não configurado.", 501);
    const ts = +req.headers.get("x-timestamp"); if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) return erro("Aviso fora do prazo.", 401);
    const calc = createHmac("sha256", seg).update(bruto).digest("hex");
    const okSig = [req.headers.get("x-signature"), req.headers.get("x-signature-previous")].some((h) => h && h.length === calc.length && timingSafeEqual(Buffer.from(h), Buffer.from(calc)));
    if (!okSig) return erro("Assinatura inválida.", 401);
    const uid = String(corpo.vendor_data || "").toUpperCase(), x = uid && (await get("u:" + uid));
    if (!x) return json({ ok: true, ignorado: true });
    x.didit = { ...(x.didit || {}), sessao: corpo.session_id || x.didit?.sessao, status: corpo.status, atualizado: agora() };
    if (corpo.status === "Approved" && x.kyc !== "bloqueado") { x.kyc = "aprovado"; x.nivel = x.nivel === "V0" ? "V2" : x.nivel; }
    else if (corpo.status === "Declined") x.kyc = "recusado";
    else if (corpo.status === "In Review" && x.kyc !== "aprovado") x.kyc = "pendente";
    if (["Approved", "Declined", "In Review"].includes(corpo.status)) x.dossiePendente = true;
    await set("u:" + x.id, x);
    return json({ ok: true });
  }
  if (rota.startsWith("/webhook/") && met === "POST") {
    // Avisos do parceiro (Pix pago, cripto enviada). Cada parceiro terá sua assinatura conferida aqui.
    const nome = rota.split("/")[2];
    if (!PARCEIROS[nome] || nome === "simulado") return erro("Parceiro desconhecido.", 404);
    return erro(`Webhook do parceiro ${nome} ainda não ligado.`, 501);
  }

  /* ---------- logadas ---------- */
  const u = await usuario();
  if (!u) return erro("Entre na sua conta.", 401);
  const exige2fa = () => u.totp && !confereTOTP(u.totp, corpo.codigo) ? erro("Informe o código do autenticador (2FA).", 403) : null;
  const liberado = () => u.tipo === "avulso" ? erro("Cadastro avulso: as operações são combinadas direto com a mesa Alcantara.", 403) : u.kyc !== "aprovado" ? erro("Seu cadastro ainda está em análise.", 403) : (u.papel !== "operador" && !u.contrato) ? erro("Falta assinar o contrato (Verificações → Contrato).", 403) : (u.papel !== "operador" && !u.liberado) ? erro("Contrato assinado. Aguardando a liberação da conta pela mesa.", 403) : null;

  // Enquanto o e-mail não for confirmado, só /eu, /sair e /email/* funcionam.
  if (u.emailOk === false && smtpLigado(env) && !["/eu", "/email/enviar", "/email/confirmar"].includes(rota)) return erro("Confirme seu e-mail com o código que enviamos antes de continuar.", 403);
  if (rota === "/email/enviar" && met === "POST") {
    if (u.emailOk !== false) return erro("Seu e-mail já está confirmado.");
    const ult = (u.emailCod?.envios || []).filter((t) => Date.now() - t < 3600e3);
    if (ult.length && Date.now() - ult[ult.length - 1] < 60e3) return erro("Aguarde 1 minuto para pedir outro código.", 429);
    if (ult.length >= 5) return erro("Muitos pedidos de código. Tente de novo em 1 hora.", 429);
    const falha = await mandaCodigo(u); await salva(u);
    return falha ? erro(falha, 502) : json({ ok: true, aviso: `Enviamos um novo código para ${u.email}.` });
  }
  if (rota === "/email/confirmar" && met === "POST") {
    if (u.emailOk !== false) return json({ ok: true, usuario: publico(u) });
    const c = u.emailCod; if (!c || !c.hash || c.ate < Date.now()) return erro("Código expirado. Peça um novo.");
    if (c.tent >= 5) return erro("Muitas tentativas erradas. Peça um novo código.", 429);
    const h = createHash("sha256").update(u.id + ":" + String(corpo.codigo || "").replace(/\D/g, "")).digest("hex");
    if (!timingSafeEqual(Buffer.from(h), Buffer.from(c.hash))) { c.tent++; await salva(u); return erro(`Código incorreto. ${5 - c.tent} tentativa(s) restante(s).`); }
    u.emailOk = true; u.emailConfirmado = agora(); delete u.emailCod; await salva(u);
    return json({ ok: true, usuario: publico(u) });
  }
  // Depois do e-mail, o celular (código por WhatsApp/SMS via Didit). Até confirmar, só /eu e /telefone/*.
  if (u.papel !== "operador" && u.telOk !== true && TEL_ON && !["/eu", "/telefone/enviar", "/telefone/confirmar", "/email/enviar", "/email/confirmar"].includes(rota)) return erro("Confirme seu celular com o código que enviamos antes de continuar.", 403);
  if (rota === "/telefone/enviar" && met === "POST") {
    if (u.telOk === true) return erro("Seu celular já está confirmado.");
    const num = normTel(corpo.telefone || u.telefoneInformado); if (!num) return erro("Celular inválido. Use DDD + número, ex.: (11) 91234-5678.");
    const hs = (u.telEnvios || []).filter((t) => Date.now() - t < 3600e3);
    if (hs.length && Date.now() - hs[hs.length - 1] < 60e3) return erro("Aguarde 1 minuto para pedir outro código.", 429);
    if (hs.length >= 5) return erro("Muitos pedidos de código. Tente de novo em 1 hora.", 429);
    const canal = corpo.canal === "sms" ? "sms" : "whatsapp";
    let r, j = {};
    try {
      r = await fetch("https://verification.didit.me/v3/phone/send/", { method: "POST", headers: { "x-api-key": env("DIDIT_API_KEY"), "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ phone_number: num, vendor_data: u.id, options: { code_size: 6, locale: "pt-BR", preferred_channel: canal, sms_sender_name: "Alcantara" }, signals: { ip: req.headers.get("x-nf-client-connection-ip") || "", user_agent: (req.headers.get("user-agent") || "").slice(0, 500), device_platform: "web" } }) });
      j = await r.json().catch(() => ({}));
    } catch (e) { return erro("Não foi possível enviar o código agora. Tente de novo em instantes.", 502); }
    u.telEnvios = [...hs, Date.now()];
    if (!r.ok || j.status === "Blocked") { console.log("tel send", r.status, JSON.stringify(j).slice(0, 300)); await salva(u); return erro(j.status === "Blocked" ? "Este número foi bloqueado por tentativas repetidas. Use outro celular ou fale com a mesa." : r.status === 400 ? "Não conseguimos enviar para esse número. Confira o DDD e o número." : "Não foi possível enviar o código agora. Tente de novo em instantes.", 502); }
    u.telPend = { numero: num, vid: j.verification_id || null, em: Date.now() }; await salva(u);
    return json({ ok: true, aviso: `Enviamos um código de 6 dígitos ${canal === "sms" ? "por SMS" : "pelo WhatsApp (ou SMS)"} para ${num.replace(/^\+55(\d{2})(\d+)(\d{4})$/, "($1) $2-$3")}. Vale 5 minutos.` });
  }
  if (rota === "/telefone/confirmar" && met === "POST") {
    if (u.telOk === true) return json({ ok: true, usuario: publico(u) });
    const p = u.telPend; if (!p) return erro("Peça o código primeiro.");
    let j = {};
    try {
      const r = await fetch("https://verification.didit.me/v3/phone/check/", { method: "POST", headers: { "x-api-key": env("DIDIT_API_KEY"), "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ phone_number: p.numero, code: String(corpo.codigo || "").replace(/\s/g, ""), verification_id: p.vid || undefined, disposable_number_action: "DECLINE", voip_number_action: "DECLINE" }) });
      j = await r.json().catch(() => ({}));
    } catch { return erro("Não foi possível conferir o código agora. Tente de novo.", 502); }
    if (j.status === "Approved") { u.telefone = p.numero; u.telOk = true; u.telConfirmado = agora(); u.telInfo = { tipo: j.phone?.carrier?.type || null, operadora: j.phone?.carrier?.name || null }; delete u.telPend; await salva(u); return json({ ok: true, usuario: publico(u) }); }
    if (j.status === "Failed") return erro(j.message ? j.message.replace("The verification code is incorrect. Attempts remaining:", "Código incorreto. Tentativas restantes:") : "Código incorreto.");
    if (j.status === "Declined") { delete u.telPend; await salva(u); return erro("Número recusado (virtual, descartável ou tentativas esgotadas). Use outro celular ou fale com a mesa."); }
    return erro("O código expirou. Peça um novo.");
  }
  if (rota === "/eu") return json({ usuario: publico(u), uso: await uso(u.id), limites: LIM, config: { spread: u.spread ?? (await cfg()).spread, parceiro: (await cfg()).parceiro } });

  if (rota === "/2fa/iniciar" && met === "POST") {
    if (u.totp) return erro("O 2FA já está ativo.");
    u.totpNovo = novoSegredo2FA(); await salva(u);
    return json({ segredo: u.totpNovo, uri: `otpauth://totp/Alcantara:${encodeURIComponent(u.email)}?secret=${u.totpNovo}&issuer=Alcantara` });
  }
  if (rota === "/2fa/ativar" && met === "POST") {
    if (!u.totpNovo || !confereTOTP(u.totpNovo, corpo.codigo)) return erro("Código inválido. Confira o horário do celular.");
    u.totp = u.totpNovo; delete u.totpNovo; await salva(u); return json({ ok: true });
  }

  if (rota === "/perfil" && met === "POST") {
    const emp = String(corpo.empresa || "").trim().slice(0, 120), cnpj = String(corpo.cnpj || "").replace(/\D/g, "").slice(0, 14);
    if (cnpj && cnpj.length !== 14) return erro("CNPJ precisa ter 14 dígitos.");
    const mudou = (u.empresa && emp !== u.empresa) || (u.cnpj && cnpj !== u.cnpj);
    if (cnpj && cnpj !== u.cnpj) { try { u.kyb = await consultaCNPJ(cnpj); } catch (e) { u.kyb = { erro: e.message }; } }
    u.empresa = emp; u.cnpj = cnpj; if (mudou && u.papel !== "operador" && u.kyc === "aprovado") u.kyc = "pendente";
    await salva(u); return json({ ok: true, usuario: publico(u) });
  }
  if (rota === "/kyb/iniciar" && met === "POST") {
    const key = env("DIDIT_API_KEY"), wf = env("DIDIT_WORKFLOW_KYB");
    if (!key || !wf) return erro("A verificação automática ainda não foi ligada. A mesa analisa seus documentos manualmente.", 501);
    if (u.kyc === "aprovado") return erro("Seu cadastro já está aprovado.");
    const r = await fetch("https://verification.didit.me/v3/session/", { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ workflow_id: wf, vendor_data: u.id, callback: "https://alcantarainvestimentos.com/terminal/#kyc", metadata: { cnpj: u.cnpj, empresa: u.empresa }, contact_details: { email: u.email, email_lang: "pt" } }), signal: AbortSignal.timeout(10000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.url) { console.log("didit", r.status, JSON.stringify(d).slice(0, 300)); return erro("Não foi possível abrir a verificação agora. Tente de novo.", 502); }
    u.didit = { sessao: d.session_id, status: d.status || "Not Started", iniciado: agora() }; await salva(u);
    return json({ url: d.url });
  }
  if (rota === "/contrato" && met === "GET") {
    if (!u.contrato && u.cnpj && !u.kyb?.dados?.endereco) { try { u.kyb = await consultaCNPJ(u.cnpj); await salva(u); } catch {} }
    const reps = representantes(u.kyb);
    const dados = { razao: u.empresa || "{razão social}", cnpj: u.cnpj || "{CNPJ}", endereco: u.kyb?.dados?.endereco || "", email: u.email, nome: u.contrato?.nome || "{nome de quem assina}", cargo: u.contrato?.cargo || "{cargo}" };
    return json({ versao: CONTRATO_V, representantes: reps, texto: u.contrato?.texto || contratoTexto(dados), assinado: u.contrato ? { em: u.contrato.em, nome: u.contrato.nome, cargo: u.contrato.cargo, ip: u.contrato.ip, hash: u.contrato.hash } : null });
  }
  if (rota === "/contrato/assinar" && met === "POST") {
    if (u.contrato) return erro("Contrato já assinado.");
    if (!u.empresa || !u.cnpj) return erro("Preencha razão social e CNPJ em Dados da conta antes de assinar.");
    if (u.kyc !== "aprovado") return erro("O contrato é liberado depois da verificação da empresa.");
    const nome = String(corpo.nome || "").trim().slice(0, 120), cargo = String(corpo.cargo || "").trim().slice(0, 60);
    if (nome.length < 5 || !cargo) return erro("Informe o nome completo e o cargo de quem assina.");
    if (corpo.aceite !== true) return erro("Marque que leu e aceita o contrato.");
    const bl = exige2fa(); if (bl) return bl;
    const txt = contratoTexto({ razao: u.empresa, cnpj: u.cnpj, endereco: u.kyb?.dados?.endereco || "", email: u.email, nome, cargo }), hash = createHash("sha256").update(txt).digest("hex");
    u.contrato = { versao: CONTRATO_V, texto: txt, hash, nome, cargo, em: agora(), ip, navegador: String(req.headers.get("user-agent") || "").slice(0, 200) };
    await salva(u);
    u.dossiePendente = true; await salva(u);
    const reg = (await get("contratos")) || []; reg.unshift({ uid: u.id, empresa: u.empresa, versao: CONTRATO_V, hash, em: u.contrato.em, ip }); await set("contratos", reg.slice(0, 5000));
    return json({ ok: true, assinado: { em: u.contrato.em, nome, cargo, ip, hash } });
  }
  if (rota === "/extrato") return json({ lancamentos: (await get("ext:" + u.id)) || [] });
  if (rota === "/ordens" && met === "GET") return json({ ordens: (await get("ords:" + u.id)) || [] });

  if (rota === "/ordens/previa" && met === "POST") {
    const bl = liberado(); if (bl) return bl;
    const ativo = String(corpo.ativo || "").toUpperCase(), lado = corpo.lado === "venda" ? "venda" : "compra", valor = num(corpo.valor);
    if (!ATIVOS.includes(ativo)) return erro("Ativo não aceito.");
    if (!(valor > 0)) return erro("Informe o valor.");
    const c = await preco(ativo, lado, u);
    const brl = lado === "compra" ? valor : valor * c.preco;
    if (brl < MIN_ORDEM) return erro(`Mínimo de R$ ${MIN_ORDEM},00 por ordem.`);
    if (brl > MAX_ORDEM) return erro("Acima do teto por operação. Fale com a mesa para cotação OTC.");
    const qtd = lado === "compra" ? valor / c.preco : valor;
    const p = { id: novoId(), uid: u.id, ativo, lado, preco: c.preco, ref: c.ref, spread: c.spread, qtd: r8(qtd), brl: r2(brl), expira: Date.now() + TRAVA_S * 1000, parceiro: c.parceiro };
    await set("prev:" + p.id, p);
    return json({ previa: p, travaSegundos: TRAVA_S });
  }
  let m;
  if ((m = rota.match(/^\/ordens\/([A-Z0-9]+)\/executar$/)) && met === "POST") {
    const bl = liberado(); if (bl) return bl;
    const p = await get("prev:" + m[1]);
    if (!p || p.uid !== u.id) return erro("Prévia não encontrada.", 404);
    if (Date.now() > p.expira) return erro("A cotação expirou. Trave de novo.", 409);
    if (p.lado === "compra" && u.saldos.BRL < p.brl) return erro("Saldo em reais insuficiente.");
    if (p.lado === "venda" && u.saldos[p.ativo] < p.qtd) return erro(`Saldo de ${p.ativo} insuficiente.`);
    const r = await parceiro(p.parceiro).executarOrdem({ ativo: p.ativo, lado: p.lado, qtd: p.qtd, preco: p.preco });
    if (p.lado === "compra") { u.saldos.BRL = r2(u.saldos.BRL - p.brl); u.saldos[p.ativo] = r8(u.saldos[p.ativo] + p.qtd); }
    else { u.saldos[p.ativo] = r8(u.saldos[p.ativo] - p.qtd); u.saldos.BRL = r2(u.saldos.BRL + p.brl); }
    await salva(u); await store.delete("prev:" + p.id);
    const o = { ...p, idParceiro: r.idParceiro, status: "concluida", t: agora() };
    const k = "ords:" + u.id, l = (await get(k)) || []; l.unshift(o); await set(k, l.slice(0, 1000));
    const todas = (await get("ords:all")) || []; todas.unshift({ id: o.id, uid: u.id, empresa: u.empresa, ativo: o.ativo, lado: o.lado, brl: o.brl, spread: o.spread, t: o.t }); await set("ords:all", todas.slice(0, 5000));
    await somaUso(u.id, "ordens", p.brl);
    await lanca(u.id, { desc: `${p.lado === "compra" ? "Compra" : "Venda"} de ${p.ativo}`, ativo: "BRL", valor: p.lado === "compra" ? -p.brl : p.brl, saldo: u.saldos.BRL, ref: o.id });
    await lanca(u.id, { desc: `${p.lado === "compra" ? "Crédito" : "Débito"} de ${p.ativo}`, ativo: p.ativo, valor: p.lado === "compra" ? p.qtd : -p.qtd, saldo: u.saldos[p.ativo], ref: o.id });
    return json({ ok: true, ordem: o, saldos: u.saldos });
  }

  if (rota === "/pix/cobranca" && met === "POST") {
    const valor = num(corpo.valor);
    if (!(valor >= 5)) return erro("Mínimo de R$ 5,00.");
    const us = await uso(u.id); if (us.pixIn + valor > LIM.pixDia) return erro("Acima do limite diário de recebimento.");
    const id = novoId(), r = await parceiro((await cfg()).parceiro).criarCobrancaPix({ valor, id, usuario: u.id });
    const c = { id, uid: u.id, empresa: u.empresa, valor: r2(valor), ident: String(corpo.ident || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25), status: "aguardando", t: agora(), ...r };
    await set("cob:" + id, c);
    const ab = (await get("cob:abertas")) || []; ab.unshift(id); await set("cob:abertas", ab.slice(0, 500));
    return json({ cobranca: c });
  }

  if (rota === "/pix/envio" && met === "POST") {
    const bl = liberado() || exige2fa(); if (bl) return bl;
    const valor = num(corpo.valor), chave = String(corpo.chave || "").trim().slice(0, 140);
    if (chave.length < 5) return erro("Informe a chave Pix.");
    if (!(valor > 0) || valor > u.saldos.BRL) return erro("Valor inválido ou acima do saldo.");
    const noite = horaSP() >= 20 || horaSP() < 6, us = await uso(u.id), campo = noite ? "saqueNoite" : "saqueDia", lim = noite ? LIM.saqueNoite : LIM.saqueDia;
    if (us[campo] + valor > lim) return erro(`Acima do limite ${noite ? "noturno (20h às 6h)" : "diurno"} de saque.`);
    const id = novoId(), r = await parceiro((await cfg()).parceiro).enviarPix({ chave, valor, id });
    u.saldos.BRL = r2(u.saldos.BRL - valor); await salva(u); await somaUso(u.id, campo, valor);
    await lanca(u.id, { desc: "Pix enviado · " + chave, ativo: "BRL", valor: -valor, saldo: u.saldos.BRL, ref: id });
    return json({ ok: true, envio: { id, chave, valor, ...r }, saldos: u.saldos });
  }

  /* ---- carteiras de saque (whitelist): nasce em análise, a mesa aprova, e só libera 12 h depois do cadastro ---- */
  const CARENCIA = 12 * 3600e3;
  const estadoCarteira = (c) => c.status === "aprovada" && Date.now() < Date.parse(c.analisadaEm || c.criada) + CARENCIA ? "carencia" : c.status;
  const vista = (c) => ({ ...c, estado: estadoCarteira(c), liberaEm: c.analisadaEm ? new Date(Date.parse(c.analisadaEm) + CARENCIA).toISOString() : null });
  if (rota === "/carteiras" && met === "GET") return json({ carteiras: ((await get("cart:" + u.id)) || []).map(vista) });
  if (rota === "/carteiras" && met === "POST") {
    const bl = exige2fa(); if (bl) return bl;
    const ativo = String(corpo.ativo || "").toUpperCase(), rede = String(corpo.rede || "").slice(0, 40), end = String(corpo.endereco || "").trim().slice(0, 120), nome = String(corpo.nome || "").slice(0, 60);
    if (!ATIVOS.includes(ativo)) return erro("Ativo não aceito.");
    if (!/^[A-Za-z0-9:]{20,120}$/.test(end)) return erro("Endereço inválido.");
    const l = (await get("cart:" + u.id)) || [];
    if (l.some((c) => c.endereco === end && c.ativo === ativo && c.status !== "recusada")) return erro("Esse endereço já está cadastrado.");
    const c = { id: novoId(), ativo, rede, endereco: end, nome: nome || "Sem nome", status: "analise", criada: agora() };
    l.unshift(c); await set("cart:" + u.id, l);
    const fila = (await get("cart:fila")) || []; fila.unshift({ uid: u.id, id: c.id }); await set("cart:fila", fila.slice(0, 1000));
    return json({ carteira: vista(c), aviso: "Endereço em análise. Depois que a mesa aprovar, ele libera para saque em 12 h." }, 201);
  }
  if ((m = rota.match(/^\/carteiras\/([A-Z0-9]+)\/remover$/)) && met === "POST") {
    const bl = exige2fa(); if (bl) return bl;
    const l = (await get("cart:" + u.id)) || [], i = l.findIndex((c) => c.id === m[1]);
    if (i < 0) return erro("Endereço não encontrado.", 404);
    l.splice(i, 1); await set("cart:" + u.id, l); return json({ ok: true });
  }
  if (rota === "/cripto/saque" && met === "POST") {
    const bl = liberado() || exige2fa(); if (bl) return bl;
    const l = (await get("cart:" + u.id)) || [], c = l.find((x) => x.id === corpo.carteira);
    if (!c || estadoCarteira(c) !== "aprovada") return erro("Saque só para endereço aprovado pela mesa e depois das 12 h de carência.");
    const qtd = num(corpo.qtd);
    if (!(qtd > 0) || qtd > (u.saldos[c.ativo] || 0)) return erro(`Quantidade inválida ou acima do saldo de ${c.ativo}.`);
    u.saldos[c.ativo] = r8(u.saldos[c.ativo] - qtd); await salva(u);
    const id = novoId(), r = await parceiro((await cfg()).parceiro).enviarCripto({ ativo: c.ativo, rede: c.rede, endereco: c.endereco, qtd, id });
    const sq = { id, uid: u.id, empresa: u.empresa || u.email, ativo: c.ativo, rede: c.rede, endereco: c.endereco, qtd: r8(qtd), status: "enviado", hash: r.hash, t: agora() };
    await set("saq:" + sq.id, sq); const f = (await get("saq:fila")) || []; f.unshift(sq.id); await set("saq:fila", f.slice(0, 1000));
    await lanca(u.id, { desc: `Saque de ${c.ativo} · ${c.nome}`, ativo: c.ativo, valor: -qtd, saldo: u.saldos[c.ativo], ref: sq.id });
    return json({ saque: sq, aviso: "Saque enviado para o endereço liberado." });
  }

  if (rota === "/comprovantes" && met === "POST") {
    const valor = num(corpo.valor), digitado = num(corpo.digitado), cnpj = String(corpo.cnpj || "").replace(/\D/g, ""), e2e = String(corpo.e2e || "").trim().toUpperCase().slice(0, 40);
    if (!(valor > 0)) return erro("Informe o valor do comprovante.");
    const k = "comp:" + u.id, l = (await get(k)) || [];
    let st = "ok", motivo = "";
    if (!CNPJS_OK.includes(cnpj)) { st = "erro"; motivo = "Destinatário não autorizado"; }
    else if (digitado > 0 && Math.abs(valor - digitado) > 0.009) { st = "erro"; motivo = "Valor diferente do digitado"; }
    else if (e2e && (await get("e2e:" + e2e))) { st = "erro"; motivo = "ID repetido (duplicidade)"; }
    if (st === "ok" && e2e) await set("e2e:" + e2e, { uid: u.id, t: agora() });
    const c = { id: novoId(), t: agora(), valor: r2(valor), digitado: digitado > 0 ? r2(digitado) : null, cnpj, e2e, arquivo: String(corpo.arquivo || "").slice(0, 120), status: st, motivo };
    l.unshift(c); await set(k, l.slice(0, 3000));
    return json({ comprovante: c });
  }
  if (rota === "/comprovantes" && met === "GET") return json({ comprovantes: (await get("comp:" + u.id)) || [] });

  /* ---------- operador da mesa ---------- */
  if (rota.startsWith("/op/")) {
    if (u.papel !== "operador") return erro("Só a mesa Alcantara acessa.", 403);
    if (rota === "/op/resumo") {
      const ids = (await get("usuarios")) || [], todas = (await get("ords:all")) || [], hoje = diaSP();
      const dia = todas.filter((o) => new Date(Date.parse(o.t) - 3 * 3600e3).toISOString().slice(0, 10) === hoje), vol = dia.reduce((s, o) => s + o.brl, 0), rec = dia.reduce((s, o) => s + o.brl * o.spread / 100, 0);
      const ab = (await get("cob:abertas")) || [], cobs = [];
      for (const id of ab.slice(0, 50)) { const c = await get("cob:" + id); if (c && c.status === "aguardando") cobs.push(c); }
      return json({ clientes: ids.length, volumeHoje: r2(vol), receitaHoje: r2(rec), ordensHoje: dia.length, ultimas: todas.slice(0, 30), cobrancasAbertas: cobs, config: await cfg(), parceiros: Object.keys(PARCEIROS) });
    }
    if (rota === "/op/clientes") {
      const ids = (await get("usuarios")) || [], out = [];
      for (const id of ids) { const x = await get("u:" + id); if (x) out.push(publico(x)); }
      return json({ clientes: out });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      if (corpo.kyc) x.kyc = ["aprovado", "pendente", "recusado", "bloqueado"].includes(corpo.kyc) ? corpo.kyc : x.kyc;
      if (corpo.nivel) x.nivel = String(corpo.nivel).slice(0, 4);
      if (corpo.tipo === "avulso" || corpo.tipo === "mesa") x.tipo = corpo.tipo;
      if (corpo.spread !== undefined) x.spread = corpo.spread === null || corpo.spread === "" ? null : Math.max(0, Math.min(10, num(corpo.spread)));
      await salva(x); return json({ ok: true, cliente: publico(x) });
    }
    if (rota === "/op/carteiras") {
      const fila = (await get("cart:fila")) || [], out = [];
      for (const it of fila.slice(0, 200)) { const l = (await get("cart:" + it.uid)) || [], c = l.find((x) => x.id === it.id); if (!c) continue; const x = await get("u:" + it.uid); out.push({ ...vista(c), uid: it.uid, empresa: x?.empresa || x?.email }); }
      const sf = (await get("saq:fila")) || [], saques = [];
      for (const id of sf.slice(0, 30)) { const q = await get("saq:" + id); if (q) saques.push(q); }
      return json({ carteiras: out, saques });
    }
    if ((m = rota.match(/^\/op\/carteiras\/([A-Z0-9]+)\/([A-Z0-9]+)\/(aprovar|recusar)$/)) && met === "POST") {
      const l = (await get("cart:" + m[1])) || [], c = l.find((x) => x.id === m[2]);
      if (!c) return erro("Endereço não encontrado.", 404);
      if (c.status !== "analise") return erro("Esse endereço já foi analisado.");
      c.status = m[3] === "aprovar" ? "aprovada" : "recusada"; c.analisadaEm = agora(); c.analisadaPor = u.email;
      await set("cart:" + m[1], l); return json({ ok: true, carteira: vista(c) });
    }
    if ((m = rota.match(/^\/op\/saques\/([A-Z0-9]+)\/(liberar|recusar)$/)) && met === "POST") {
      const q = await get("saq:" + m[1]); if (!q || q.status !== "aguardando") return erro("Saque não encontrado ou já tratado.", 404);
      const x = await get("u:" + q.uid);
      if (m[2] === "recusar") { x.saldos[q.ativo] = r8(x.saldos[q.ativo] + q.qtd); await set("u:" + x.id, x); q.status = "recusado"; await lanca(x.id, { desc: `Saque de ${q.ativo} recusado (estorno)`, ativo: q.ativo, valor: q.qtd, saldo: x.saldos[q.ativo], ref: q.id }); }
      else { const r = await parceiro((await cfg()).parceiro).enviarCripto({ ativo: q.ativo, rede: q.rede, endereco: q.endereco, qtd: q.qtd, id: q.id }); q.status = "enviado"; q.hash = r.hash; }
      q.tratadoEm = agora(); q.tratadoPor = u.email; await set("saq:" + q.id, q); return json({ ok: true, saque: q });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/kyb$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      if (!x.cnpj) return erro("Cliente sem CNPJ.");
      try { x.kyb = await consultaCNPJ(x.cnpj); } catch (e) { return erro(e.message); }
      await salva(x); return json({ ok: true, cliente: publico(x) });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/dossie(\.zip|\/arquivo)?$/))) {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      if (met === "POST") {
        if (!x.dossie || x.dossiePendente || corpo.refazer) { for (const a of x.dossie?.arquivos || []) await store.delete(`dos:${x.id}:${a.nome}`); x.dossie = { arquivos: [], passo: "inicio" }; x.dossiePendente = false; }
        const r = await avancaDossie({ env, store, u: x, extras: x.dossie.passo === "inicio" ? textosDossie(x) : null });
        await set("u:" + x.id, x); return json({ ...r, cliente: publico(x) });
      }
      const nomeZip = `${(x.empresa || x.email).replace(/[^\w .-]+/g, "_").slice(0, 60)} - dossie.zip`;
      if (m[2] === ".zip") {
        if (!x.dossie?.arquivos?.length) return erro("Dossiê ainda não gerado.", 404);
        const total = x.dossie.arquivos.reduce((s, a) => s + (a.tamanho || 0), 0);
        if (total > 5.5e6) return erro("Dossiê grande demais para um único download. Baixe os arquivos um a um.", 413);
        const z = await zipDossie(store, x);
        return new Response(z, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${nomeZip}"; filename*=UTF-8''${encodeURIComponent(nomeZip)}`, "cache-control": "no-store" } });
      }
      if (m[2] === "/arquivo") {
        const n = url.searchParams.get("n") || "", a = (x.dossie?.arquivos || []).find((f) => f.nome === n); if (!a) return erro("Arquivo não encontrado.", 404);
        const b = await store.get(`dos:${x.id}:${a.nome}`, { type: "arrayBuffer" }); if (!b) return erro("Arquivo não encontrado.", 404);
        const ct = /\.pdf$/i.test(n) ? "application/pdf" : /\.png$/i.test(n) ? "image/png" : /\.jpe?g$/i.test(n) ? "image/jpeg" : /\.json$/i.test(n) ? "application/json" : /\.txt$/i.test(n) ? "text/plain; charset=utf-8" : "application/octet-stream";
        return new Response(b, { headers: { "content-type": ct, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(n)}`, "cache-control": "no-store" } });
      }
      return json({ dossie: publico(x).dossie });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/liberar$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      if (corpo.desfazer) { x.liberado = false; x.liberadoEm = null; await set("u:" + x.id, x); return json({ ok: true, cliente: publico(x) }); }
      if (x.kyc !== "aprovado") return erro("A verificação da empresa ainda não foi aprovada.");
      if (!x.contrato) return erro("O cliente ainda não assinou o contrato.");
      x.liberado = true; x.liberadoEm = agora(); x.liberadoPor = u.email; await set("u:" + x.id, x);
      return json({ ok: true, cliente: publico(x) });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/tel-ok$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      x.telOk = true; x.telefone = x.telefone || x.telPend?.numero || x.telefoneInformado || ""; x.telConfirmado = agora(); x.telConfirmadoPor = u.email; delete x.telPend; await set("u:" + x.id, x);
      return json({ ok: true, cliente: publico(x) });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/email-ok$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      x.emailOk = true; x.emailConfirmado = agora(); x.emailConfirmadoPor = u.email; delete x.emailCod; await set("u:" + x.id, x);
      return json({ ok: true, cliente: publico(x) });
    }
    if ((m = rota.match(/^\/op\/clientes\/([A-Z0-9]+)\/excluir$/)) && met === "POST") {
      const x = await get("u:" + m[1]); if (!x) return erro("Cliente não encontrado.", 404);
      if (x.papel === "operador") return erro("A conta da mesa não pode ser excluída.");
      if (limpaEmail(corpo.confirmar) !== x.email) return erro("Para excluir, confirme digitando o e-mail do cliente.");
      for (const k of ["u:", "ext:", "ords:", "cart:", "comp:"]) await store.delete(k + x.id);
      for (const a of x.dossie?.arquivos || []) await store.delete(`dos:${x.id}:${a.nome}`);
      await store.delete("e:" + x.email);
      await set("usuarios", ((await get("usuarios")) || []).filter((i) => i !== x.id));
      await set("cart:fila", ((await get("cart:fila")) || []).filter((i) => i.uid !== x.id));
      const reg = (await get("excluidos")) || []; reg.unshift({ id: x.id, email: x.email, empresa: x.empresa, por: u.email, em: agora() }); await set("excluidos", reg.slice(0, 1000));
      return json({ ok: true });
    }
    if (rota === "/op/config" && met === "POST") {
      const c = await cfg();
      if (corpo.spread !== undefined) c.spread = Math.max(0, Math.min(10, num(corpo.spread)));
      if (corpo.parceiro && PARCEIROS[corpo.parceiro]) c.parceiro = corpo.parceiro;
      await set("config", c); return json({ ok: true, config: c });
    }
    if ((m = rota.match(/^\/op\/cobrancas\/([A-Z0-9]+)\/confirmar$/)) && met === "POST") {
      // Só no modo simulado: a mesa marca a cobrança como paga. Com parceiro real, quem confirma é o webhook.
      if ((await cfg()).parceiro !== "simulado") return erro("Com parceiro real, a confirmação vem do webhook.", 409);
      const c = await get("cob:" + m[1]); if (!c || c.status !== "aguardando") return erro("Cobrança não encontrada ou já paga.", 404);
      const x = await get("u:" + c.uid); x.saldos.BRL = r2(x.saldos.BRL + c.valor); await set("u:" + x.id, x);
      c.status = "paga"; c.pagaEm = agora(); await set("cob:" + c.id, c);
      await lanca(x.id, { desc: "Pix recebido" + (c.ident ? " · " + c.ident : ""), ativo: "BRL", valor: c.valor, saldo: x.saldos.BRL, ref: c.id });
      const us = (await get(`uso:${x.id}:${diaSP()}`)) || { pixIn: 0 }; us.pixIn = r2((us.pixIn || 0) + c.valor); await set(`uso:${x.id}:${diaSP()}`, us);
      return json({ ok: true, cobranca: c });
    }
  }
  return erro("Rota não encontrada.", 404);
}
