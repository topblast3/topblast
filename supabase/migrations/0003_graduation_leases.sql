begin;

alter table graduation_operations
    add column lease_owner uuid,
    add column lease_expires_at timestamptz;

create index graduation_claim_idx
    on graduation_operations (chain_id, next_attempt_at, lease_expires_at, threshold_block)
    where status in ('threshold_reached', 'pending', 'submitting');

create function claim_topblast_graduation_candidates(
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
set search_path = public
as $$
begin
    if requested_chain_id not in (4663, 46630) then
        raise exception 'Unsupported Robinhood chain ID';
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

commit;
