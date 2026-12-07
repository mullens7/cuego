-- Covering indexes for foreign keys flagged by the Supabase performance advisor.
-- Additive only: speeds up joins and cascading deletes; changes no data, policy or function.
create index if not exists account_reservations_assigned_user_idx on cuego_private.account_reservations(assigned_user_id);
create index if not exists location_domains_location_org_idx on public.location_domains(location_id,organisation_id);
create index if not exists menu_items_station_venue_idx on public.menu_items(station_id,venue_id);
create index if not exists menu_items_category_venue_idx on public.menu_items(category_id,venue_id);
create index if not exists modifier_groups_item_venue_idx on public.modifier_groups(item_id,venue_id);
create index if not exists modifier_groups_venue_idx on public.modifier_groups(venue_id);
create index if not exists order_items_item_idx on public.order_items(item_id);
create index if not exists order_items_station_idx on public.order_items(station_id);
create index if not exists venues_owner_user_idx on public.venues(owner_user_id);
