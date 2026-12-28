// Núcleo do Alcantara Terminal: rotas /api/t/*. Recebe o pedido e um "store" (Netlify Blobs).
import { hashSenha, confereSenha, criaSessao, leSessao, novoSegredo2FA, confereTOTP, novoId } from "./seguranca.mjs";
import { parceiro, PARCEIROS } from "./parceiros.mjs";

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
const publico = (u) => u && ({ id: u.id, email: u.email, empresa: u.empresa, cnpj: u.cnpj, papel: u.papel, kyc: u.kyc, nivel: u.nivel, spread: u.spread, tem2fa: !!u.totp, saldos: u.saldos, criado: u.criado });

export async function app(req, store) {
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^\/api\/t/, "") || "/";
  const met = req.method;
  let corpo = {};
  if (met !== "GET") { try { corpo = await req.json(); } catch {} }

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
      papel: ehMesa ? "operador" : "cliente", kyc: ehMesa ? "aprovado" : "pendente", nivel: ehMesa ? "V3" : "V0", spread: null, totp: null,
      saldos: { BRL: 0, USDT: 0, USDC: 0, BTC: 0, ETH: 0, SOL: 0 }, criado: agora() };
    await salva(u); await set("e:" + email, { id: u.id }); idx.push(u.id); await set("usuarios", idx);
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
  const liberado = () => u.kyc !== "aprovado" ? erro("Seu cadastro ainda está em análise pela mesa.", 403) : null;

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
      if (corpo.spread !== undefined) x.spread = corpo.spread === null || corpo.spread === "" ? null : Math.max(0, Math.min(10, num(corpo.spread)));
      await salva(x); return json({ ok: true, cliente: publico(x) });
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
