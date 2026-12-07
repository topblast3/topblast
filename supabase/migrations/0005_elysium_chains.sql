begin;

-- Topblast runs on Robinhood Chain and Elysium side by side in one database.
-- Every table is keyed by chain_id, so adding a chain only widens the allowed chain IDs:
-- Robinhood mainnet 4663, Robinhood testnet 46630, Elysium mainnet 99901, Elysium testnet 99801.
-- Mainnet and testnet live in separate schemas of the same database (DATABASE_SCHEMA), so this
-- migration only touches the schema it runs in (current_schema()), never a fixed "public".
do $$
declare
    constraint_row record;
begin
    for constraint_row in
        select c.conrelid::regclass as table_name, c.conname
        from pg_constraint c
        join pg_namespace n on n.oid = c.connamespace
        where c.contype = 'c'
          and n.nspname = current_schema()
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

-- 0003 created the keeper's claim function for Robinhood only and pinned it to the public
-- schema. Allow the Elysium chains and pin it to the schema it lives in instead, so a mainnet
-- keeper can never claim rows from the testnet schema.
create or replace function claim_topblast_graduation_candidates(
    requested_chain_id integer,
    worker_id uuid,
    candidate_limit integer,
    claimed_at timestamptz,
    lease_duration interval default interval '2 minutes'
)
returns table (
    chain_id integer,
    token_address evm_address,
    curve_address evm_address,
    attempt_count integer
)
language plpgsql
security invoker
as $$
begin
    if requested_chain_id not in (4663, 46630, 99901, 99801) then
        raise exception 'Unsupported Topblast chain ID';
    end if;
    if candidate_limit < 1 or candidate_limit > 100 then
        raise exception 'Candidate limit must be between 1 and 100';
    end if;
    if lease_duration < interval '10 seconds' or lease_duration > interval '10 minutes' then
        raise exception 'Lease duration must be between 10 seconds and 10 minutes';
    end if;

    return query
    with candidates as (
        select operation.chain_id, operation.token_address
        from graduation_operations operation
        where operation.chain_id = requested_chain_id
          and operation.status in ('threshold_reached', 'pending', 'submitting')
          and (operation.next_attempt_at is null or operation.next_attempt_at <= claimed_at)
          and (operation.lease_expires_at is null or operation.lease_expires_at <= claimed_at)
        order by operation.threshold_block nulls last, operation.updated_at
        for update skip locked
        limit candidate_limit
    )
    update graduation_operations operation
    set lease_owner = worker_id,
        lease_expires_at = claimed_at + lease_duration,
        updated_at = claimed_at
    from candidates
    where operation.chain_id = candidates.chain_id
      and operation.token_address = candidates.token_address
    returning
        operation.chain_id,
        operation.token_address,
        operation.curve_address,
        operation.attempt_count;
end;
$$;

do $$
begin
    execute format(
        'alter function claim_topblast_graduation_candidates(integer, uuid, integer, timestamptz, interval) set search_path = %I',
        current_schema()
    );
end
$$;

commit;
