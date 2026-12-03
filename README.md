# Cota no Pix

> **Carteira invisível, controle visível.** Pix → cota tokenizada em menos de 60 segundos, e uma venda que a pessoa lê em português antes de confirmar.

Hacklab Glina 2026 · Desafio 08 ("Do Pix à cota em 60 segundos"). **Tudo aqui é fictício**: dados sintéticos, Pix simulado, custódia simulada e rede de teste (Base Sepolia). Nenhum investimento real é oferecido.

## Estrutura

| Caminho                 | O que é                                                                              |
| :---------------------- | :----------------------------------------------------------------------------------- |
| `apps/web`              | Web App mobile-first (Next.js + Tailwind v4, tema exportado do FigCraft)             |
| `apps/api`              | API: sessões WebAuthn, cobranças, webhook Pix, máquina de estados e recibos          |
| `apps/pix-sim`          | PSP Pix simulado (DEMO) + banco simulado + Modo Caos                                 |
| `apps/issuer-worker`    | Consome a outbox e emite cotas com `mintFor(issuanceId)`                             |
| `apps/verifier`         | Lê `RedeemRequested`, aplica as regras V1–V7 e ordena o Pix de saída                 |
| `packages/intent-text`  | Frase de autorização em português + `textHash` ("o que você lê é o que você assina") |
| `packages/shared-types` | Contratos de dados compartilhados                                                    |
| `packages/contracts`    | Contratos Solidity (Foundry)                                                         |
| `site/`                 | Site do projeto, com simulador que roda só no navegador (HTML, CSS e JS, sem build)  |
| `video/`                | Vídeo pitch final (`cota-no-pix-pitch.mp4`, 2:46), também no YouTube                 |

## Como rodar

Requisitos: Node 22+, Corepack (pnpm) e Docker (para Postgres e Foundry).

```powershell
corepack enable pnpm --install-directory "$env:APPDATA\npm"   # se o pnpm não estiver no PATH
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm dev:web          # http://localhost:3000
```

Contratos (Foundry roda dentro da imagem Docker oficial):

```powershell
pnpm forge:install    # forge-std e OpenZeppelin em packages/contracts/lib (fora do git)
pnpm forge:build
pnpm forge:fmt        # formatação do Solidity
pnpm forge:test       # unitários, fuzz e invariantes
pnpm forge:test:fork  # contra a Uniswap V3 oficial num fork da Base Sepolia (RPC público)
pnpm forge:deploy:dry # simula o deploy completo do mercado (sem chave, sem gravar endereços)
```

Banco local: `pnpm db:up` (Postgres em `localhost:5432`, credenciais só de desenvolvimento em `docker-compose.yml`).

### App completo (Pix → compra on-chain e venda → Pix na Base Sepolia)

O mercado está implantado na Base Sepolia sobre a Uniswap V3 oficial (endereços em `packages/contracts/deployments/base-sepolia.json`). Para rodar o fluxo inteiro localmente:

```powershell
pnpm keys:testnet      # uma vez: cria a chave de testnet no .env e mostra o endereço para o faucet
pnpm forge:balance     # saldo de ETH de teste do emissor
pnpm dev:pix           # PSP Pix simulado em http://localhost:4001
pnpm dev:api           # API em http://localhost:4000 (cotações e compras on-chain)
pnpm dev:web           # app em http://localhost:3000
```

O `.env` precisa de `PIX_WEBHOOK_SECRET`, `RPC_URL` e da chave criada por `keys:testnet`.

Evidência de ponta a ponta da compra (pedido → Pix → webhook → `settleBuy` → recibo) e da venda (frase em português → `OffRampRouter.sell` → conferência do evento → Pix de volta):

```powershell
node scripts/e2e-buy.mjs bitcoin 510.00
pnpm --filter @cota/api exec tsx scripts/e2e-sell.ts bitcoin 510.00     # 3º argumento "2": vende em duas partes
```

Resultado medido em 30/11/2026:

- **Compra:** Bitcoin, cota do fundo e Ethereum entregues em **~2 s** do pedido ao recibo (compra on-chain em ~1 s). Jornada completa no navegador, do toque em "Criar conta" ao recibo, em **37 s**. No vídeo pitch, com a conta já criada, **22 s** do primeiro toque ao recibo, em um take sem cortes.
- **Venda:** confirmada com a passkey, o Pix sai **1,6 a 2,1 s** depois da confirmação. No navegador: Minhas moedas → Bitcoin → Vender → frase → Confirmar com Face ID → "Venda concluída" (R$ 503,90, mínimo autorizado R$ 498,86).

### Conta = passkey + smart account

Não existe senha, frase de recuperação nem chave guardada no servidor:

- **Criar conta:** o celular cria uma passkey (WebAuthn, P-256, Face ID/digital). A API guarda só a chave pública e calcula o endereço de uma [Coinbase Smart Wallet v1.1](https://github.com/coinbase/smart-wallet) cuja única dona é essa passkey (factory `0xba5ed110…5842` na Base Sepolia). As compras já chegam nesse endereço.
- **Entrar:** Face ID sobre um desafio de uso único; a API confere a assinatura com a chave pública.
- **Vender:** a API monta uma operação ERC-4337 (`approve` + `OffRampRouter.sell` com o `textHash` da frase) e devolve o hash dela; a pessoa confirma com Face ID e a smart account verifica a assinatura on-chain (precompile P-256 da Base). A primeira venda também implanta a conta.
- **Gás:** a API atua como bundler e envia `EntryPoint.handleOps` (v0.6) pagando o gás; as operações têm taxa zero. Em produção, um bundler + paymaster faz esse papel sem mudar conta nem contratos.

O teste ponta a ponta usa uma passkey de software (`apps/api/src/soft-passkey.ts`), que gera exatamente os mesmos dados WebAuthn de um celular. `.data/passkeys.json` guarda só chaves públicas e endereços.

### Modo visitante (para a banca)

O edital (item 9.2-A(d)) pede acesso de teste sem criar conta. Na tela inicial, **"Testar sem criar conta"** cria uma conta nova na rede de teste cuja passkey é uma chave de software guardada pela API: a pessoa compra e vende sem biometria, e a rede confere a assinatura exatamente como confere a de um celular. Todas as telas mostram o aviso "Modo visitante: dinheiro fictício, Pix simulado e confirmação sem biometria" e o botão "Sair". Contas reais nunca são confirmadas sem a própria passkey.

Pedidos, vendas e contas ficam em `.data/` (fora do git) e sobrevivem a um reinício da API.

### Como app instalado no celular (sem barra de endereço)

O app web tem um manifest (`apps/web/app/manifest.ts`, ícones em `apps/web/public/`). No Chrome do Android, o menu **Adicionar à tela inicial → Instalar** cria o ícone "Cota no Pix", que abre o app em tela cheia, sem barra de endereço. Para o banco simulado também abrir dentro do app, sirva-o pela mesma origem:

```powershell
$env:SIMULATED_BANK_URL = "http://localhost:4001"; pnpm --filter @cota/web build   # /banco/* -> pix-sim
pnpm --filter @cota/web exec next start -p 3000
$env:PIX_PUBLIC_URL = "http://localhost:3000"; pnpm dev:api                         # o link do banco usa a origem do app
```

Sem essas variáveis, tudo funciona como antes (o banco abre em `localhost:4001`). O vídeo pitch usa esse modo no emulador (`adb reverse tcp:3000 tcp:3000`).

## Site e vídeo

O site fica em `site/` e não precisa de build:

```powershell
python -m http.server 5173 --directory site   # http://localhost:5173
```

O vídeo pitch está no YouTube (https://youtu.be/FqF5i9Y9mw0) e em [`video/cota-no-pix-pitch.mp4`](video/cota-no-pix-pitch.mp4).

Componentes de terceiros e licenças: [THIRD_PARTY.md](THIRD_PARTY.md).

## Segredos

Nunca no git. `.env.example` lista apenas os nomes das variáveis; valores ficam nos painéis dos provedores e no cofre do time. Chaves somente de testnet.

## Licença

MIT — ver [LICENSE](LICENSE). Fonte Inter sob SIL Open Font License.
