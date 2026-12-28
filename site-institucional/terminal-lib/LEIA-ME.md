# Alcantara Terminal — backend

- Página: `terminal/index.html` (alcantarainvestimentos.com/terminal). Sem conta: modo demonstração. Com conta: fala com a API.
- API: `netlify/functions/terminal-api.mjs` → rotas `/api/t/*`, lógica em `terminal-lib/app.mjs`. Dados no Netlify Blobs (store "terminal").
- Segurança: senha com scrypt, sessão em cookie HttpOnly assinado (HMAC, 12 h), 2FA por aplicativo (TOTP), bloqueio de 15 min após 5 senhas erradas, limite de saque diurno/noturno (Res. BCB 142/2021).
- Operador da mesa: a primeira conta criada com e-mail @alcantarainvestimentos.com. Os demais cadastros entram como cliente "pendente" e só operam depois que a mesa aprova o KYB no Painel do operador.
- Parceiro de liquidação: `terminal-lib/parceiros.mjs`. Hoje "simulado" (preço real da Binance, nada sai da conta; a mesa confirma Pix na mão). Para ligar Manteca/Transfero: implementar as funções do contrato no arquivo e escolher o parceiro no Painel do operador. Chaves de API do parceiro vão em variáveis de ambiente do Netlify (nunca no código).

## Confirmação de e-mail (27/12/2026)
- No cadastro o cliente recebe um código de 6 dígitos (vale 15 min, 5 tentativas, reenvio a cada 1 min, até 5 por hora). Só o hash do código fica guardado.
- Até confirmar, só funcionam /eu, /email/enviar e /email/confirmar; o resto responde 403.
- Envio pelo SMTP da Locaweb (email-ssl.com.br:465) com a caixa contato@. Variáveis na Netlify: SMTP_SENHA (obrigatória — sem ela a confirmação fica desligada e o cadastro funciona como antes), SMTP_USUARIO, SMTP_HOST, SMTP_PORTA (opcionais).

## Dossiê e cliente avulso (27/12/2026)
- Dossiê: quando a Didit decide (Approved/Declined/In Review) ou o contrato é assinado, o cliente fica com dossiê pendente. Ao abrir o painel do operador, o terminal monta sozinho: resumo, dados da Receita, contrato assinado, decisão completa da Didit (JSON), relatório PDF da empresa e de cada pessoa-chave, e os documentos enviados. Guardado no Blobs em "dos:<uid>:<arquivo>". Download por arquivo ou .zip (até 5,5 MB).
- Cliente avulso: link alcantarainvestimentos.com/terminal/?c=avulso. Mostra só cadastro, verificação, contrato e status (sem mesa, carteira, Pix). Operações bloqueadas no servidor para tipo "avulso".
- Didit: KYB exige Existência legal (cartão CNPJ/certidão) + Estrutura de propriedade (contrato social). Sócios (UBO, acionista), diretor, presidente, representante e signatário fazem o fluxo "KYC + AML" (documento, selfie, comparação facial, comprovante de endereço, AML, IP).

## Confirmação de celular (28/12/2026)
- Depois do e-mail, o cliente confirma o celular com código de 6 dígitos via Didit (POST /v3/phone/send/ e /check/), WhatsApp primeiro e SMS como alternativa. Números virtuais (VoIP) e descartáveis são recusados.
- Usa a mesma DIDIT_API_KEY. Para desligar sem deploy de código: variável TELEFONE_DESLIGADO=1 na Netlify.
- Sandbox da Didit não envia mensagem de verdade: o código é sempre 123456. Envio real exige a aplicação em Produção e saldo (top-up) na Didit.
- Mesa pode confirmar o celular manualmente no painel.
