import { buildServer, SERVICE_NAME } from "./server";

const port = Number(process.env.PORT ?? 4001);
const webhookSecret = process.env.PIX_WEBHOOK_SECRET;
if (!webhookSecret) {
  console.error("PIX_WEBHOOK_SECRET is required (same value as the api).");
  process.exit(1);
}

const app = buildServer({
  webhookUrl: process.env.PIX_WEBHOOK_URL ?? "http://localhost:4000/webhook/pix",
  webhookSecret,
});

app.listen({ port, host: "0.0.0.0" }).then(
  (address) => console.log(`${SERVICE_NAME} listening on ${address}`),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
