// Encaixe de parceiro. Toda conversa com o parceiro (preço, ordem, Pix, KYC) passa por aqui.
// Hoje: "simulado" (preço real da Binance, nada sai da conta). Para ligar um parceiro,
// implemente as mesmas funções num objeto novo e troque PARCEIRO_ATIVO no painel do operador.
//
// Contrato que todo parceiro precisa cumprir:
//   referencia(ativo)                 -> { preco, fonte }          preço de tela em BRL
//   executarOrdem({ativo,lado,qtd})   -> { idParceiro, preco }     compra/venda no parceiro
//   criarCobrancaPix({valor,id})      -> { copiaECola, expira }    Pix de entrada
//   enviarPix({chave,valor,id})       -> { idParceiro, status }    Pix de saída
//   enviarCripto({ativo,rede,endereco,qtd,id}) -> { hash }
//   iniciarKYC({usuario})             -> { link | status }

const SIMBOLO = { USDT: "USDTBRL", BTC: "BTCBRL", ETH: "ETHBRL", SOL: "SOLBRL", USDC: "USDCUSDT" };
const cache = {};

async function binance(sym) {
  const k = sym, agora = Date.now();
  if (cache[k] && agora - cache[k].t < 4000) return cache[k].p;
  const r = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${sym}`, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error("binance " + r.status);
  const p = +(await r.json()).price;
  cache[k] = { p, t: agora };
  return p;
}

const simulado = {
  nome: "simulado",
  real: false,
  async referencia(ativo) {
    try {
      if (ativo === "USDC") return { preco: (await binance("USDCUSDT")) * (await binance("USDTBRL")), fonte: "Binance" };
      return { preco: await binance(SIMBOLO[ativo]), fonte: "Binance" };
    } catch {
      const base = { USDT: 5.69, USDC: 5.69, BTC: 280000, ETH: 9000, SOL: 340 }[ativo];
      return { preco: base, fonte: "referência fixa (Binance fora do ar)" };
    }
  },
  async executarOrdem({ preco }) { return { idParceiro: "SIM-" + Date.now(), preco }; },
  async criarCobrancaPix({ id }) { return { copiaECola: `DEMONSTRACAO-ALCANTARA-SEM-VALOR-${id}`, expira: Date.now() + 30 * 60e3 }; },
  async enviarPix({ id }) { return { idParceiro: "SIM-" + id, status: "simulado" }; },
  async enviarCripto({ id }) { return { hash: "SIMULADO-" + id }; },
  async iniciarKYC() { return { status: "manual", obs: "Análise manual pela mesa Alcantara" }; },
};

const naoLigado = (nome) => new Proxy({ nome, real: true }, {
  get(alvo, p) { if (p in alvo) return alvo[p]; return async () => { throw new Error(`Parceiro ${nome} ainda não ligado: falta a documentação da API e a chave.`); }; },
});

export const PARCEIROS = { simulado, manteca: naoLigado("manteca"), transfero: naoLigado("transfero") };
export const parceiro = (nome) => PARCEIROS[nome] || simulado;
