-- BOT-31 (ADR-BOT-01): Forbid physical DELETE/TRUNCATE on Bot audit-critical tables.
-- Deployment runtime roles are granted per-table DML outside this migration (GC-15).
CREATE OR REPLACE FUNCTION public.mega_forbid_bot_table_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'physical % on % is forbidden (soft-revoke only)', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bots_forbid_delete_trg ON public.mega_bots;
--> statement-breakpoint
CREATE TRIGGER mega_bots_forbid_delete_trg
  BEFORE DELETE ON public.mega_bots
  FOR EACH ROW EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bots_forbid_truncate_trg ON public.mega_bots;
--> statement-breakpoint
CREATE TRIGGER mega_bots_forbid_truncate_trg
  BEFORE TRUNCATE ON public.mega_bots
  FOR EACH STATEMENT EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bot_tokens_forbid_delete_trg ON public.mega_bot_tokens;
--> statement-breakpoint
CREATE TRIGGER mega_bot_tokens_forbid_delete_trg
  BEFORE DELETE ON public.mega_bot_tokens
  FOR EACH ROW EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bot_tokens_forbid_truncate_trg ON public.mega_bot_tokens;
--> statement-breakpoint
CREATE TRIGGER mega_bot_tokens_forbid_truncate_trg
  BEFORE TRUNCATE ON public.mega_bot_tokens
  FOR EACH STATEMENT EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bot_grants_forbid_delete_trg ON public.mega_bot_grants;
--> statement-breakpoint
CREATE TRIGGER mega_bot_grants_forbid_delete_trg
  BEFORE DELETE ON public.mega_bot_grants
  FOR EACH ROW EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bot_grants_forbid_truncate_trg ON public.mega_bot_grants;
--> statement-breakpoint
CREATE TRIGGER mega_bot_grants_forbid_truncate_trg
  BEFORE TRUNCATE ON public.mega_bot_grants
  FOR EACH STATEMENT EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS mega_bot_grant_resources_forbid_truncate_trg ON public.mega_bot_grant_resources;
--> statement-breakpoint
CREATE TRIGGER mega_bot_grant_resources_forbid_truncate_trg
  BEFORE TRUNCATE ON public.mega_bot_grant_resources
  FOR EACH STATEMENT EXECUTE FUNCTION public.mega_forbid_bot_table_mutation();
