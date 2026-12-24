-- 196: Square Wholesale, Retail and Kids share no guide, no rulebook and no mood boards. Every row must say ok. Changes nothing (rolled back).
begin;
update aistudio.docs set body = body || E'\nCHECK-196' where name = 'STYLE_SQUARE_v3';
select desk.profile_add('Square Wholesale', 'never', 'CHECK-196 wholesale');
select desk.profile_add('Square Kids', 'never', 'CHECK-196 kids');
select 'each store reads its own guide' what, case when count(distinct style_doc) = 3 then 'ok' else 'BAD' end from aistudio.auto_settings where client in ('wh:sq', 'wh:square-retail', 'wh:square-kids')
union all select 'desk requests too', case when count(distinct style_doc) = 3 then 'ok' else 'BAD' end from aistudio.auto_settings where client in ('Square Wholesale', 'Square Retail', 'Square Kids')
union all select 'app and Desk agree', case when bool_and(a.style_doc = b.style_doc) then 'ok' else 'BAD' end from (values ('wh:sq', 'Square Wholesale'), ('wh:square-retail', 'Square Retail'), ('wh:square-kids', 'Square Kids')) x(p, q)
  join aistudio.auto_settings a on a.client = x.p join aistudio.auto_settings b on b.client = x.q
union all select 'a change in one guide stays there', case when count(*) = 1 then 'ok' else 'BAD' end from aistudio.docs where body like '%CHECK-196%'
union all select 'a new rule stays in its rulebook', case when (select string_agg(client || ':' || title, ',' order by client) from desk.profile_items where title like 'CHECK-196%') = 'Square:CHECK-196 wholesale,Square Kids:CHECK-196 kids' then 'ok' else 'BAD' end
union all select 'three rulebooks by name', case when desk.profile_client_for('Square Kids') = 'Square Kids' and desk.profile_client_for('Square Retail') = 'Square Retail' and desk.profile_client_for('Square79') = 'Square Retail'
    and desk.profile_client_for('Square Wholesale') = 'Square' and desk.profile_client_for('Square') = 'Square' and desk.profile_client_for('Orca Fashion') = 'Orca' and desk.profile_client_for('Turbo Men') = 'Turbo' then 'ok' else 'BAD' end
union all select 'three sets of boards', case when (select array_agg(aistudio._board_company(null, c) order by c) from unnest(array['Square Kids', 'Square Retail', 'Square Wholesale']) c) = array['wh-square-kids', 'wh-square-retail', 'square']
    and aistudio._board_company('sq', 'wh:sq') = 'square' and aistudio._board_company(null, 'Orca') = 'orca' and aistudio._board_company(null, 'Turbo') = 'turbo' then 'ok' else 'BAD' end;
rollback;
