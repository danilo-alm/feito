CREATE TABLE "identity"."mcp_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"secret_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "mcp_key_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "mcp_key_hash_size" CHECK (octet_length("identity"."mcp_key"."secret_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "identity"."mcp_key" ADD CONSTRAINT "mcp_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_key_user_idx" ON "identity"."mcp_key" USING btree ("user_id");--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON identity.mcp_key TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (last_used_at) ON identity.mcp_key TO feito_auth;
