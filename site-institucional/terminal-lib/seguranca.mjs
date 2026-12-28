// Senhas (scrypt), sessão assinada (HMAC) e 2FA por aplicativo autenticador (TOTP, RFC 6238).
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from "node:crypto";

export const hashSenha = (senha) => {
  const sal = randomBytes(16);
  const h = scryptSync(String(senha), sal, 64);
  return `scrypt$${sal.toString("hex")}$${h.toString("hex")}`;
};
export const confereSenha = (senha, guardado) => {
  const [, salHex, hHex] = String(guardado || "").split("$");
  if (!salHex || !hHex) return false;
  const h = scryptSync(String(senha), Buffer.from(salHex, "hex"), 64);
  const g = Buffer.from(hHex, "hex");
  return g.length === h.length && timingSafeEqual(g, h);
};

const assina = (segredo, txt) => createHmac("sha256", segredo).update(txt).digest("base64url");
export const criaSessao = (segredo, uid, horas = 12) => {
  const exp = Date.now() + horas * 3600e3;
  const corpo = `${uid}.${exp}`;
  return `${corpo}.${assina(segredo, corpo)}`;
};
export const leSessao = (segredo, token) => {
  const p = String(token || "").split(".");
  if (p.length !== 3) return null;
  const [uid, exp, sig] = p;
  const certo = assina(segredo, `${uid}.${exp}`);
  if (sig.length !== certo.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(certo))) return null;
  if (Date.now() > +exp) return null;
  return uid;
};

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const novoSegredo2FA = () => {
  const b = randomBytes(20); let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
const deB32 = (s) => {
  let bits = ""; for (const c of s.replace(/=+$/, "").toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, "0"); }
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
};
export const codigoTOTP = (segredo, t = Date.now()) => {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac("sha1", deB32(segredo)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};
export const confereTOTP = (segredo, codigo) => {
  const c = String(codigo || "").replace(/\D/g, "");
  if (c.length !== 6 || !segredo) return false;
  return [-1, 0, 1].some((d) => codigoTOTP(segredo, Date.now() + d * 30000) === c);
};
export const novoId = (n = 10) => randomBytes(n).toString("base64url").replace(/[-_]/g, "").slice(0, n).toUpperCase();
