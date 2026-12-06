import type { GeoHiveEnv } from "./types";

export async function getRuntimeEnv(): Promise<GeoHiveEnv> {
  const mod = await import("cloudflare:workers");
  return mod.env as unknown as GeoHiveEnv;
}
