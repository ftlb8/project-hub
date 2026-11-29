-- A project can also be a product (FutureEval, Radiant, Autocast, AI Labor Hub...). It is a label only:
-- it sits beside the client/internal type and the programme, and changes no figures.
alter table public.projects add column is_product boolean not null default false;
