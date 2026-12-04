import { z } from "zod";

export const createMcpKeyInput = z.strictObject({ name: z.string().trim().min(1).max(120) });
