-- Live gifts are paid by M-Pesa or card through Paystack and settle straight to the host's M-Pesa or bank
-- (their payout subaccount). Primegram keeps 5% (founding creators: 0%). They no longer move through wallets.

alter table public.transactions drop constraint if exists transactions_payment_type_check;
alter table public.transactions add constraint transactions_payment_type_check
  check (payment_type in ('tip','subscription','topup','ppv','group_verify','premium','gift'));

create or replace function public.live_send_gift(_stream uuid, _amount numeric, _gift text)
returns numeric language plpgsql security definer set search_path to 'public' as $$
begin
  raise exception 'Live gifts are paid by M-Pesa or card so they go straight to the host. Update the app and try again.';
end $$;

notify pgrst, 'reload schema';
