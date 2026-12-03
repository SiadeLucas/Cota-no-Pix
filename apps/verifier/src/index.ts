import { buildServer, SERVICE_NAME } from "./server.js";

const port = Number(process.env.PORT ?? 4003);
const app = buildServer();

app.listen({ port, host: "0.0.0.0" }).then(
  (address) => console.log(`${SERVICE_NAME} listening on ${address}`),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
