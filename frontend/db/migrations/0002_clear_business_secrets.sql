-- Plaintext payment secrets saved by the old business form. Nothing reads them:
-- credentials live encrypted in payment_connections.
UPDATE public.businesses
SET settings = settings #- '{payments,mercado_pago,access_token}' #- '{payments,uala,client_secret}'
WHERE settings #> '{payments,mercado_pago,access_token}' IS NOT NULL
   OR settings #> '{payments,uala,client_secret}' IS NOT NULL;
