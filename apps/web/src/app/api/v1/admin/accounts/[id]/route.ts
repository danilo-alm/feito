import "server-only";
import { removeAccountData } from "@/server/db/account-removal";
import { adminIdRoute, administration, readId, withAdmin } from "@/server/http/admin-route";
import { noContent } from "@/server/http/product-route";
import { json, readJson, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import {
  closeAccount, lockAccountById, lockAdministration, readAccountDetail, removeIdentity, setAccountGroup, setAccountOverrides, setAdmin, setEnabled,
} from "@/server/services/admin";
import { accountPatch } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const path = "/api/v1/admin/accounts/{id}";

export const GET = adminIdRoute(path, "admin_account", async (_request, { tx }, id) => json(await readAccountDetail(tx, id)));

export const PATCH = adminIdRoute(path, "edit_admin_account", async (request, { tx, actor }, id) => {
  const patch = await readJson(request, accountPatch);
  const target = await lockAccountById(tx, id);
  if (patch.groupId !== undefined) await setAccountGroup(tx, target, patch.groupId, actor);
  if (patch.overrides !== undefined) await setAccountOverrides(tx, target, patch.overrides, actor);
  if (patch.admin !== undefined) await setAdmin(tx, target, patch.admin, actor);
  if (patch.enabled !== undefined) await setEnabled(tx, target, patch.enabled, actor);
  return noContent();
});

/** Three steps that can be repeated: if the server stops in the middle, the account stays disabled and can be deleted again. */
export const DELETE = route(path, "delete_admin_account", async (request, context: { params: Promise<{ id: string }> }) => {
  const id = await readId(context);
  const { target, actor } = await withAdmin(request, async ({ tx, actor }) => ({ target: await closeAccount(tx, id), actor }));
  await removeAccountData(getRuntime().db, target.tenantId);
  await administration().db.transaction(async (tx) => {
    await lockAdministration(tx);
    await removeIdentity(tx, target, actor);
  });
  return noContent();
});
