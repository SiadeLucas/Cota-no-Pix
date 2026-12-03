import { randomBytes } from "node:crypto";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signWebhook } from "@cota/shared-types/webhook";
import Fastify, { type FastifyInstance } from "fastify";

export const SERVICE_NAME = "pix-sim";

/** Simulated Pix provider: it only imitates the names and shapes of the BACEN Pix API. */
export interface PixSimOptions {
  /** Where confirmed payments are notified (the api's POST /webhook/pix). */
  webhookUrl: string;
  /** HMAC secret shared with the api. */
  webhookSecret: string;
  /** Charge lifetime in seconds (BACEN default for immediate charges: 3600; ours: 600). */
  expiresIn?: number;
  /**
   * Waits before each new delivery of a webhook the api did not accept (2xx), like a real PSP.
   * Default: 1 s, 3 s, 10 s, 30 s.
   */
  webhookRetryMs?: number[];
  /** Injected for tests. */
  fetchFn?: typeof fetch;
  now?: () => Date;
}

type ChargeStatus = "ATIVA" | "CONCLUIDA";

interface Charge {
  txid: string;
  valor: string;
  status: ChargeStatus;
  criacao: Date;
  expiracao: number;
  returnUrl?: string;
  endToEndId?: string;
  paidAt?: Date;
}

const TXID = /^[a-zA-Z0-9]{26,35}$/;

function endToEndId(now: Date): string {
  const stamp = now.toISOString().replace(/\D/g, "").slice(0, 12);
  return `E00000000${stamp}${randomBytes(6).toString("hex").toUpperCase()}`.slice(0, 32);
}

/** Ipê flower mark of the fictional bank (five petals). */
const IPE_LOGO = `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="#F6B8CF">${[
  0, 72, 144, 216, 288,
]
  .map((a) => `<ellipse cx="20" cy="10" rx="6" ry="9" transform="rotate(${a} 20 20)"/>`)
  .join("")}</g><circle cx="20" cy="20" r="4.5" fill="#FFE08A"/></svg>`;

/**
 * "Banco Ipê": a fictional bank app (original name and colours, no real bank's trade dress).
 * It opens with a short Face ID entry, shows the Pix to confirm, then "Enviando Pix…".
 */
function bankPage(charge: Charge): string {
  const valor = Number(charge.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
  const paid = charge.status === "CONCLUIDA";
  const id = charge.txid.slice(-8).toUpperCase();
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#3A1530">
<title>Banco Ipê · Pix</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,system-ui,sans-serif;background:#FBF6F1;color:#2A1422;font-size:17px}
  .splash,.sending{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#3A1530;color:#FBF6F1;z-index:9}
  .splash{animation:fade .35s ease 1.05s forwards}
  .splash svg{width:84px;height:84px;animation:pop .6s ease}
  .splash b{font-size:26px;letter-spacing:.5px}
  .splash span,.sending span{font-size:16px;opacity:.85}
  .sending{display:none}
  .spin{width:34px;height:34px;border:3px solid #F6B8CF55;border-top-color:#F6B8CF;border-radius:50%;animation:spin .8s linear infinite}
  @keyframes fade{to{opacity:0;visibility:hidden}}
  @keyframes pop{from{transform:scale(.6);opacity:0}to{transform:scale(1);opacity:1}}
  @keyframes spin{to{transform:rotate(360deg)}}
  @keyframes rise{from{transform:translateY(16px);opacity:0}to{transform:none;opacity:1}}
  header{background:#3A1530;color:#FBF6F1;padding:18px 22px 64px}
  .top{display:flex;align-items:center;gap:10px;font-weight:700;font-size:19px}
  .top svg{width:34px;height:34px}
  .top em{margin-left:auto;font-style:normal;font-size:14px;font-weight:600;background:#5A2A4A;padding:6px 12px;border-radius:999px}
  .hello{margin:18px 0 4px;font-size:15px;opacity:.8}
  .balance{font-size:26px;font-weight:700}
  main{max-width:440px;margin:-44px auto 0;padding:0 16px 24px;display:flex;flex-direction:column;gap:16px;min-height:calc(100dvh - 190px)}
  .card{background:#fff;border-radius:22px;padding:22px;box-shadow:0 10px 30px #3A153014;animation:rise .45s ease 1.15s both}
  .kicker{display:flex;align-items:center;gap:8px;color:#C2336E;font-weight:700;font-size:14px;text-transform:uppercase;letter-spacing:1px}
  .to{display:flex;align-items:center;gap:14px;margin:18px 0}
  .avatar{width:48px;height:48px;border-radius:50%;background:#8C5A3C;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
  .to b{display:block;font-size:19px}
  .to small{color:#7A5E6E;font-size:14px}
  .value{font-size:38px;font-weight:800;margin:4px 0 14px}
  .row{display:flex;justify-content:space-between;padding:11px 0;border-top:1px solid #F0E4EA;font-size:15px}
  .row span:first-child{color:#7A5E6E}
  .row span:last-child{font-weight:600}
  .safe{display:flex;gap:8px;align-items:center;justify-content:center;color:#7A5E6E;font-size:14px}
  form{margin-top:auto;display:flex}
  button{flex:1;height:58px;border:0;border-radius:18px;background:#C2336E;color:#fff;font-size:18px;font-weight:700;box-shadow:0 8px 20px #C2336E40}
  button:disabled{background:#E9DDE3;color:#7A5E6E;box-shadow:none}
</style></head>
<body>
<div class="splash">${IPE_LOGO}<b>Banco Ipê</b><span>Entrando com Face ID…</span></div>
<div class="sending" id="sending"><div class="spin"></div><span>Enviando Pix…</span></div>
<header>
  <div class="top">${IPE_LOGO}Banco Ipê<em>Pix</em></div>
  <div class="hello">Saldo disponível</div>
  <div class="balance">R$ 12.480,35</div>
</header>
<main>
  <section class="card">
    <div class="kicker">Pagar com Pix</div>
    <div class="to"><div class="avatar">CP</div><div><b>Cota no Pix</b><small>Cobrança Pix · ${id}</small></div></div>
    <div class="value">R$ ${valor}</div>
    <div class="row"><span>De</span><span>Conta corrente ••• 4821</span></div>
    <div class="row"><span>Quando</span><span>Agora</span></div>
    <div class="row"><span>Identificador</span><span>${id}</span></div>
  </section>
  <div class="safe">🔒 Confira os dados antes de pagar.</div>
  <form method="post" action="/banco/${charge.txid}/pagar" onsubmit="document.getElementById('sending').style.display='flex'">
    <button type="submit" ${paid ? "disabled" : ""}>${paid ? "Pago" : `Pagar R$ ${valor}`}</button>
  </form>
</main></body></html>`;
}

export function buildServer(options: PixSimOptions): FastifyInstance {
  const app = Fastify({ logger: false });
  const charges = new Map<string, Charge>();
  const now = options.now ?? (() => new Date());
  const fetchFn = options.fetchFn ?? fetch;
  const expiresIn = options.expiresIn ?? 600;
  const retryMs = options.webhookRetryMs ?? [1_000, 3_000, 10_000, 30_000];

  app.addContentTypeParser("application/x-www-form-urlencoded", (_req, _body, done) =>
    done(null, {}),
  );

  app.get("/health", () => ({ status: "ok", service: SERVICE_NAME }));

  /** PUT /cob/:txid — immediate charge (BACEN "cob"). */
  app.put<{ Params: { txid: string }; Body: { valor?: string; returnUrl?: string } }>(
    "/cob/:txid",
    async (req, reply) => {
      const { txid } = req.params;
      const { valor, returnUrl } = req.body ?? {};
      if (!TXID.test(txid)) return reply.code(400).send({ error: "invalid_txid" });
      if (!valor || !/^\d+\.\d{2}$/.test(valor)) {
        return reply.code(400).send({ error: "invalid_valor" });
      }
      const existing = charges.get(txid);
      if (existing) return reply.code(409).send({ error: "txid_in_use" });
      const charge: Charge = {
        txid,
        valor,
        status: "ATIVA",
        criacao: now(),
        expiracao: expiresIn,
        ...(returnUrl ? { returnUrl } : {}),
      };
      charges.set(txid, charge);
      return reply.code(201).send({
        txid,
        status: charge.status,
        valor: { original: valor },
        calendario: { criacao: charge.criacao.toISOString(), expiracao: expiresIn },
        pixCopiaECola: `00020101021226900014br.gov.bcb.pix2568pix-sim/${txid}5204000053039865802BR6304`,
      });
    },
  );

  app.get<{ Params: { txid: string } }>("/cob/:txid", async (req, reply) => {
    const charge = charges.get(req.params.txid);
    if (!charge) return reply.code(404).send({ error: "not_found" });
    // Like the BACEN cob query: a concluded charge lists its Pix, so the api can reconcile
    // a payment whose webhook never arrived.
    return {
      txid: charge.txid,
      status: charge.status,
      valor: { original: charge.valor },
      ...(charge.endToEndId && charge.paidAt
        ? {
            pix: [
              {
                endToEndId: charge.endToEndId,
                valor: charge.valor,
                horario: charge.paidAt.toISOString(),
              },
            ],
          }
        : {}),
    };
  });

  /** The person's bank app (simulated). */
  app.get<{ Params: { txid: string } }>("/banco/:txid", async (req, reply) => {
    const charge = charges.get(req.params.txid);
    if (!charge) return reply.code(404).type("text/plain").send("Cobrança não encontrada.");
    return reply.type("text/html; charset=utf-8").send(bankPage(charge));
  });

  /** Pays the charge and notifies the api with a signed webhook, then returns to the app. */
  app.post<{ Params: { txid: string } }>("/banco/:txid/pagar", async (req, reply) => {
    const charge = charges.get(req.params.txid);
    if (!charge) return reply.code(404).send({ error: "not_found" });
    const at = now();
    if (at.getTime() - charge.criacao.getTime() > charge.expiracao * 1000) {
      return reply.code(410).send({ error: "expired" });
    }
    if (charge.status !== "CONCLUIDA") {
      charge.status = "CONCLUIDA";
      charge.endToEndId = endToEndId(at);
      charge.paidAt = at;
    }
    await notify(charge, at);
    if (charge.returnUrl && req.headers.accept?.includes("text/html")) {
      return reply.redirect(charge.returnUrl, 303);
    }
    return { txid: charge.txid, endToEndId: charge.endToEndId, status: charge.status };
  });

  /**
   * Notifies the api. The first delivery is awaited (the person returns to an updated order);
   * if the api does not accept it, it is delivered again in the background.
   */
  async function notify(charge: Charge, at: Date): Promise<void> {
    if (await deliver(charge, at)) return;
    void (async () => {
      for (const wait of retryMs) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (await deliver(charge, at)) return;
      }
    })();
  }

  async function deliver(charge: Charge, at: Date): Promise<boolean> {
    const body = JSON.stringify({
      pix: [
        {
          endToEndId: charge.endToEndId,
          txid: charge.txid,
          valor: charge.valor,
          horario: at.toISOString(),
        },
      ],
    });
    const ts = Math.floor(at.getTime() / 1000);
    try {
      const res = await fetchFn(options.webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [SIGNATURE_HEADER]: signWebhook(options.webhookSecret, ts, body),
          [TIMESTAMP_HEADER]: String(ts),
        },
        body,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * POST /pix/envios — pays the person back by Pix (the verifier's payout after a sale).
   * Idempotent by the Idempotency-Key header: the same key never pays twice.
   */
  const payouts = new Map<string, { endToEndId: string; valor: string; horario: string }>();
  app.post<{ Body: { valor?: string; descricao?: string } }>("/pix/envios", async (req, reply) => {
    const key = req.headers["idempotency-key"];
    if (typeof key !== "string" || key.length < 8) {
      return reply.code(400).send({ error: "missing_idempotency_key" });
    }
    const { valor } = req.body ?? {};
    if (!valor || !/^\d+\.\d{2}$/.test(valor))
      return reply.code(400).send({ error: "invalid_valor" });
    const existing = payouts.get(key);
    if (existing) return { ...existing, status: "REALIZADO", repetido: true };
    const at = now();
    const payout = { endToEndId: endToEndId(at), valor, horario: at.toISOString() };
    payouts.set(key, payout);
    return reply.code(201).send({ ...payout, status: "REALIZADO" });
  });

  return app;
}
