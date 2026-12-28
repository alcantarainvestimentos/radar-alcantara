// Envio de e-mail do terminal (código de confirmação). SMTP da Locaweb com a caixa contato@.
// Variáveis na Netlify: SMTP_SENHA (obrigatória), SMTP_USUARIO (padrão contato@alcantarainvestimentos.com),
// SMTP_HOST (padrão email-ssl.com.br), SMTP_PORTA (padrão 465).
import nodemailer from "nodemailer";

export function smtpLigado(env) { return !!env("SMTP_SENHA"); }

export async function enviaCodigo(env, para, codigo) {
  // A Locaweb às vezes recusa na hora com 451 (erro temporário): tenta de novo pela porta 587 antes de desistir.
  const portas = [+(env("SMTP_PORTA") || 465), 587];
  let ult;
  for (const porta of portas) { try { return await envia1(env, para, codigo, porta); } catch (e) { ult = e; console.log("smtp porta", porta, e.message); await new Promise((r) => setTimeout(r, 1200)); } }
  throw ult;
}

async function envia1(env, para, codigo, porta) {
  const user = env("SMTP_USUARIO") || "contato@alcantarainvestimentos.com";
  const t = nodemailer.createTransport({ host: env("SMTP_HOST") || "email-ssl.com.br", port: porta, secure: porta === 465, requireTLS: porta === 587,
    auth: { user, pass: env("SMTP_SENHA") }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000 });
  const html = `<div style="font-family:Arial,sans-serif;background:#0b0a08;color:#e9e1cf;padding:28px;max-width:520px">
  <div style="color:#c9a54a;font-size:20px;font-weight:bold;letter-spacing:1px">ALCANTARA INVESTIMENTOS</div>
  <p style="margin:18px 0 6px">Seu código para confirmar o e-mail no Alcantara Terminal:</p>
  <div style="font-size:34px;font-weight:bold;letter-spacing:8px;color:#c9a54a;margin:10px 0 16px">${codigo}</div>
  <p style="color:#8f8571;font-size:13px">O código vale por 15 minutos. Se não foi você que criou a conta, ignore esta mensagem.</p></div>`;
  await t.sendMail({ from: `"Alcantara Investimentos" <${user}>`, to: para, subject: `${codigo} é o seu código do Alcantara Terminal`,
    text: `Seu código para confirmar o e-mail no Alcantara Terminal: ${codigo}\nVale por 15 minutos. Se não foi você, ignore esta mensagem.`, html });
}
