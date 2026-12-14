-- A client project can be marked as won (active) without the link to the signed contract; it can be added later.
-- sign_project still refuses a link that is not http:// or https://.
drop trigger if exists require_contract on public.projects;
drop function if exists private.require_contract();
