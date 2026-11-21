begin;

alter table graduation_operations
    add column threshold_reached_at timestamptz;

create index graduation_operations_threshold_time_idx
    on graduation_operations (chain_id, threshold_reached_at)
    where status in ('threshold_reached', 'pending', 'submitting');

commit;
