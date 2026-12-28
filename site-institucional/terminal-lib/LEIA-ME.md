# Alcantara Terminal — backend

- Página: `terminal/index.html` (alcantarainvestimentos.com/terminal). Sem conta: modo demonstração. Com conta: fala com a API.
- API: `netlify/functions/terminal-api.mjs` → rotas `/api/t/*`, lógica em `terminal-lib/app.mjs`. Dados no Netlify Blobs (store "terminal").
- Segurança: senha com scrypt, sessão em cookie HttpOnly assinado (HMAC, 12 h), 2FA por aplicativo (TOTP), bloqueio de 15 min após 5 senhas erradas, limite de saque diurno/noturno (Res. BCB 142/2021).
- Operador da mesa: a primeira conta criada com e-mail @alcantarainvestimentos.com. Os demais cadastros entram como cliente "pendente" e só operam depois que a mesa aprova o KYB no Painel do operador.
- Parceiro de liquidação: `terminal-lib/parceiros.mjs`. Hoje "simulado" (preço real da Binance, nada sai da conta; a mesa confirma Pix na mão). Para ligar Manteca/Transfero: implementar as funções do contrato no arquivo e escolher o parceiro no Painel do operador. Chaves de API do parceiro vão em variáveis de ambiente do Netlify (nunca no código).
