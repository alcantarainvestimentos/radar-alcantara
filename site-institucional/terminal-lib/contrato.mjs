// Contrato padrão do cliente (base: v3 de 25/11/2026), versão para aceite eletrônico no terminal.
// Revisar com o jurídico antes de abrir para clientes. Ao mudar o texto, mude VERSAO.
export const VERSAO = "v4-terminal-2026-12-27";

const fmtCnpj = (v) => { const d = String(v || "").replace(/\D/g, ""); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : v; };

export const texto = (c) => `CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE INTERMEDIAÇÃO DE ATIVOS VIRTUAIS E CÂMBIO
Versão ${VERSAO}

Regido pelos arts. 593 a 609 e 722 a 729 do Código Civil, pela Lei nº 14.478/2022, pela Lei nº 9.613/1998 e pela Lei nº 13.709/2018 (LGPD).

CONTRATADA: ALCANTARA INVESTIMENTOS LTDA, CNPJ 62.070.207/0001-90, Rua João Perone, nº 130, Apto 62, Nova Aliança, Ribeirão Preto/SP, CEP 14.026-587, contato@alcantarainvestimentos.com, WhatsApp (16) 99322-2225, representada por seu procurador Kaynander Cesar Alcantara ("ALCANTARA").

CONTRATANTE: ${c.razao}, CNPJ ${fmtCnpj(c.cnpj)}, com sede em ${c.endereco || "{endereço da sede conforme a Receita Federal}"}, e-mail ${c.email}, representada por ${c.nome}, ${c.cargo} ("CLIENTE").

CLÁUSULA 1 — DO OBJETO
1.1. A ALCANTARA presta ao CLIENTE, pelo Alcantara Terminal e pelos canais oficiais, serviços de cotação, intermediação e liquidação de compra, venda e conversão de ativos virtuais (como USDT e USDC) contra reais e de operações de câmbio, aproximando o CLIENTE de mesas OTC, corretoras e instituições parceiras ("CONTRAPARTES").
1.2. A modalidade de cada operação (pela conta da ALCANTARA ou por instituição parceira autorizada) é informada na cotação.
1.3. Recursos e ativos recebidos do CLIENTE são transitórios e destinados só à liquidação da operação aceita; não são aplicados, emprestados nem remunerados.

CLÁUSULA 2 — DA NATUREZA DO SERVIÇO
2.1. Este Contrato não é de investimento, gestão de recursos, consultoria, mútuo ou captação de recursos.
2.2. A ALCANTARA não promete nem paga rentabilidade, juros ou rendimento.
2.3. A decisão de cada operação é exclusiva do CLIENTE.

CLÁUSULA 3 — DO FLUXO DAS OPERAÇÕES NO TERMINAL
3.1. O Terminal mostra a cotação com o preço final (remuneração da Cláusula 4 incluída) e o prazo de validade. A operação é fechada quando o CLIENTE confirma a ordem dentro da validade; o preço confirmado é fixo.
3.2. Pagamentos só de conta de titularidade do CLIENTE para a conta indicada no Terminal. Pagamento de terceiros é devolvido à origem.
3.3. Saques de cripto só vão para endereço cadastrado no Terminal, aprovado pela mesa e após carência de 12 (doze) horas da aprovação. Saques em reais só para conta de mesma titularidade.
3.4. Operações em blockchain são irreversíveis. A ALCANTARA não responde por envio ao endereço ou à rede cadastrados pelo CLIENTE.
3.5. Se a operação não puder ser concluída por motivo não imputável ao CLIENTE, o valor recebido é devolvido à origem em até 1 (um) dia útil.
3.6. A ALCANTARA nunca pede pagamento em conta de pessoa física, de sócios ou de terceiros, nem muda dados bancários por mensagem.

CLÁUSULA 4 — DA REMUNERAÇÃO
4.1. A remuneração da ALCANTARA é o spread embutido no preço final de cada cotação, mostrado antes da confirmação. Não há mensalidade, adesão nem cobrança por operação não concluída.
4.2. Correm por conta do CLIENTE, quando houver e quando informados, taxas de rede, tarifas bancárias e tributos da operação.

CLÁUSULA 5 — DO CADASTRO E DA PREVENÇÃO À LAVAGEM DE DINHEIRO
5.1. O CLIENTE passa pela verificação de identidade da empresa, dos sócios e do beneficiário final, feita pela ALCANTARA e por provedor de verificação contratado, e entrega os documentos pedidos.
5.2. A ALCANTARA pode pedir a qualquer tempo prova da origem dos recursos e do negócio (invoice, contrato, declaração de importação), a entregar em até 48 horas.
5.3. O CLIENTE declara que os recursos têm origem lícita, que não está sujeito a sanções (ONU, OFAC ou outra autoridade) e informa se é ou se relaciona com pessoa politicamente exposta.
5.4. A ALCANTARA pode recusar, suspender ou devolver operações atípicas, sem documentação ou por ordem de autoridade, sem dever de indenizar e, quando a lei exigir, sem informar o motivo.
5.5. Operações podem ser comunicadas ao COAF e a outras autoridades, nos termos da Lei nº 9.613/1998.

CLÁUSULA 6 — DAS OBRIGAÇÕES
6.1. Do CLIENTE: dar informações verdadeiras; operar só por usuários autorizados; proteger senha e autenticador (2FA); conferir carteira, rede e conta.
6.2. Da ALCANTARA: cotar com transparência; executar a operação confirmada; manter registro de cotações, ordens, pagamentos e envios por 5 anos; guardar sigilo.

CLÁUSULA 7 — DOS RISCOS E DA RESPONSABILIDADE
7.1. O CLIENTE conhece os riscos de ativos virtuais e câmbio: variação de preço, falhas de rede blockchain, irreversibilidade e mudanças regulatórias.
7.2. A ALCANTARA responde pela entrega da operação confirmada e paga, salvo erro de dados do CLIENTE, falha de rede, caso fortuito, força maior ou bloqueio por autoridade.
7.3. Fora disso, a responsabilidade da ALCANTARA fica limitada à remuneração recebida do CLIENTE nos 12 meses anteriores, salvo dolo ou culpa grave.

CLÁUSULA 8 — DOS TRIBUTOS
8.1. Cada parte responde pelos tributos que a lei lhe atribuir e pelas próprias obrigações de informação à Receita Federal.

CLÁUSULA 9 — DA PROTEÇÃO DE DADOS
9.1. Os dados são tratados para executar este Contrato, cumprir a lei e prevenir fraudes (LGPD). O CLIENTE autoriza o compartilhamento com CONTRAPARTES, instituições parceiras, provedores de verificação e autoridades, só para essas finalidades.

CLÁUSULA 10 — DA VIGÊNCIA
10.1. Prazo indeterminado. Qualquer parte pode encerrar com aviso de 30 dias; a ALCANTARA pode encerrar na hora em caso de fraude, dados falsos ou recursos ilícitos.

CLÁUSULA 11 — DA ASSINATURA ELETRÔNICA E DO FORO
11.1. As partes aceitam a assinatura eletrônica por aceite no Terminal (MP nº 2.200-2/2001, art. 10, § 2º, e Lei nº 14.063/2020), com registro de autoria, data, hora, IP, navegador e código de integridade (hash) deste texto.
11.2. Foro da Comarca de Ribeirão Preto/SP.
`;
