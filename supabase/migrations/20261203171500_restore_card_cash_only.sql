begin;
alter table public.rides drop constraint if exists rides_payment_method_allowed;
alter table public.rides add constraint rides_payment_method_allowed check(payment_method in('cash','card'));
alter table public.payments drop constraint if exists payments_payment_method_allowed;
alter table public.payments add constraint payments_payment_method_allowed check(payment_method in('cash','card'));
create or replace function public.start_ride_trip(p_ride_id uuid)
returns table(ride_status text,final_waiting_fee numeric,billable_waiting_minutes integer)
language plpgsql security definer set search_path=public as $$
declare v_ride public.rides%rowtype;v_free integer;v_rate numeric;v_elapsed integer;v_billable integer;v_fee numeric;
begin
 select * into v_ride from public.rides where id=p_ride_id and driver_id=auth.uid() and status='accepted' for update;
 if not found then raise exception 'Ride not found or not assigned to this driver';end if;
 if v_ride.payment_method='card' and v_ride.payment_status not in('reserved','paid') then raise exception 'Card authorisation must be completed before the trip can start';end if;
 if v_ride.driver_arrived_at is null then raise exception 'Mark your arrival before starting the trip';end if;
 if not exists(select 1 from public.ride_pickup_pins where ride_id=p_ride_id and verified_at is not null) then raise exception 'Verify the rider pickup PIN before starting';end if;
 select waiting_free_minutes,waiting_fee_per_minute into v_free,v_rate from public.platform_settings where id=true;
 v_elapsed:=greatest(0,floor(extract(epoch from(clock_timestamp()-v_ride.driver_arrived_at)))::integer);
 v_billable:=case when v_elapsed<=v_free*60 then 0 else ceil((v_elapsed-v_free*60)::numeric/60)::integer end;
 v_fee:=round(v_billable*v_rate,2);
 perform set_config('lotty.internal_ride_update','on',true);
 update public.rides set status='in_progress',trip_started_at=clock_timestamp(),waiting_fee_amount=v_fee,waiting_fee_minutes=v_billable,fare=fare+v_fee where id=p_ride_id;
 return query select 'in_progress'::text,v_fee,v_billable;
end;$$;
revoke all on function public.start_ride_trip(uuid) from public,anon;
grant execute on function public.start_ride_trip(uuid) to authenticated;
create or replace function public.get_ride_waiting_quote(p_ride_id uuid)
returns table(free_minutes integer,fee_per_minute numeric,billable_minutes integer,waiting_fee numeric,charging_started boolean)
language plpgsql security definer set search_path=public as $$
declare v_ride public.rides%rowtype;v_free integer;v_rate numeric;v_elapsed integer;v_billable integer;
begin
 select * into v_ride from public.rides where id=p_ride_id and auth.uid() in(rider_id,driver_id) and status in('accepted','in_progress');
 if not found then raise exception 'Active ride not found';end if;
 select waiting_free_minutes,waiting_fee_per_minute into v_free,v_rate from public.platform_settings where id=true;
 v_elapsed:=case when v_ride.driver_arrived_at is null then 0 else greatest(0,floor(extract(epoch from(coalesce(v_ride.trip_started_at,clock_timestamp())-v_ride.driver_arrived_at)))::integer) end;
 v_billable:=case when v_elapsed<=v_free*60 then 0 else ceil((v_elapsed-v_free*60)::numeric/60)::integer end;
 return query select v_free,v_rate,v_billable,case when v_ride.trip_started_at is not null then v_ride.waiting_fee_amount else round(v_billable*v_rate,2) end,v_billable>0;
end;$$;
create or replace function public.cancel_ride_request(p_ride_id uuid,p_reason text)
returns table(cancelled_status text,cancellation_fee numeric,driver_distance_km numeric,driver_fee_share numeric,lotty_fee_share numeric,refund_amount numeric,refund_status text)
language plpgsql security definer set search_path=public as $$
declare v_ride public.rides%rowtype;v_fee numeric(10,2):=0;v_distance numeric;v_driver_share numeric(10,2):=0;v_lotty_share numeric(10,2):=0;v_refund numeric(10,2):=0;v_refund_status text:='not_applicable';
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_reason is null or p_reason not in('Changed my mind','Booked by mistake','Driver taking too long','Pickup location is wrong','Destination or trip details changed','Found another ride','Safety concern','Other') then raise exception 'Choose a valid cancellation reason';end if;
 select * into v_ride from public.rides where id=p_ride_id and auth.uid() in(rider_id,driver_id) and status in('requested','accepted') for update;
 if not found then raise exception 'This ride can no longer be cancelled. Trips cannot be cancelled after they have started.';end if;
 if auth.uid()=v_ride.driver_id and v_ride.status='accepted' then
  update public.ride_dispatch_attempts set status='cancelled',responded_at=clock_timestamp() where ride_id=p_ride_id and driver_id=auth.uid() and status='accepted';
  if v_ride.payment_method='card' and v_ride.payment_status='paid' then v_refund:=round(v_ride.fare,2);v_refund_status:='pending';end if;
  perform set_config('lotty.internal_ride_update','on',true);
  update public.rides set status='cancelled',cancellation_reason='Driver cancelled: '||p_reason,cancelled_by=auth.uid(),cancelled_at=clock_timestamp(),cancellation_fee_amount=0,cancellation_fee_driver_share=0,cancellation_fee_lotty_share=0,cancellation_fee_status='not_applicable',refund_amount=v_refund,refund_status=v_refund_status,trip_started_at=null,trip_completed_at=null,waiting_fee_amount=0,waiting_fee_minutes=0 where id=p_ride_id;
  update public.driver_availability set is_online=false,updated_at=clock_timestamp() where driver_id=auth.uid();
  return query select 'cancelled'::text,0::numeric,v_distance,0::numeric,0::numeric,v_refund,v_refund_status;return;
 end if;
 if auth.uid()=v_ride.rider_id and v_ride.payment_method='card' and v_ride.status='accepted' and v_ride.driver_latitude is not null and v_ride.driver_longitude is not null and v_ride.driver_location_updated_at>clock_timestamp()-interval '120 seconds' then
  v_distance:=2*6371*asin(sqrt(power(sin(radians(v_ride.driver_latitude-v_ride.pickup_lat)/2),2)+cos(radians(v_ride.pickup_lat))*cos(radians(v_ride.driver_latitude))*power(sin(radians(v_ride.driver_longitude-v_ride.pickup_lng)/2),2)));
  if v_distance<1 then v_fee:=10.00;v_driver_share:=8.20;v_lotty_share:=1.80;end if;
 end if;
 if v_ride.payment_method='card' and v_ride.payment_status='paid' then v_refund:=greatest(0,round(v_ride.fare-v_fee,2));if v_refund>0 then v_refund_status:='pending';end if;end if;
 perform set_config('lotty.internal_ride_update','on',true);
 update public.rides set status='cancelled',cancellation_reason=p_reason,cancelled_by=auth.uid(),cancelled_at=clock_timestamp(),cancellation_fee_amount=v_fee,cancellation_fee_driver_share=v_driver_share,cancellation_fee_lotty_share=v_lotty_share,cancellation_fee_status=case when v_fee>0 then 'due' else 'not_applicable' end,refund_amount=v_refund,refund_status=v_refund_status where id=p_ride_id;
 return query select 'cancelled'::text,v_fee,v_distance,v_driver_share,v_lotty_share,v_refund,v_refund_status;
end;$$;
revoke all on function public.cancel_ride_request(uuid,text) from public,anon;
grant execute on function public.cancel_ride_request(uuid,text) to authenticated;
commit;