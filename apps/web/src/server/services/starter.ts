import "server-only";
import { createStarterService } from "@feito/core/product/starter";
import { mutateProduct, type ProductAccess } from "@/server/db/product";

export const { addStarter } = createStarterService<ProductAccess>({ mutateProduct });
