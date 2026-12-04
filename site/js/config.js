/*
 * Dados editáveis do site. Preencha os campos marcados com "PREENCHER" antes de publicar.
 */
window.CP_CONFIG = {
  projeto: "Cota no Pix",
  slogan: "Carteira invisível, controle visível.",
  desafio: "Desafio 08 · Do Pix à cota em 60 segundos",

  links: {
    github: "https://github.com/SiadeLucas/Cota-no-Pix",
    codigo: "https://github.com/SiadeLucas/Cota-no-Pix/tree/main/apps",
    desafio: "https://www.hacklabglina.com/#do-pix-a-cota-em-60-segundos",
    // Link público do app (demo no Railway). Vazio esconde o botão.
    app: "https://cota-no-pix-production.up.railway.app/",
    // Link do vídeo no YouTube (watch?v=... ou youtu.be/...). Vazio mostra um aviso no lugar do player.
    video: "https://youtu.be/FqF5i9Y9mw0",
  },

  // Nome, papel (opcional) e GitHub de cada integrante (1 a 4 pessoas).
  equipe: [
    { nome: "Lucas Siade", github: "https://github.com/SiadeLucas" },
    { nome: "Eduardo Maia", github: "https://github.com/Maia-eng" },
    { nome: "Felipe Falvo", github: "https://github.com/felipe-falvo" },
  ],

  // Contratos reais implantados na Base Sepolia (packages/contracts/deployments/base-sepolia.json).
  rede: { nome: "Base Sepolia", chainId: 84532, explorer: "https://sepolia.basescan.org" },
  contratos: [
    { nome: "OnRampRouter", papel: "Compra: Pix confirmado → ativo na conta (settleBuy)", endereco: "0xb91F3D2f1D216B0CEDE5bC9Ae3e93d227e1995a6" },
    { nome: "OffRampRouter", papel: "Venda assinada em português (sell + textHash)", endereco: "0xbaa4636e3b38Eb4EB74D47502bfF4F5e2887D95D" },
    { nome: "FundShares (COTA)", papel: "Cota Fundo Global, emitida ao valor do dia", endereco: "0x8b34E679730d9BbB2711D7B7D6F8A6C5707B0E6D" },
    { nome: "UniswapV3Adapter", papel: "Troca na Uniswap V3 oficial (IDexAdapter)", endereco: "0xD07b9b1a70A9B9C07Eaf5DD66eB6A48b41585F63" },
    { nome: "BRLx", papel: "Real digital fictício, lastreado na custódia simulada", endereco: "0x777Ae9Ae38EF13d567FF8C50b83A6dE055DA85cF" },
    { nome: "USDx", papel: "Dólar digital fictício", endereco: "0xa4E9AAb8BF6798B4685203745CB71Fa44cd76855" },
    { nome: "BTC (teste)", papel: "Bitcoin fictício", endereco: "0x5770906F3CE1e57C3A8B10aa678B33bF8CC5f9a8" },
    { nome: "ETH (teste)", papel: "Ethereum fictício", endereco: "0x645D82892e4936e778F81A7F08c7979aFeDD9724" },
    { nome: "BNB (teste)", papel: "BNB fictício", endereco: "0x49f982F30d0d2213896D226CE5F61F529A5Ab0F8" },
    { nome: "SwapRouter02", papel: "Contrato oficial da Uniswap V3", endereco: "0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4" },
    { nome: "QuoterV2", papel: "Cotações on-chain oficiais da Uniswap V3", endereco: "0xC5290058841028F1614F3A6F0F5816cAd0df5E27" },
    { nome: "Emissor (testnet)", papel: "Conta que envia as compras e paga o gás", endereco: "0x3180d6f26dE53Cb5e5902Eb93dD87aa19F3A239F" },
  ],
};
