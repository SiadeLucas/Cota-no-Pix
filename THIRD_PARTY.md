# Componentes de terceiros e licenças

O código deste repositório é nosso, sob a licença em [LICENSE](LICENSE). Abaixo estão os componentes de terceiros que ele usa, com as licenças (edital, itens 9.4, 9.5 e 13.5). Nenhum componente com licença copyleft forte (GPL/AGPL) faz parte do código distribuído.

## Dependências diretas (npm)

| Pacote                                         | Versão     | Licença    | Onde                                                              |
| :--------------------------------------------- | :--------- | :--------- | :---------------------------------------------------------------- |
| next                                           | 16.4.6     | MIT        | `apps/web`                                                        |
| react, react-dom                               | 19.3.x     | MIT        | `apps/web`                                                        |
| tailwindcss, @tailwindcss/postcss              | 4.3.5      | MIT        | `apps/web`                                                        |
| fastify                                        | 5.12.8     | MIT        | `apps/api`, `apps/pix-sim`, `apps/issuer-worker`, `apps/verifier` |
| viem                                           | 2.58.7     | MIT        | `apps/api`, `packages/market`, `packages/intent-text`             |
| typescript                                     | 6.0.3      | Apache-2.0 | desenvolvimento                                                   |
| eslint, @eslint/js, typescript-eslint, globals | 10.x / 8.x | MIT        | desenvolvimento                                                   |
| prettier                                       | 3.10.1     | MIT        | desenvolvimento                                                   |
| vitest                                         | 5.1.2      | MIT        | desenvolvimento                                                   |
| tsx                                            | 4.23.15    | MIT        | desenvolvimento                                                   |
| @types/node, @types/react, @types/react-dom    | —          | MIT        | desenvolvimento                                                   |

## Dependências transitivas que merecem nota

| Pacote       | Licença    | Observação                                                                          |
| :----------- | :--------- | :---------------------------------------------------------------------------------- |
| sharp        | Apache-2.0 | Otimização de imagens do Next.js.                                                   |
| lightningcss | MPL-2.0    | Ferramenta de build do Tailwind; copyleft fraco por arquivo, usada sem modificação. |
| caniuse-lite | CC-BY-4.0  | Dados de compatibilidade de navegadores usados no build. Atribuição: caniuse.com.   |

## Contratos (Solidity, `packages/contracts/lib`, fora do git e instalados por `pnpm forge:install`)

| Biblioteca             | Versão | Licença           |
| :--------------------- | :----- | :---------------- |
| OpenZeppelin Contracts | 5.4.0  | MIT               |
| forge-std              | 1.9.7  | MIT ou Apache-2.0 |

`src/dex/ISwapRouter02.sol` é uma declaração nossa (MIT) das duas funções externas que chamamos no roteador já implantado. Nenhum código-fonte da Uniswap é copiado.

## Contratos de terceiros que apenas chamamos na rede de teste (não distribuídos)

| Contrato                                                                 | Rede         | Observação                                                           |
| :----------------------------------------------------------------------- | :----------- | :------------------------------------------------------------------- |
| Uniswap V3 (SwapRouter02, QuoterV2, NonfungiblePositionManager, Factory) | Base Sepolia | Implantações oficiais; só chamamos a interface pública.              |
| Coinbase Smart Wallet v1.1 (factory) e EntryPoint ERC-4337 v0.6          | Base Sepolia | Implantações públicas; a conta de cada pessoa é criada pela factory. |

## Fontes e ativos gráficos

| Ativo                            | Licença                         |
| :------------------------------- | :------------------------------ |
| Inter (via `next/font`)          | SIL Open Font License 1.1       |
| Ícones, telas e quadros do vídeo | Criados pela equipe no FigCraft |

## Ferramentas usadas na produção (não fazem parte do código)

Foundry (MIT/Apache-2.0), Docker, ArtCraft (FigCraft e FilmCraft), Playwright (Apache-2.0) e, no vídeo, a voz neural da Microsoft pelo `edge-tts` e a trilha gerada em código. A finalidade de cada ferramenta de IA e como verificamos o resultado estão na seção "Uso de IA" do [README](README.md#uso-de-ia).
