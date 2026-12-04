-- Topblast runs on Robinhood Chain and Elysium side by side in one database.
-- Every table is keyed by chain_id, so adding a chain only widens the allowed chain IDs:
-- Robinhood mainnet 4663, Robinhood testnet 46630, Elysium mainnet 99901, Elysium testnet 99801.
do $$
declare
    constraint_row record;
begin
    for constraint_row in
        select c.conrelid::regclass as table_name, c.conname
        from pg_constraint c
        join pg_namespace n on n.oid = c.connamespace
        where c.contype = 'c'
          and n.nspname = 'public'
          and pg_get_constraintdef(c.oid) like '%chain_id%'
          and pg_get_constraintdef(c.oid) like '%46630%'
    loop
        execute format('alter table %s drop constraint %I', constraint_row.table_name, constraint_row.conname);
        execute format(
            'alter table %s add constraint %I check (chain_id in (4663, 46630, 99901, 99801))',
            constraint_row.table_name,
            constraint_row.conname
        );
    end loop;
end
$$;
