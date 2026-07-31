import client from "prom-client";

export const register = new client.Registry();

client.collectDefaultMetrics({ register });

export async function getMetrics(): Promise<string> {
  return register.metrics();
}

export function getRegister(): client.Registry {
  return register;
}
