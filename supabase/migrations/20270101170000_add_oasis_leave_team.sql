create or replace function public.leave_oasis_team(
  p_participant_id uuid,
  p_team_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_team_id uuid;
  locked_team_id uuid;
  current_team public.teams%rowtype;
  member_count integer;
  replacement_creator_id uuid;
  updated_count integer;
begin
  select participant.team_id
    into current_team_id
    from public.participants as participant
    where participant.id = p_participant_id;

  if not found or current_team_id is null then
    return jsonb_build_object('error', 'not_on_team');
  end if;

  select team.*
    into current_team
    from public.teams as team
    where team.id = current_team_id
    for update;

  if not found then
    return jsonb_build_object('error', 'team_not_found');
  end if;

  select participant.team_id
    into locked_team_id
    from public.participants as participant
    where participant.id = p_participant_id
    for update;

  if not found or locked_team_id is null then
    return jsonb_build_object('error', 'not_on_team');
  end if;
  if locked_team_id <> current_team_id then
    return jsonb_build_object('error', 'membership_changed');
  end if;

  if (current_team.name collate "C") is distinct from
    (p_team_name collate "C") then
    return jsonb_build_object('error', 'team_name_mismatch');
  end if;

  select count(*)::integer
    into member_count
    from public.participants as participant
    where participant.team_id = current_team_id;

  if member_count = 0 then
    return jsonb_build_object('error', 'not_on_team');
  end if;

  if member_count = 1 then
    update public.participants
      set team_id = null
      where id = p_participant_id
        and team_id = current_team_id;

    get diagnostics updated_count = row_count;
    if updated_count <> 1 then
      return jsonb_build_object('error', 'membership_changed');
    end if;

    delete from public.teams where id = current_team_id;
    return jsonb_build_object(
      'status', 'disbanded',
      'teamName', current_team.name
    );
  end if;

  if current_team.creator_id = p_participant_id then
    select participant.id
      into replacement_creator_id
      from public.participants as participant
      where participant.team_id = current_team_id
        and participant.id <> p_participant_id
      order by random()
      limit 1;

    if replacement_creator_id is null then
      return jsonb_build_object('error', 'replacement_creator_not_found');
    end if;
  end if;

  update public.participants
    set team_id = null
    where id = p_participant_id
      and team_id = current_team_id;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    return jsonb_build_object('error', 'membership_changed');
  end if;

  if replacement_creator_id is not null then
    update public.teams
      set creator_id = replacement_creator_id
      where id = current_team_id;
  end if;

  return jsonb_build_object(
    'status', 'left',
    'teamName', current_team.name,
    'newCreatorId', replacement_creator_id
  );
end;
$$;

revoke all on function public.leave_oasis_team(uuid, text)
  from public, anon, authenticated;
grant execute on function public.leave_oasis_team(uuid, text)
  to service_role;
