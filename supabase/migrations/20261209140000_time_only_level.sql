-- A new lowest access level: Time only. These people log their own hours and see nothing else.
-- Kept apart from the rules that use it: a new enum value cannot be used in the transaction that adds it.
alter type public.access_level add value if not exists 'time' before 'none';
