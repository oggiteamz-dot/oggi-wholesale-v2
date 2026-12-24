-- Undo of 196: the three Squares share one guide again. The copies stay in the database, unused, so nothing written in them is lost.
update aistudio.auto_settings set style_doc = 'STYLE_SQUARE_v3', profile_client = 'Square' where style_doc in ('STYLE_SQUARE_RETAIL_v1', 'STYLE_SQUARE_KIDS_v1');
update desk.client_profiles set labels = array['Square Wholesale', 'Square Retail', 'Square Kids', 'Square 79', 'Square China', 'Square Lebanon'] where client = 'Square';
update desk.client_profiles set labels = '{}', client = client || ' (own copy, unused)' where client in ('Square Retail', 'Square Kids');      -- the rules follow by themselves
