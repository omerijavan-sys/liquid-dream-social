-- A Paystack reference can credit a wallet at most once, even if two confirmations race.
create unique index if not exists wallet_tx_paystack_topup_once on public.wallet_transactions (note) where note like 'Paystack top-up %';
