/** Client of the Pix provider (apps/pix-sim in the hackathon; a real PSP in production). */
export interface PixProvider {
  createCharge(input: {
    txid: string;
    valor: string;
    returnUrl: string;
  }): Promise<{ copiaECola: string; bankUrl: string }>;
  /** Pix to the person's registered account; idempotent by `idempotencyKey`. */
  payout(input: { valor: string; idempotencyKey: string }): Promise<{ endToEndId: string }>;
  /** Charge query (BACEN GET /cob/{txid}): the Pix already received, for reconciliation. */
  getCharge?(txid: string): Promise<ChargeStatus | undefined>;
}

export interface ReceivedPix {
  endToEndId: string;
  txid: string;
  valor: string;
  horario: string;
}

export interface ChargeStatus {
  status: string;
  pix: ReceivedPix[];
}

export class HttpPixProvider implements PixProvider {
  /**
   * @param baseUrl   where the api reaches the provider
   * @param publicUrl where the person's browser reaches the bank page
   */
  constructor(
    private readonly baseUrl: string,
    private readonly publicUrl: string = baseUrl,
  ) {}

  async createCharge(input: { txid: string; valor: string; returnUrl: string }) {
    const res = await fetch(`${this.baseUrl}/cob/${input.txid}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ valor: input.valor, returnUrl: input.returnUrl }),
    });
    if (!res.ok) throw new Error(`pix provider answered ${res.status}`);
    const body = (await res.json()) as { pixCopiaECola: string };
    return { copiaECola: body.pixCopiaECola, bankUrl: `${this.publicUrl}/banco/${input.txid}` };
  }

  async getCharge(txid: string): Promise<ChargeStatus | undefined> {
    const res = await fetch(`${this.baseUrl}/cob/${txid}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`pix provider answered ${res.status}`);
    const body = (await res.json()) as {
      status: string;
      pix?: Array<Omit<ReceivedPix, "txid">>;
    };
    return { status: body.status, pix: (body.pix ?? []).map((pix) => ({ ...pix, txid })) };
  }

  async payout(input: { valor: string; idempotencyKey: string }) {
    const res = await fetch(`${this.baseUrl}/pix/envios`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": input.idempotencyKey },
      body: JSON.stringify({ valor: input.valor }),
    });
    if (!res.ok) throw new Error(`pix payout answered ${res.status}`);
    return (await res.json()) as { endToEndId: string };
  }
}
