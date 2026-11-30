alter table public.payment_methods
  add column last_four_digits text,
  add constraint payment_methods_last_four_digits_check
    check (
      last_four_digits is null or (
        type in ('credit', 'debit', 'departmental') and last_four_digits ~ '^[0-9]{4}$'
      )
    );

comment on column public.payment_methods.last_four_digits is
  'Últimos cuatro dígitos de la tarjeta. Se guardan como texto para conservar ceros iniciales.';
