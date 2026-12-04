// Cria uma conta com senha provisória para os testes ponta a ponta.
// O espaço nasce só com a Entrada. Com FEITO_E2E_STARTER=1, o primeiro acesso cria também as tarefas iniciais.
// Uso: FEITO_E2E_PASSWORD=... node --conditions=react-server --import=tsx tests/e2e/create-account.ts email
import "server-only";
import { eq } from "drizzle-orm";
import { readAuthConfig, readKeyConfig } from "@/server/crypto/config";
import { connectDatabase } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { bootstrapWorkspace } from "@/server/db/workspace";
import { createAccount } from "@/server/services/admin";

const email = process.argv[2];
const password = process.env.FEITO_E2E_PASSWORD;
if (!email || !password) {
  process.stderr.write("Informe o e-mail e FEITO_E2E_PASSWORD.\n");
  process.exit(1);
}
async function main(address: string, secret: string) {
  const admin = connectDatabase("IDENTITY_ADMIN_DATABASE_URL", 1);
  const domain = connectDatabase("DOMAIN_DATABASE_URL", 1);
  try {
    const id = await createAccount({ db: admin.db, config: readAuthConfig() }, address, secret);
    if (process.env.FEITO_E2E_STARTER === "1") return;
    const [account] = await admin.db.select({ tenantId: user.tenantId }).from(user).where(eq(user.id, id));
    await bootstrapWorkspace(domain.db, readKeyConfig(), account.tenantId, 0, async () => undefined);
  } finally {
    await Promise.all([admin.close(), domain.close()]);
  }
}

main(email, password).catch((error: unknown) => {
  process.stderr.write(`Falha ao criar a conta de teste: ${error instanceof Error ? error.name : "erro"}\n`);
  process.exit(1);
});
