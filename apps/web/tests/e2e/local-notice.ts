const { origin } = new URL(process.env.FEITO_E2E_URL ?? "https://127.0.0.1:3100");

/** Navegador sem sessão em que o aviso do espaço sem conta já foi visto. */
export const signedOut = (preferences: Record<string, string> = {}) => ({
  cookies: [],
  origins: [{ origin, localStorage: Object.entries({ "feito:local-notice-seen": "true", ...preferences }).map(([name, value]) => ({ name, value })) }],
});
